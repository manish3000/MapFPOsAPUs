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
from app.core.seed import seed_super_admin
from app.routers import fpos, apus, auth, users, analytics, bulk, audit, settings as settings_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Create tables and seed default admin on startup."""
    await enable_postgis()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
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
        fq = select(FPO).where(FPO.is_active == True)
        aq = select(APU).where(APU.is_active == True)
        if district:
            fq = fq.where(FPO.district.ilike(f"%{district}%")); aq = aq.where(APU.district.ilike(f"%{district}%"))
        if crop:
            fq = fq.where(FPO.major_crops.ilike(f"%{crop}%")); aq = aq.where(APU.major_crops.ilike(f"%{crop}%"))
        if search:
            fq = fq.where(or_(FPO.fpo_name.ilike(f"%{search}%"), FPO.district.ilike(f"%{search}%")))
            aq = aq.where(or_(APU.apu_name.ilike(f"%{search}%"), APU.district.ilike(f"%{search}%")))
        if verified is not None:
            fq = fq.where(FPO.verified == verified); aq = aq.where(APU.verified == verified)
        if type != "APU": fpo_rows = (await db.execute(fq)).scalars().all()
        else: fpo_rows = []
        if type != "FPO": apu_rows = (await db.execute(aq)).scalars().all()
        else: apu_rows = []

    for f in fpo_rows:
        markers.append({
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
            "majorCrops": (f.major_crops or "").split(";") if f.major_crops else [],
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

