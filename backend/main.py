"""
CG FPO & APU Map Dashboard — FastAPI Backend
Main application entry point
"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
import json

from app.core.config import settings
from app.core.database import engine, Base, enable_postgis
from sqlalchemy import text
from app.core.seed import seed_super_admin
from app.routers import fpos, apus, auth, users, analytics, bulk, audit, settings as settings_router, rbac, master
from app.routers import supply


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Create tables and seed default admin on startup."""
    await enable_postgis()
    async with engine.begin() as conn:
        # Additive migration is also safe for installations upgraded at startup.
        from sqlalchemy import inspect
        if engine.dialect.name == "postgresql" and await conn.run_sync(lambda sync: inspect(sync).has_table("fpos")):
            from app.core.master_migration import migrate
            await migrate(conn)
        await conn.run_sync(Base.metadata.create_all)
        if engine.dialect.name == "postgresql":
            await conn.execute(text("ALTER TABLE fpos ADD COLUMN IF NOT EXISTS import_source_data JSON"))
            for table in ("fpos", "apus"):
                await conn.execute(text(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS location_verified BOOLEAN NOT NULL DEFAULT FALSE"))
                await conn.execute(text(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS location_source VARCHAR(40)"))
                await conn.execute(text(f"ALTER TABLE {table} ALTER COLUMN latitude DROP NOT NULL"))
                await conn.execute(text(f"ALTER TABLE {table} ALTER COLUMN longitude DROP NOT NULL"))
                await conn.execute(text(f"ALTER TABLE {table} ALTER COLUMN latitude DROP DEFAULT"))
                await conn.execute(text(f"ALTER TABLE {table} ALTER COLUMN longitude DROP DEFAULT"))
                # The old app used Raipur as a universal default. It carries no
                # organization-level location information and must be cleared.
                await conn.execute(text(f"UPDATE {table} SET latitude=NULL, longitude=NULL, location_source='unavailable' WHERE ABS(latitude - 21.25) < 0.000001 AND ABS(longitude - 81.63) < 0.000001"))
            await conn.execute(text("ALTER TABLE fpos ALTER COLUMN block DROP NOT NULL"))
            # create_all creates missing tables but does not evolve existing
            # tables. Upgrade older installations before ORM-based seeding.
            await conn.execute(text("ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS account_status VARCHAR(20) NOT NULL DEFAULT 'approved'"))
            await conn.execute(text("ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS organization_id VARCHAR(36)"))
            await conn.execute(text("ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS organization_type VARCHAR(10)"))
            await conn.execute(text("ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ"))
            await conn.execute(text("ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS approved_by VARCHAR(36)"))
            await conn.execute(text("ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS verification_status VARCHAR(20) NOT NULL DEFAULT 'pending'"))
            await conn.execute(text("ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS admin_remarks TEXT"))
            await conn.execute(text("CREATE INDEX IF NOT EXISTS ix_admin_users_organization_id ON admin_users (organization_id)"))
            await conn.execute(text("ALTER TABLE registration_requests ADD COLUMN IF NOT EXISTS legal_form VARCHAR(100)"))
            await conn.execute(text("ALTER TABLE apus ADD COLUMN IF NOT EXISTS legal_form VARCHAR(100)"))
            await conn.execute(text("ALTER TABLE apus ADD COLUMN IF NOT EXISTS registration_number VARCHAR(100)"))
            await conn.execute(text("ALTER TABLE apus ADD COLUMN IF NOT EXISTS available_quantity_for_sale VARCHAR(255)"))
            await conn.execute(text("ALTER TABLE apus ADD COLUMN IF NOT EXISTS produce_quantity VARCHAR(255)"))
            await conn.execute(text("ALTER TABLE apus ADD COLUMN IF NOT EXISTS source_data JSON"))
            await conn.execute(text("ALTER TABLE fpos ADD COLUMN IF NOT EXISTS processing_capacity VARCHAR(255)"))
            await conn.execute(text("ALTER TABLE fpos ADD COLUMN IF NOT EXISTS procurement_quantity VARCHAR(255)"))
            await conn.execute(text("ALTER TABLE fpos ADD COLUMN IF NOT EXISTS raw_material_requirements TEXT"))
        if engine.dialect.name == "postgresql":
            await conn.execute(text("ALTER TABLE data_entries ADD COLUMN IF NOT EXISTS value_kg NUMERIC(24,6)"))
            await conn.execute(text("ALTER TABLE data_entries ADD COLUMN IF NOT EXISTS weight_audit JSON"))
            from app.utils.weights import WEIGHT_FIELDS, weight_columns
            for table in ("fpos", "apus"):
                for field in WEIGHT_FIELDS:
                    await conn.execute(text(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {field}_kg NUMERIC(24,6)"))
                    await conn.execute(text(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {field}_unit VARCHAR(50)"))
                await conn.execute(text(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS weight_audit JSON"))
                # Recompute from raw strings only, so startup cannot double-convert.
                rows = (await conn.execute(text(f"SELECT id, {', '.join(name for field in WEIGHT_FIELDS for name in (field, field + '_unit'))} FROM {table}"))).mappings().all()
                for row in rows:
                    converted = weight_columns(row)
                    params = {**converted, "id": row["id"], "weight_audit": json.dumps(converted["weight_audit"])}
                    assignments = ", ".join(f"{field}_kg=:{field}_kg" for field in WEIGHT_FIELDS)
                    await conn.execute(text(f"UPDATE {table} SET {assignments}, weight_audit=CAST(:weight_audit AS JSON) WHERE id=:id"), params)
        # Collapse legacy administrator alias and disable removed account roles.
        await conn.execute(text("UPDATE admin_users SET role='admin' WHERE role='super_admin'"))
        await conn.execute(text("UPDATE admin_users SET account_status='deactivated', is_active=FALSE WHERE role NOT IN ('admin','fpo_user','apu_user')"))
        await conn.execute(text("UPDATE admin_users SET verification_status='verified' WHERE role='admin' AND verification_status='pending'"))
    # Canonicalize legacy categorical values once at startup. Keep each
    # pre-normalized value alongside the original imported row for audit.
    from sqlalchemy import select
    from app.core.database import AsyncSessionLocal
    from app.models.fpo import FPO
    from app.models.apu import APU
    from app.utils.categories import FIELDS, normalize_record_categories
    from app.utils.commodities import resolve_commodity, commodity_review_items
    from app.services.commodity_review import record_commodity_issues
    async with AsyncSessionLocal() as session:
        for model, entity in ((FPO, "fpo"), (APU, "apu")):
            rows = (await session.execute(select(model))).scalars().all()
            for item in rows:
                data = {field: getattr(item, field) for field in FIELDS[entity]}
                source_key = "import_source_data" if entity == "fpo" else "source_data"
                data[source_key] = getattr(item, source_key)
                normalize_record_categories(entity, data)
                for field in (*FIELDS[entity].keys(), source_key):
                    if getattr(item, field) != data.get(field):
                        setattr(item, field, data.get(field))
                source = data.get(source_key) if isinstance(data.get(source_key), dict) else {}
                if entity == "apu":
                    raw_material = next((value for label, value in source.items() if "raw material" in str(label).casefold() and "mou" in str(label).casefold() and value not in (None, "")), None)
                    if raw_material is not None:
                        previous_reviews = source.get("__commodity_review__")
                        previous_reviews = previous_reviews if isinstance(previous_reviews, list) else []
                        combined = [*previous_reviews, *commodity_review_items(raw_material, "Raw Material (MoU)", "raw_material")]
                        source["__commodity_review__"] = list({json.dumps(issue, sort_keys=True): issue for issue in combined}.values())
                        item.source_data = source
                await record_commodity_issues(session, fpo_id=item.id if entity == "fpo" else None,
                    apu_id=item.id if entity == "apu" else None, issues=source.get("__commodity_review__", []), source=source)
                if entity == "fpo":
                    for detail in item.crop_details:
                        if not detail.crop:
                            continue
                        resolution = resolve_commodity(detail.crop, "crop")
                        if resolution["status"] == "matched" and resolution["kind"] == "crop":
                            if detail.crop != resolution["name"]:
                                source = dict(detail.source_data or {})
                                originals = source.get("__normalization_originals__")
                                originals = dict(originals) if isinstance(originals, dict) else {}
                                originals.setdefault("crop", detail.crop)
                                source["__normalization_originals__"] = originals
                                detail.source_data = source
                            detail.crop = resolution["name"]
                            continue
                        issues = commodity_review_items(detail.crop, "crop", "crop")
                        if resolution["status"] == "matched":
                            issues = [{"field": "crop", "raw": detail.crop, "status": "wrong_class", "kind": resolution["kind"], "canonical": resolution["name"]}]
                        original = detail.crop
                        if resolution["status"] == "matched":
                            detail.crop = resolution["name"]
                        detail.crop_review = "Commodity is ambiguous, unknown, or belongs to a product/activity class; admin mapping required"
                        detail.review_status = "pending"
                        source = dict(detail.source_data or {})
                        originals = source.get("__normalization_originals__")
                        originals = dict(originals) if isinstance(originals, dict) else {}
                        originals.setdefault("crop", original)
                        source["__normalization_originals__"] = originals
                        detail.source_data = source
                        await record_commodity_issues(session, fpo_id=item.id, detail_row_id=detail.detail_row_id,
                            issues=issues or [{"field":"crop", "raw":original, "status":"unknown", "candidates":[]}], source=detail.source_data)
        await session.commit()
    await seed_super_admin()
    yield


app = FastAPI(
    title="CG FPO & APU Map Dashboard API",
    description=(
        "REST API for Chhattisgarh Farmer Producer Organisation and "
        "Agri-Processing Unit mapping dashboard. Supports full CRUD, "
        "bulk CSV/Excel import, JWT auth, and KPI analytics."
    ),
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

# ── CORS ────────────────────────────────────────────────────────────────
try:
    origins = json.loads(settings.CORS_ORIGINS)
except Exception:
    origins = ["http://localhost:8443", "http://localhost:5173", "http://localhost:3000"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Routers ─────────────────────────────────────────────────────────────
app.include_router(auth.router,      prefix="/api/auth",      tags=["Auth"])
app.include_router(fpos.router,      prefix="/api/fpos",      tags=["FPOs"])
app.include_router(apus.router,      prefix="/api/apus",      tags=["APUs"])
app.include_router(users.router,     prefix="/api/users",     tags=["Users"])
app.include_router(analytics.router, prefix="/api/analytics", tags=["Analytics"])
app.include_router(bulk.router,      prefix="/api/bulk",      tags=["Bulk Import"])
app.include_router(audit.router,     prefix="/api/audit",     tags=["Audit Logs"])
app.include_router(settings_router.router, prefix="/api/settings", tags=["Settings"])
app.include_router(rbac.router, prefix="/api", tags=["RBAC"])
app.include_router(master.router, prefix="/api/master", tags=["Cleaned Master"])
app.include_router(supply.router, prefix="/api/analytics", tags=["Analytics"])


@app.get("/api/health", tags=["Health"])
async def health_check():
    return {"status": "ok", "service": "CG FPO & APU API", "version": "1.0.0"}


@app.get("/api/markers", tags=["Map"])
async def get_map_markers(
    district: str | None = None,
    type: str | None = None,
    crop: str | None = None,
    search: str | None = None,
    verified: bool | None = None,
):
    """Combined FPO + APU markers for the map (public endpoint)."""
    from app.core.database import AsyncSessionLocal
    from app.models.fpo import FPO
    from app.models.apu import APU
    from sqlalchemy import select

    markers = []
    async with AsyncSessionLocal() as db:
        from sqlalchemy import or_
        from app.models.crop_detail import FPOIdentityAlias
        fq = select(FPO).where(FPO.is_active == True, ~FPO.id.in_(select(FPOIdentityAlias.existing_id)))
        aq = select(APU).where(APU.is_active == True)
        if district:
            fq = fq.where(FPO.district.ilike(f"%{district}%")); aq = aq.where(APU.district.ilike(f"%{district}%"))
        if crop:
            from app.models.crop_detail import CropProductDetail
            fq = fq.where(or_(FPO.crop_details.any(CropProductDetail.crop.ilike(f"%{crop}%")), FPO.major_crops.ilike(f"%{crop}%"))); aq = aq.where(APU.major_crops.ilike(f"%{crop}%"))
        if search:
            fq = fq.where(or_(FPO.fpo_name.ilike(f"%{search}%"), FPO.district.ilike(f"%{search}%")))
            aq = aq.where(or_(APU.apu_name.ilike(f"%{search}%"), APU.district.ilike(f"%{search}%")))
        if verified is not None:
            fq = fq.where(FPO.verified == verified); aq = aq.where(APU.verified == verified)
        if type != "APU": fpo_rows = (await db.execute(fq)).scalars().all()
        else: fpo_rows = []
        if type != "FPO": apu_rows = (await db.execute(aq)).scalars().all()
        else: apu_rows = []
        from app.services.fpo_identity import attach_merged_ids
        await attach_merged_ids(db, fpo_rows)

    for f in fpo_rows:
        from app.services.crop_details import detail_totals
        from app.schemas.crop_detail import CropDetailOut
        totals = detail_totals(f)
        markers.append({
            "externalFpoId": f.external_fpo_id,
            "mergedFpoIds": f.merged_fpo_ids,
            "cropDetails": [CropDetailOut.model_validate(row).model_dump() for row in f.crop_details],
            "production": totals["produce"] if f.crop_details else None,
            "availableSupplyKg": totals["available"] if f.crop_details else None,
            "id": f.id,
            "type": "FPO",
            "name": f.fpo_name,
            "x": f.longitude,
            "y": f.latitude,
            "latitude": f.latitude,
            "longitude": f.longitude,
            "district": f.district,
            "address": f.fpo_address or "",
            "pincode": f.pincode or "",
            "contactDetails": f.contact_details or "",
            "majorCrops": list(dict.fromkeys(d.crop for d in f.crop_details if d.is_active and d.crop)) if f.crop_details else ((f.major_crops or "").split(";") if f.major_crops else []),
            "verified": f.verified,
            "apiId": f.id,
        })

    for a in apu_rows:
        markers.append({
            "id": a.id,
            "type": "APU",
            "name": a.apu_name,
            "x": a.longitude,
            "y": a.latitude,
            "latitude": a.latitude,
            "longitude": a.longitude,
            "district": a.district,
            "address": a.address or "",
            "pincode": a.pincode or "",
            "contactDetails": a.contact_details or "",
            "majorCrops": (a.major_crops or "").split(";") if a.major_crops else [],
            "verified": a.verified,
            "apiId": a.id,
        })

    return {"markers": markers, "total": len(markers)}

