"""Bulk CSV/Excel import router using Pandas."""
import io
import math
from typing import Optional
from fastapi import APIRouter, Depends, File, UploadFile, HTTPException, Form, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, String, Boolean, Float, Integer, text
import pandas as pd
import geopandas as gpd
from shapely.geometry import Point
from pydantic import BaseModel

from app.core.database import get_db
from app.core.deps import require_admin
from app.core.config import settings
from app.models.fpo import FPO
from app.models.apu import APU
from app.models.audit import AuditLog
from app.models.user import User

router = APIRouter()


# Local fallback centroids used when imported rows have no usable GPS point.
# They keep records on the map without pretending to have street-level accuracy.
_DISTRICT_CENTROIDS = {
    "raipur": (21.2514, 81.6296), "durg": (21.1904, 81.2849),
    "bilaspur": (22.0796, 82.1391), "bastar": (19.0744, 82.0076),
    "korba": (22.3595, 82.7501), "rajnandgaon": (21.0974, 81.0366),
    "surguja": (23.1197, 83.1989), "raigarh": (21.8974, 83.395),
    "kondagaon": (19.5986, 81.6667), "dhamtari": (20.7071, 81.5497),
    "mahasamund": (21.1097, 82.0964), "balod": (20.7301, 81.2057),
    "bemetara": (21.7001, 81.5497), "janjirchampa": (22.0125, 82.5714),
    "kanker": (20.2719, 81.4932), "dantewada": (18.8932, 81.3524),
    "sukma": (18.2917, 81.6657), "bijapur": (18.7953, 80.8174),
    "narayanpur": (19.72, 81.25), "kabirdham": (22.0167, 81.25),
    "kawardha": (22.0167, 81.25), "mungeli": (22.0667, 81.6833),
    "gariaband": (20.95, 82.0833), "balodabazarbhatapara": (21.66, 81.95),
    "surajpur": (23.2167, 82.8667), "balrampurramanujganj": (23.61, 83.61),
    "balrampur": (23.61, 83.61), "koriya": (23.25, 82.55),
    "jashpur": (22.88, 84.14), "gaurellapendramarwahi": (22.75, 81.9167),
    "sakti": (22.0289, 82.9592), "sarangarhbilaigarh": (21.5833, 83.0833),
    "khairagarhchhuikhadangandai": (21.4167, 80.9833),
    "mohlamanpurambagarhchowki": (20.65, 80.75),
    "manendragarhchirmiribharatpur": (23.1833, 82.3333),
    "jagdalpur": (19.0744, 82.0076), "ambikapur": (23.1197, 83.1989),
    "champa": (22.0125, 82.5714), "pendra": (22.75, 81.9167),
    "manendragarh": (23.1833, 82.3333), "chirmiri": (23.1833, 82.3333),
}


def _resolve_import_coordinates(latitude, longitude, *place_names) -> tuple[float, float]:
    """Use supplied GPS coordinates, then a known district/locality centroid."""
    try:
        lat, lng = float(latitude), float(longitude)
        is_default_placeholder = abs(lat - 21.25) < 1e-6 and abs(lng - 81.63) < 1e-6
        if not is_default_placeholder and math.isfinite(lat) and math.isfinite(lng) and -90 <= lat <= 90 and -180 <= lng <= 180:
            return lat, lng
    except (TypeError, ValueError):
        pass

    for place in place_names:
        normalized = "".join(char for char in str(place or "").casefold() if char.isalnum())
        if not normalized:
            continue
        exact = _DISTRICT_CENTROIDS.get(normalized)
        if exact:
            return exact
        for known_name, coords in _DISTRICT_CENTROIDS.items():
            if known_name in normalized or normalized in known_name:
                return coords

    return 21.2514, 81.6296


class InitialSeed(BaseModel):
    fpos: list[dict]
    apus: list[dict]


@router.post("/initial-seed")
async def initial_seed(
    data: InitialSeed,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """One-time transfer of the bundled starter registry into an empty database."""
    if db.bind.dialect.name == "postgresql":
        await db.execute(text("SELECT pg_advisory_xact_lock(74839201)"))
    if max(len(data.fpos), len(data.apus)) > settings.MAX_UPLOAD_ROWS:
        raise HTTPException(status_code=413, detail=f"Starter registry exceeds the {settings.MAX_UPLOAD_ROWS} row limit")
    fpo_count = (await db.execute(select(FPO.id).limit(1))).first()
    apu_count = (await db.execute(select(APU.id).limit(1))).first()
    if fpo_count or apu_count:
        return {"seeded": False, "message": "Database already contains registry data"}

    def model_values(model, row):
        allowed = {column.name for column in model.__table__.columns if not column.computed and column.name not in {"created_at", "updated_at", "created_by"}}
        return {key: value for key, value in row.items() if key in allowed}

    db.add_all([FPO(**model_values(FPO, row), created_by=current_user.username) for row in data.fpos[:settings.MAX_UPLOAD_ROWS]])
    db.add_all([APU(**model_values(APU, row), created_by=current_user.username) for row in data.apus[:settings.MAX_UPLOAD_ROWS]])
    db.add(AuditLog(user=current_user.username, action="BULK_IMPORT", entity_type="Registry", details=f"Initial starter registry import: {len(data.fpos)} FPOs, {len(data.apus)} APUs"))
    await db.commit()
    return {"seeded": True, "fpos": min(len(data.fpos), settings.MAX_UPLOAD_ROWS), "apus": min(len(data.apus), settings.MAX_UPLOAD_ROWS)}


@router.delete("/seed-data")
async def delete_seed_data(
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Soft-delete all sample FPO and APU records in one database transaction."""
    fpos = (await db.execute(select(FPO).where(FPO.is_sample.is_(True), FPO.is_active.is_(True)))).scalars().all()
    apus = (await db.execute(select(APU).where(APU.is_sample.is_(True), APU.is_active.is_(True)))).scalars().all()
    for record in [*fpos, *apus]:
        record.is_active = False
    db.add(AuditLog(
        user=current_user.username,
        action="DELETE",
        entity_type="Registry",
        details=f"Deleted sample seed data: {len(fpos)} FPOs and {len(apus)} APUs",
    ))
    await db.commit()
    return {"deleted_fpos": len(fpos), "deleted_apus": len(apus)}

# ── Column name normaliser ────────────────────────────────────────────
FPO_COLUMN_MAP = {
    "s.no": "s_no", "s. no": "s_no", "serial": "s_no", "sno": "s_no",
    "district": "district", "block": "block", "village": "village",
    "fpo name": "fpo_name", "name of fpo": "fpo_name", "fponame": "fpo_name",
    "legal form": "legal_form", "legal form of fpo": "legal_form",
    "registration number": "registration_number", "reg no": "registration_number",
    "registration date": "registration_date", "date of registration": "registration_date",
    "fpo address": "fpo_address", "address": "fpo_address",
    "promoting agency": "promoting_agency", "promoting agency name": "promoting_agency",
    "fund name": "fund_name", "resource institution": "resource_institution",
    "cbbo name": "cbbo_name", "cbbo contact": "cbbo_contact",
    "email id": "email_id", "email": "email_id",
    "ceo name": "ceo_name", "ceo": "ceo_name",
    "ceo contact": "ceo_contact", "ceo mobile": "ceo_contact",
    "members": "members", "no. of members": "members",
    "women members": "women_members", "women shareholder": "women_members",
    "licenses": "licenses", "licence": "licenses",
    "crop name": "crop_name", "crop": "crop_name", "major crops": "major_crops",
    "available quantity for sale": "available_quantity_for_sale",
    "brand name": "brand_name", "working product name": "working_product_name",
    "produce quantity": "produce_quantity",
    "latitude": "latitude", "lat": "latitude",
    "longitude": "longitude", "lon": "longitude", "lng": "longitude",
    "has processing facility": "has_processing_facility",
    "willing for contract farming": "willing_for_contract_farming",
    "main markets": "main_markets",
    "turnover fy1": "turnover_fy1", "turnover fy2": "turnover_fy2",
    "turnover fy3": "turnover_fy3", "net profit/loss fy3": "net_profit_loss_fy3",
    "turnover growth %": "turnover_growth_percent",
    "remarks": "remarks", "pincode": "pincode", "pin": "pincode",
    "promoting agency name": "promoting_agency",
    "other promoting agency": "other_promoting_agency",
    "resource institution name": "resource_institution",
    "alternative contact": "alternative_contact",
    "programme name": "programme_name",
    "state": "state_name",
}

APU_COLUMN_MAP = {
    "apu name": "apu_name", "name": "apu_name",
    "district": "district", "state": "state",
    "address": "address", "pincode": "pincode",
    "contact": "contact_details", "contact details": "contact_details",
    "industry type": "industry_type", "type": "industry_type",
    "major crops": "major_crops", "crops": "major_crops",
    "raw material requirements": "raw_material_requirements",
    "processing capacity": "processing_capacity",
    "procurement quantity": "procurement_quantity",
    "latitude": "latitude", "lat": "latitude",
    "longitude": "longitude", "lng": "longitude",
    "turnover": "turnover", "remarks": "remarks",
}

# Accept API-style snake_case headers as well as the human-readable workbook labels.
for _mapping, _model in ((FPO_COLUMN_MAP, FPO), (APU_COLUMN_MAP, APU)):
    for _column in _model.__table__.columns:
        _mapping.setdefault(_column.name, _column.name)


def _normalise_columns(df: pd.DataFrame, col_map: dict) -> pd.DataFrame:
    df.columns = [c.strip().lower() for c in df.columns]
    rename = {}
    for col in df.columns:
        if col in col_map:
            rename[col] = col_map[col]
    return df.rename(columns=rename)


def _safe_float(val, default=0.0) -> float:
    try:
        if val is None or pd.isna(val):
            return default
        return float(val)
    except Exception:
        return default


def _safe_int(val) -> Optional[int]:
    try:
        return int(float(val))
    except Exception:
        return None


def _coerce_model_values(model, values: dict, row_number: int) -> dict:
    """Convert spreadsheet strings to the SQL types expected by the model."""
    converted = dict(values)
    for column in model.__table__.columns:
        name = column.name
        value = converted.get(name)
        if value is None:
            continue

        raw = str(value).strip()
        if not raw:
            converted[name] = None
            continue

        try:
            if isinstance(column.type, Boolean):
                normalized = raw.casefold()
                if normalized in {"1", "true", "yes", "y"}:
                    converted[name] = True
                elif normalized in {"0", "false", "no", "n"}:
                    converted[name] = False
                else:
                    raise ValueError("expected Yes/No or True/False")
            elif isinstance(column.type, Integer):
                number = float(raw.replace(",", ""))
                if not number.is_integer():
                    raise ValueError("expected a whole number")
                converted[name] = int(number)
            elif isinstance(column.type, Float):
                converted[name] = float(raw.replace(",", ""))
            elif isinstance(column.type, String):
                converted[name] = raw
        except ValueError as exc:
            raise HTTPException(
                status_code=422,
                detail=f"Row {row_number}: invalid value for {name}: {raw} ({exc})",
            ) from exc

    return converted


def _validate_geo_coordinates(df: pd.DataFrame) -> None:
    if not {"latitude", "longitude"}.issubset(df.columns):
        return
    coords = df[["longitude", "latitude"]].apply(pd.to_numeric, errors="coerce")
    supplied = df["latitude"].fillna("").astype(str).str.strip().ne("") | df["longitude"].fillna("").astype(str).str.strip().ne("")
    valid = coords.longitude.between(-180, 180) & coords.latitude.between(-90, 90)
    invalid_rows = df.index[supplied & ~valid]
    if len(invalid_rows):
        raise HTTPException(status_code=422, detail={"message": "Invalid geographic coordinates", "rows": [int(index) + 2 for index in invalid_rows]})
    points = supplied & valid
    _ = gpd.GeoDataFrame(df.loc[points].copy(), geometry=[Point(lon, lat) for lon, lat in zip(coords.loc[points, "longitude"], coords.loc[points, "latitude"])], crs="EPSG:4326")


def _read_file(contents: bytes, filename: str) -> pd.DataFrame:
    if len(contents) > settings.MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail=f"Upload exceeds the {settings.MAX_UPLOAD_BYTES // 1_000_000} MB file limit")
    if filename.endswith(".csv"):
        try:
            return pd.read_csv(io.BytesIO(contents), encoding="utf-8", dtype=str)
        except Exception:
            return pd.read_csv(io.BytesIO(contents), encoding="latin-1", dtype=str)
    elif filename.endswith((".xlsx", ".xls")):
        return pd.read_excel(io.BytesIO(contents), dtype=str)
    else:
        raise HTTPException(status_code=400, detail="Only CSV and Excel files are supported")


@router.post("/fpos")
async def bulk_import_fpos(
    file: UploadFile = File(...),
    mode: str = Form("insert"),  # insert | update | upsert
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    contents = await file.read()
    df = _read_file(contents, file.filename or "upload.csv")
    df = _normalise_columns(df, FPO_COLUMN_MAP)
    df = df.where(pd.notna(df), None)
    if len(df) > settings.MAX_UPLOAD_ROWS:
        raise HTTPException(status_code=413, detail=f"Upload exceeds the {settings.MAX_UPLOAD_ROWS} row limit")

    _validate_geo_coordinates(df)

    inserted = 0
    updated = 0
    errors = []

    for idx, row in df.iterrows():
        if not row.get("fpo_name") or not row.get("district"):
            errors.append({"row": idx + 2, "error": "fpo_name and district are required"})
            continue

        existing = (await db.execute(
            select(FPO).where(
                FPO.fpo_name == str(row["fpo_name"]).strip(),
                FPO.district == str(row["district"]).strip(),
                FPO.is_active == True,
            )
        )).scalar_one_or_none()

        fpo_data = {column.name: row.get(column.name) for column in FPO.__table__.columns if not column.computed and column.name in df.columns and pd.notna(row.get(column.name))}
        latitude, longitude = _resolve_import_coordinates(
            row.get("latitude"), row.get("longitude"), row.get("block"), row.get("village"), row.get("district")
        )
        fpo_data.update({"fpo_name": str(row["fpo_name"]).strip(), "district": str(row["district"]).strip(), "block": str(row.get("block") or row["district"]).strip(), "state_name": str(row.get("state_name") or "Chhattisgarh"), "latitude": latitude, "longitude": longitude, "members": _safe_int(row.get("members")), "women_members": _safe_int(row.get("women_members")), "major_crops": str(row.get("major_crops") or row.get("crop_name") or ""), "record_source": "imported", "created_by": current_user.username})
        fpo_data = _coerce_model_values(FPO, fpo_data, idx + 2)

        if existing and mode in ("update", "upsert"):
            for k, v in fpo_data.items():
                if k != "created_by":
                    setattr(existing, k, v)
            updated += 1
        elif not existing:
            db.add(FPO(**fpo_data))
            inserted += 1

    await db.commit()

    log = AuditLog(
        user=current_user.username,
        action="BULK_IMPORT",
        entity_type="FPO",
        details=f"Bulk import: {inserted} inserted, {updated} updated, {len(errors)} errors from {file.filename}",
    )
    db.add(log)
    await db.commit()

    return {
        "inserted": inserted,
        "updated": updated,
        "errors": errors,
        "total_rows": len(df),
    }


@router.post("/apus")
async def bulk_import_apus(
    file: UploadFile = File(...),
    mode: str = Form("insert"),
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    contents = await file.read()
    df = _read_file(contents, file.filename or "upload.csv")
    df = _normalise_columns(df, APU_COLUMN_MAP)
    df = df.where(pd.notna(df), None)
    if len(df) > settings.MAX_UPLOAD_ROWS:
        raise HTTPException(status_code=413, detail=f"Upload exceeds the {settings.MAX_UPLOAD_ROWS} row limit")
    _validate_geo_coordinates(df)

    inserted = 0
    updated = 0
    errors = []

    for idx, row in df.iterrows():
        if not row.get("apu_name") or not row.get("district"):
            errors.append({"row": idx + 2, "error": "apu_name and district are required"})
            continue

        existing = (await db.execute(
            select(APU).where(
                APU.apu_name == str(row["apu_name"]).strip(),
                APU.district == str(row["district"]).strip(),
                APU.is_active == True,
            )
        )).scalar_one_or_none()

        apu_data = {column.name: row.get(column.name) for column in APU.__table__.columns if not column.computed and column.name in df.columns and pd.notna(row.get(column.name))}
        latitude, longitude = _resolve_import_coordinates(
            row.get("latitude"), row.get("longitude"), row.get("district"), row.get("address")
        )
        apu_data.update({"apu_name": str(row["apu_name"]).strip(), "district": str(row["district"]).strip(), "state": str(row.get("state") or "Chhattisgarh"), "latitude": latitude, "longitude": longitude, "members": _safe_int(row.get("members")), "women_members": _safe_int(row.get("women_members")), "record_source": "imported", "created_by": current_user.username})
        apu_data = _coerce_model_values(APU, apu_data, idx + 2)

        if existing and mode in ("update", "upsert"):
            for k, v in apu_data.items():
                if k != "created_by":
                    setattr(existing, k, v)
            updated += 1
        elif not existing:
            db.add(APU(**apu_data))
            inserted += 1

    await db.commit()

    log = AuditLog(
        user=current_user.username,
        action="BULK_IMPORT",
        entity_type="APU",
        details=f"Bulk import: {inserted} inserted, {updated} updated, {len(errors)} errors from {file.filename}",
    )
    db.add(log)
    await db.commit()

    return {"inserted": inserted, "updated": updated, "errors": errors, "total_rows": len(df)}


@router.post("/preview")
async def preview_import(
    file: UploadFile = File(...),
    entity_type: str = Form("fpo"),
    current_user: User = Depends(require_admin),
):
    """Preview first 20 rows of a CSV/Excel to verify column mapping."""
    contents = await file.read()
    df = _read_file(contents, file.filename or "upload.csv")
    col_map = FPO_COLUMN_MAP if entity_type.lower() == "fpo" else APU_COLUMN_MAP
    df = _normalise_columns(df, col_map)
    df = df.where(pd.notna(df), None)

    return {
        "columns": list(df.columns),
        "total_rows": len(df),
        "preview": df.head(20).to_dict(orient="records"),
    }

