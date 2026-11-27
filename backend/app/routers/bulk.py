"""Bulk CSV/Excel import router using Pandas."""
import io
import json
import math
import re
from functools import wraps
from typing import Optional
from fastapi import APIRouter, Depends, File, UploadFile, HTTPException, Form, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, String, Boolean, Float, Integer, text
from sqlalchemy.exc import IntegrityError
import pandas as pd
from pydantic import BaseModel

from app.core.database import get_db
from app.core.deps import require_admin
from app.core.config import settings
from app.models.fpo import FPO
from app.models.apu import APU
from app.models.audit import AuditLog
from app.models.user import User
from app.seed_demo import apu_records, fpo_records
from app.utils.data_cleaning import apply_contact_extraction
from app.services.fpo_identity import identity_key, normalize_identity, registration_key, merge_registered_fpos
from app.services.fpo_row_import import import_crop_rows
from app.models.crop_detail import FPOIdentityAlias
from app.services.bulk_approval import approval_token, verify_approval
from app.services.workbook_validation import missing, yes_no, active_status

router = APIRouter()


def atomic_bulk(function):
    @wraps(function)
    async def wrapped(*args, **kwargs):
        try:
            return await function(*args, **kwargs)
        except Exception:
            await kwargs["db"].rollback()
            raise
    return wrapped


def check_bulk_approval(contents, actor, dry_run, approved, preview_token):
    if not dry_run:
        if not approved:
            raise HTTPException(403, "Explicit admin approval is required before committing bulk changes")
        verify_approval(preview_token, contents, actor)


async def finish_bulk(db, contents, actor, summary, dry_run, preview_token):
    summary["dry_run"] = dry_run
    if dry_run:
        summary["approval_token"] = approval_token(contents, actor, summary)
        await db.rollback()
    else:
        verify_approval(preview_token, contents, actor, summary)
        await db.commit()
    return summary


def quantity_validation(converted):
    invalid, warnings = [], []
    for field, result in converted["weight_audit"].items():
        if result["status"] in {"invalid", "unknown_unit", "unit_conflict"}:
            invalid.append(f"{field}: {result['reason']}")
        elif result["status"] == "missing_unit":
            warnings.append({"field": field, "message": "Unit missing: raw quantity preserved but excluded from KG totals"})
    return invalid, warnings


@router.get("/weight-report")
async def weight_conversion_report(
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Audit original mass values and derived KG without aggregating across crops."""
    from collections import Counter
    from app.utils.weights import WEIGHT_FIELDS, weight_columns
    items = []
    for model, kind in ((FPO, "FPO"), (APU, "APU")):
        records = (await db.execute(select(model).where(model.is_active == True))).scalars().all()
        for record in records:
            audit = weight_columns({name: getattr(record, name, None) for field in WEIGHT_FIELDS for name in (field, field + "_unit")})["weight_audit"]
            for field, result in audit.items():
                items.append({"organization_id": record.id, "organization_type": kind, "field": field, **result})
    return {"items": items, "summary": dict(Counter(item["status"] for item in items)), "unit": "KG"}


def _resolve_import_coordinates(latitude, longitude, location_source=None, location_verified=False) -> tuple[float | None, float | None, str, bool]:
    """Keep only valid supplied coordinates; never invent persisted GPS points."""
    try:
        lat, lng = float(latitude), float(longitude)
        is_default_placeholder = abs(lat - 21.25) < 1e-6 and abs(lng - 81.63) < 1e-6
        if not is_default_placeholder and math.isfinite(lat) and math.isfinite(lng) and -90 <= lat <= 90 and -180 <= lng <= 180:
            if 5 <= lat <= 38 and 68 <= lng <= 98:
                allowed_sources = {"verified_coordinates", "coordinates", "village_pin_district", "village_district", "pincode", "block", "district", "state"}
                source = str(location_source or "coordinates").strip().lower()
                verified = str(location_verified).strip().lower() in {"true", "1", "yes"}
                if source not in allowed_sources:
                    source = "coordinates"
                if verified:
                    source = "verified_coordinates"
                return lat, lng, source, verified
    except (TypeError, ValueError):
        pass

    return None, None, "unavailable", False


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
    entity_type: Optional[str] = Query(None, pattern="^(fpo|apu)$"),
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Soft-delete sample FPOs, APUs, or both in one database transaction."""
    fpos = (await db.execute(select(FPO).where(FPO.is_sample.is_(True), FPO.is_active.is_(True)))).scalars().all() if entity_type in (None, "fpo") else []
    apus = (await db.execute(select(APU).where(APU.is_sample.is_(True), APU.is_active.is_(True)))).scalars().all() if entity_type in (None, "apu") else []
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


@router.post("/seed-data")
async def add_seed_data(
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Idempotently add or restore synthetic feature-test records."""
    counts = {"added_fpos": 0, "added_apus": 0, "updated_fpos": 0, "updated_apus": 0}
    for model, rows, added_key, updated_key in (
        (FPO, fpo_records(), "added_fpos", "updated_fpos"),
        (APU, apu_records(), "added_apus", "updated_apus"),
    ):
        for values in rows:
            record = await db.get(model, values["id"])
            if record is None:
                db.add(model(**values))
                counts[added_key] += 1
                continue

            was_inactive = not record.is_active
            for key, value in values.items():
                setattr(record, key, value)
            counts[added_key if was_inactive else updated_key] += 1

    # The imported Top 30 APU workbook is part of demo seed data. Keep its
    # stable source rows in the database and let Delete Seed Data soft-delete
    # them with the other sample records.
    workbook_apus = (await db.execute(
        select(APU).where(APU.created_by == "top_30_apu_workbook_import")
    )).scalars().all()
    for record in workbook_apus:
        was_inactive = not record.is_active
        record.is_sample = True
        record.record_source = "synthetic"
        record.is_active = True
        counts["added_apus" if was_inactive else "updated_apus"] += 1

    db.add(AuditLog(
        user=current_user.username,
        action="BULK_IMPORT",
        entity_type="Registry",
        details=(
            f"Added/restored synthetic feature-test data: {counts['added_fpos']} FPOs, "
            f"{counts['added_apus']} APUs; refreshed {counts['updated_fpos']} FPOs and "
            f"{counts['updated_apus']} APUs"
        ),
    ))
    await db.commit()
    return counts

# ── Column name normaliser ────────────────────────────────────────────
@router.delete("/original-data")
async def delete_original_data(
    entity_type: Optional[str] = Query(None, pattern="^(fpo|apu)$"),
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Soft-delete original FPOs, APUs, or both in one transaction."""
    fpos = (await db.execute(select(FPO).where(FPO.is_sample.is_(False), FPO.is_active.is_(True)))).scalars().all() if entity_type in (None, "fpo") else []
    apus = (await db.execute(select(APU).where(APU.is_sample.is_(False), APU.is_active.is_(True)))).scalars().all() if entity_type in (None, "apu") else []
    for record in [*fpos, *apus]:
        record.is_active = False
    db.add(AuditLog(
        user=current_user.username,
        action="DELETE",
        entity_type="Registry",
        details=f"Deleted original data: {len(fpos)} FPOs and {len(apus)} APUs",
    ))
    await db.commit()
    return {"deleted_fpos": len(fpos), "deleted_apus": len(apus)}


FPO_COLUMN_MAP = {
    # Serial / S.No  — note: _clean_col strips trailing "." so "serial no." -> "serial no"
    "s.no": "s_no", "s. no": "s_no", "s no": "s_no", "serial": "s_no", "sno": "s_no",
    "serial no.": "s_no", "serial no": "s_no", "serial number": "s_no",

    # Core fields
    "district": "district", "block": "block", "village": "village",
    "fpo name": "fpo_name", "name of fpo": "fpo_name", "fponame": "fpo_name",
    "state": "state_name", "programme name": "programme_name",

    # Legal / Registration
    "legal form": "legal_form",
    "legal form of fpo": "legal_form",
    "legal form of fpo (cooperative society/registered company)": "legal_form",
    "legal form of fpo (cooperative society registered company)": "legal_form",
    "registration number": "registration_number",
    "registration no": "registration_number",
    "registration no. (cin no.)": "registration_number",
    "registration no (cin no)": "registration_number",
    "reg no": "registration_number",
    "cin no": "registration_number",
    "registration date": "registration_date",
    "registeration date": "registration_date",
    "date of formation": "registration_date",
    "date of registration": "registration_date",

    # Address / Contact
    "fpo address": "fpo_address",
    "address of fpo": "fpo_address",
    "address": "fpo_address",
    "email id": "email_id",
    "email": "email_id",
    "pincode": "pincode",
    "pin": "pincode",

    # Promoting agencies
    "promoting agency": "promoting_agency",
    "promoting agency name": "promoting_agency",
    "if others promoting agency, specify name": "other_promoting_agency",
    "other promoting agency": "other_promoting_agency",
    "fund name": "fund_name",
    "name of fund": "fund_name",
    "resource institution": "resource_institution",
    "name of resource institution": "resource_institution",
    "resource institution name": "resource_institution",

    # CBBO / POPI
    "cbbo name": "cbbo_name",
    "name of cbbo/popi": "cbbo_name",
    "name of cbbo": "cbbo_name",
    "cbbo contact": "cbbo_contact",
    "cbbo/popi contact no.": "cbbo_contact",
    "cbbo/popi contact no": "cbbo_contact",
    "cbbo/popi contact no. /": "cbbo_contact",

    # FPO Head / CEO (CSV uses "FPO Head Name" and "FPO Contact No.")
    "ceo name": "ceo_name",
    "ceo": "ceo_name",
    "fpo head name": "ceo_name",
    "fpo head": "ceo_name",
    "head name": "ceo_name",
    "ceo contact": "ceo_contact",
    "ceo contact no.": "ceo_contact",
    "ceo contact no": "ceo_contact",
    "ceo mobile": "ceo_contact",
    "fpo contact no.": "ceo_contact",
    "fpo contact no": "ceo_contact",
    "fpo contact": "ceo_contact",
    "alternative contact no.": "alternative_contact",
    "alternative contact no": "alternative_contact",
    "alternative contact": "alternative_contact",

    # Members
    "members": "members",
    "no. of members": "members",
    "no of members": "members",
    "women members": "women_members",
    "women shareholder": "women_members",

    # Produce / Products
    "licenses": "licenses",
    "licence": "licenses",
    "crop name": "crop_name",
    "crop": "crop_name",
    "major crops": "major_crops",
    "name of work": "working_product_name",
    "working product name": "working_product_name",
    "name of brand": "brand_name",
    "brand name": "brand_name",
    "available quantity for sale": "available_quantity_for_sale",
    "available quanatity for sale purpose": "available_quantity_for_sale",
    "produce quantity": "produce_quantity",
    "storage capacity": "remarks",          # no direct column; store in remarks
    "storage capacity (quintals)": "remarks",

    # GPS coordinates
    "latitude": "latitude",
    "gps latitude": "latitude",
    "gps lat": "latitude",
    "lat": "latitude",
    "longitude": "longitude",
    "gps longitude": "longitude",
    "gps long": "longitude",
    "lon": "longitude",
    "lng": "longitude",

    # Processing / Farming
    "has processing facility": "has_processing_facility",
    "processing facility": "has_processing_facility",
    "processing facility (y/n)": "has_processing_facility",
    "willing for contract farming": "willing_for_contract_farming",
    "willing for pilot / contract farming": "willing_for_contract_farming",
    "willing for pilot / contract farming (y/n)": "willing_for_contract_farming",
    "main markets": "main_markets",

    # Financials — the ₹ symbol is stripped by _normalise_columns before lookup
    "turnover fy1": "turnover_fy1",
    "annual turnover fy1": "turnover_fy1",
    "annual turnover fy1 (rs)": "turnover_fy1",
    "annual turnover fy1 (inr)": "turnover_fy1",
    "turnover fy2": "turnover_fy2",
    "annual turnover fy2": "turnover_fy2",
    "annual turnover fy2 (rs)": "turnover_fy2",
    "annual turnover fy2 (inr)": "turnover_fy2",
    "turnover fy3": "turnover_fy3",
    "annual turnover fy3": "turnover_fy3",
    "annual turnover fy3 (rs)": "turnover_fy3",
    "annual turnover fy3 (inr)": "turnover_fy3",
    "net profit/loss fy3": "net_profit_loss_fy3",
    "net profit loss fy3": "net_profit_loss_fy3",
    "turnover growth %": "turnover_growth_percent",
    "turnover growth fy2→fy3": "turnover_growth_percent",
    "turnover growth fy2->fy3": "turnover_growth_percent",
    "turnover growth fy2→fy3 (%)": "turnover_growth_percent",
    "turnover growth fy2->fy3 (%)": "turnover_growth_percent",
    "turnover growth fy2fy3": "turnover_growth_percent",

    # Misc
    "remarks": "remarks",
    "promoting agency name": "promoting_agency",
    "alternative contact": "alternative_contact",
}

APU_COLUMN_MAP = {
    "apu name": "apu_name", "name": "apu_name",
    "agro processing unit name": "apu_name",
    "district": "district", "state": "state",
    "ownership type": "legal_form", "legal form": "legal_form",
    "registration no": "registration_number", "registration number": "registration_number",
    "cin no": "registration_number", "cin": "cin",
    "address": "address", "pincode": "pincode",
    "pin code": "pincode", "address of apu (add pin-code)": "address",
    "contact person's name": "ceo_name", "contact person name": "ceo_name",
    "position (ceo/member/others)": "officer", "position": "officer",
    "contact no": "contact_number", "contact number": "contact_number",
    "email id": "email_address", "email": "email_address",
    "contact": "contact_details", "contact details": "contact_details",
    "industry type": "industry_type", "industry type (new/existing)": "company_status", "type": "industry_type",
    "product category": "industry_type", "industry classification": "other_business_activities",
    "major crops": "major_crops", "crops": "major_crops", "raw material": "major_crops",
    "raw material (mou)": "major_crops",
    "raw material requirements": "raw_material_requirements",
    "yearly need of raw material for production": "raw_material_requirements",
    "annual production quantity": "produce_quantity", "produce quantity": "produce_quantity",
    "production capacity": "processing_capacity", "production capacity as given": "processing_capacity",
    "apu category": "activity_or_product_focus",
    "products being produced": "commodities", "products produced": "commodities",
    "raw material procurred from c.g": "procurement_quantity",
    "raw material procured from c.g": "procurement_quantity",
    "procurement quantity": "procurement_quantity",
    "products": "commodities",
    "latitude": "latitude", "lat": "latitude",
    "longitude": "longitude", "lng": "longitude",
    "turnover": "turnover", "remarks": "remarks",
    "source file": "remarks", "source row no": "remarks",
}

# Accept API-style snake_case headers as well as the human-readable workbook labels.
for _mapping, _model in ((FPO_COLUMN_MAP, FPO), (APU_COLUMN_MAP, APU)):
    for _column in _model.__table__.columns:
        _mapping.setdefault(_column.name, _column.name)
        _mapping.setdefault(_column.name.replace("_", " "), _column.name)


def _clean_col(raw: str) -> str:
    """Normalise a CSV header to a clean lowercase string for lookup.

    Steps:
    1. Strip surrounding whitespace and lower-case.
    2. Collapse internal runs of whitespace to a single space.
    3. Remove currency symbols (₹ $ € £ ¥) anywhere in the string.
    4. Remove trailing punctuation (dots, commas, colons, slashes).
    5. Strip a trailing parenthesised unit clause e.g. "(quintals)" or "(₹)".
    """
    s = re.sub(r"\s+", " ", raw.strip().lower())
    s = re.sub(r"[₹$€£¥]", "", s)          # strip currency symbols
    s = re.sub(r"[→\u2192\u2794]", "->", s)  # normalise arrow chars to ->
    s = re.sub(r"\s*\([^)]*\)\s*$", "", s)  # strip trailing (…)
    s = s.strip(" .,:/\\")
    return s


def _normalise_columns(df: pd.DataFrame, col_map: dict) -> pd.DataFrame:
    from app.utils.weights import ALIASES, WEIGHT_FIELDS
    unit_columns = {}
    for original in df.columns:
        match = re.search(r"\(([^()]+)\)\s*$", str(original))
        target = col_map.get(_clean_col(original))
        source_unit = re.sub(r"^in\s+", "", match[1].strip(), flags=re.I) if match else ""
        if match and target in WEIGHT_FIELDS and source_unit.casefold() in ALIASES:
            unit_columns[target + "_unit"] = source_unit
    cleaned = [_clean_col(c) for c in df.columns]
    df.columns = cleaned
    rename = {}
    for col in cleaned:
        # direct match first; then try removing trailing punctuation one more time
        base = col.rstrip(" .")
        target = col_map.get(col) or col_map.get(base)
        if target:
            if target in rename.values():
                # Duplicate mapping — keep first occurrence silently instead of
                # raising a hard error (common when a CSV has two turnover cols).
                continue
            rename[col] = target
    result = df.rename(columns=rename)
    for name, unit in unit_columns.items():
        if name not in result.columns:
            result[name] = unit
    return result


def _safe_float(val, default=0.0) -> float:
    try:
        if val is None or pd.isna(val):
            return default
        return float(val)
    except Exception:
        return default


def _safe_int(val) -> Optional[int]:
    try:
        number = float(str(val).replace(",", ""))
        return int(number) if math.isfinite(number) and number.is_integer() and 0 <= number <= 2147483647 else None
    except Exception:
        return None


def _cell_text(value) -> str:
    """Return an empty string for pandas nulls instead of the literal 'nan'."""
    if value is None or pd.isna(value):
        return ""
    return "" if missing(value) else str(value).strip()


def _apu_source_data(value) -> dict:
    if isinstance(value, dict):
        return value
    if isinstance(value, str):
        try:
            decoded = json.loads(value)
            return decoded if isinstance(decoded, dict) else {}
        except (TypeError, ValueError):
            return {}
    return {}


def _resolve_duplicate_apu(matches: list[APU], incoming: dict) -> APU | None:
    """Disambiguate same-name APUs with source-row and location evidence."""
    source = _apu_source_data(incoming.get("source_data"))
    source_file = _cell_text(source.get("Source File"))
    source_row = _cell_text(source.get("Source Row No."))
    if source_file and source_row:
        same_source = [
            item for item in matches
            if _cell_text(_apu_source_data(item.source_data).get("Source File")) == source_file
            and _cell_text(_apu_source_data(item.source_data).get("Source Row No.")) == source_row
        ]
        if len(same_source) == 1:
            return same_source[0]

    evidence = (
        ("Registration No. (CIN No.)", "registration_number", 4),
        ("Address of APU (add pin-code) (एफपीओ का पूर्ण पता (पिन कोड सहित))", "address", 4),
        ("Pin Code", "pincode", 2),
        ("Block", None, 1),
        ("Village", None, 1),
    )
    scored: list[tuple[int, APU]] = []
    for item in matches:
        existing_source = _apu_source_data(item.source_data)
        score = 0
        for source_key, model_key, points in evidence:
            expected = _cell_text(source.get(source_key))
            if not expected:
                continue
            actual = _cell_text(getattr(item, model_key)) if model_key else _cell_text(existing_source.get(source_key))
            if actual and normalize_identity(actual) == normalize_identity(expected):
                score += points
        scored.append((score, item))
    best_score = max((score for score, _ in scored), default=0)
    best = [item for score, item in scored if score == best_score]
    if best_score >= 2 and len(best) == 1:
        return best[0]
    return None


def _find_existing_apu(registry: list[APU], incoming: dict) -> APU | None:
    """Prefer durable workbook identifiers, then fall back to name/district evidence."""
    registration = normalize_identity(incoming.get("registration_number") or incoming.get("cin"))
    if registration:
        matches = [item for item in registry if registration in {
            normalize_identity(item.registration_number), normalize_identity(item.cin)
        }]
        if len(matches) == 1:
            return matches[0]
        if len(matches) > 1:
            resolved = _resolve_duplicate_apu(matches, incoming)
            if resolved:
                return resolved

    source = _apu_source_data(incoming.get("source_data"))
    source_file = normalize_identity(source.get("Source File"))
    source_row = normalize_identity(source.get("Source Row No."))
    if source_file and source_row:
        matches = [item for item in registry
                   if normalize_identity(_apu_source_data(item.source_data).get("Source File")) == source_file
                   and normalize_identity(_apu_source_data(item.source_data).get("Source Row No.")) == source_row]
        if len(matches) == 1:
            return matches[0]

    name = normalize_identity(incoming.get("apu_name"))
    district = normalize_identity(incoming.get("district"))
    matches = [item for item in registry if normalize_identity(item.apu_name) == name and normalize_identity(item.district) == district]
    if len(matches) == 1:
        return matches[0]
    return _resolve_duplicate_apu(matches, incoming) if matches else None


def _normalise_yes_no_value(value):
    """Map verbose spreadsheet flags to the model's compact Yes/No/N/A values."""
    if value is None or pd.isna(value):
        return None
    normalized = str(value).strip().casefold()
    if not normalized:
        return None
    if normalized in ("yes", "y", "true", "1") or re.match(r"^yes\s*[.(]", normalized):
        return "Yes"
    if normalized in ("no", "n", "false", "0") or re.match(r"^no\s*[.(]", normalized):
        return "No"
    if normalized in {"n/a", "na", "not available", "not applicable"}:
        return None
    raise HTTPException(422, "Use Yes, No or N/A for boolean fields")


def _coerce_model_values(model, values: dict, row_number: int) -> dict:
    """Convert spreadsheet strings to the SQL types expected by the model."""
    converted = dict(values)
    for column in model.__table__.columns:
        name = column.name
        value = converted.get(name)
        if value is None:
            continue

        raw = str(value).strip()
        if missing(raw):
            converted[name] = None
            continue

        try:
            if name in ("has_processing_facility", "willing_for_contract_farming", "involved_in_inputs"):
                converted[name] = _normalise_yes_no_value(value)
            elif name in ("company_status", "lifecycle"):
                converted[name] = active_status(value)
            elif name in ("import_source_data", "source_data"):
                import json
                converted[name] = json.loads(value) if isinstance(value, str) else value
            elif isinstance(column.type, Boolean):
                normalized = raw.casefold()
                if normalized in {"1", "true", "yes", "y"}:
                    converted[name] = True
                elif normalized in {"0", "false", "no", "n"}:
                    converted[name] = False
                else:
                    raise ValueError("expected Yes/No or True/False")
            elif name == "s_no":
                # Some source workbooks use alphanumeric record labels (for
                # example FPO001) in the optional serial-number column. The
                # database field is numeric, so ignore these labels while
                # retaining valid numeric serial values.
                try:
                    number = float(raw.replace(",", ""))
                except ValueError:
                    converted.pop(name, None)
                    continue
                if not number.is_integer():
                    raise ValueError("expected a whole number")
                converted[name] = int(number)
            elif isinstance(column.type, Integer):
                number = float(raw.replace(",", ""))
                if not number.is_integer() or number < 0:
                    raise ValueError("expected a whole number")
                converted[name] = int(number)
            elif isinstance(column.type, Float):
                converted[name] = float(raw.replace(",", ""))
                if not math.isfinite(converted[name]):
                    raise ValueError("expected a finite number")
            elif isinstance(column.type, String):
                max_length = column.type.length
                if max_length and len(raw) > max_length:
                    raise ValueError(f"maximum length is {max_length} characters")
                converted[name] = raw
        except ValueError as exc:
            raise HTTPException(
                status_code=422,
                detail=f"Row {row_number}: invalid value for {name}: {raw} ({exc})",
            ) from exc

    return converted


def _validate_geo_coordinates(df: pd.DataFrame) -> dict[int, str]:
    """Return per-row GPS errors so invalid rows can be skipped individually."""
    if not {"latitude", "longitude"}.issubset(df.columns):
        return {}
    lat_col = pd.to_numeric(df["latitude"], errors="coerce")
    lng_col = pd.to_numeric(df["longitude"], errors="coerce")
    lat_supplied = ~df["latitude"].fillna("").map(missing)
    lng_supplied = ~df["longitude"].fillna("").map(missing)
    supplied = lat_supplied | lng_supplied
    valid = lat_col.between(-90, 90) & lng_col.between(-180, 180)
    return {
        int(index): "Invalid geographic coordinates (latitude must be -90..90 and longitude -180..180)"
        for index in df.index[supplied & ~valid]
    }


def _required_column_errors(model, values: dict) -> list[str]:
    errors = []
    for column in model.__table__.columns:
        if column.name == "block" or column.nullable or column.computed or column.default is not None or column.server_default is not None:
            continue
        value = values.get(column.name)
        if value is None or (isinstance(value, str) and not value.strip()):
            errors.append(f"{column.name} is required")
    return errors
def _read_file(contents: bytes, filename: str) -> pd.DataFrame:
    filename = filename.lower()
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
@atomic_bulk
async def bulk_import_fpos(
    file: UploadFile = File(...),
    mode: str = Form("insert"),  # insert | update | upsert
    dry_run: bool = Form(False),
    approved: bool = Form(False),
    preview_token: str = Form(""),
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    contents = await file.read()
    check_bulk_approval(contents, current_user.username, dry_run, approved, preview_token)
    df = _read_file(contents, file.filename or "upload.csv")
    first_header = str(df.columns[0]).strip().casefold() if len(df.columns) else ""
    if first_header.startswith("fpo details") and not df.empty:
        df.columns = [str(value).strip() for value in df.iloc[0].tolist()]
        df = df.iloc[1:].reset_index(drop=True)
    df = _normalise_columns(df, FPO_COLUMN_MAP)
    if not {"fpo_name", "district"}.issubset(df.columns):
        raise HTTPException(status_code=422, detail="Could not map required FPO Name and District columns from the uploaded headers")
    df = df.where(pd.notna(df), None)
    df, extraction_audit = apply_contact_extraction(df)
    if len(df) > settings.MAX_UPLOAD_ROWS:
        raise HTTPException(status_code=413, detail=f"Upload exceeds the {settings.MAX_UPLOAD_ROWS} row limit")

    geo_errors = _validate_geo_coordinates(df)

    inserted = 0
    updated = 0
    errors = []
    weight_review = []
    changes, warnings = [], []
    skipped = 0

    await db.execute(text("SELECT pg_advisory_xact_lock(20261118)"))
    from app.services.backup import backup_database
    backup = await backup_database(db) if not dry_run else None
    source_identities = {(normalize_identity(row.get("fpo_name")), normalize_identity(row.get("district"))) for _, row in df.iterrows()}
    related_ids = {row.id for row in (await db.execute(select(FPO))).scalars().all() if (normalize_identity(row.fpo_name), normalize_identity(row.district)) in source_identities}
    identity_merge = await merge_registered_fpos(db, current_user.username, only_ids=related_ids)
    registry = (await db.execute(select(FPO).where(~FPO.id.in_(select(FPOIdentityAlias.existing_id))))).scalars().all()
    registered = {(identity_key(item.fpo_name, item.registration_number), normalize_identity(item.district)): item for item in registry if identity_key(item.fpo_name, item.registration_number)}
    inserted_ids, updated_ids = set(), set()
    detail_counts = {"inserted": 0, "unchanged": 0}

    for idx, row in df.iterrows():
        fpo_name = _cell_text(row.get("fpo_name"))
        district = _cell_text(row.get("district"))
        if not fpo_name or not district:
            errors.append({"row": idx + 2, "error": "fpo_name and district are required"})
            continue

        # Registration AND name identify the FPO; source serial identifies neither.
        block = _cell_text(row.get("block"))
        identity = identity_key(fpo_name, _cell_text(row.get("registration_number")))
        key = (identity, normalize_identity(district)) if identity else None
        existing = registered.get(key) if key else None
        if not existing:
            candidates = [item for item in registry if normalize_identity(item.fpo_name) == normalize_identity(fpo_name)
                and normalize_identity(item.district) == normalize_identity(district)
                and normalize_identity(item.block) == normalize_identity(block)
                and (not key or not registration_key(item.registration_number))]
            existing = candidates[0] if len(candidates) == 1 else None
        if existing and mode == "insert":
            skipped += 1
            continue

        fpo_data = {
            column.name: (None if pd.isna(row.get(column.name)) else row.get(column.name))
            for column in FPO.__table__.columns
            if not column.computed and column.name in df.columns
        }
        latitude, longitude, location_source, location_verified = _resolve_import_coordinates(
            row.get("latitude"), row.get("longitude"), row.get("location_source"), row.get("location_verified")
        )
        import json
        source_data = row.get("import_source_data")
        if isinstance(source_data, str):
            try:
                source_data = json.loads(source_data)
            except (ValueError, TypeError):
                source_data = None
        fpo_data["import_source_data"] = source_data if isinstance(source_data, dict) else {str(k): None if pd.isna(v) else str(v) for k, v in row.items()}
        # Optional bad values must not discard the organization. Keep raw values
        # in import_source_data and report them while leaving typed values null.
        for column in FPO.__table__.columns:
            if column.name in ("fpo_name", "district", "block"):
                continue
            raw_value = fpo_data.get(column.name)
            if isinstance(column.type, String) and column.type.length and raw_value is not None and len(str(raw_value)) > column.type.length:
                fpo_data[column.name] = None
                weight_review.append({"row": int(idx) + 2, "field": column.name, "reason": "Value exceeds column length; original preserved in import_source_data"})
        fpo_data.update({
            "fpo_name": fpo_name,
            "district": district,
            "block": block,
            "state_name": _cell_text(row.get("state_name")) or "Chhattisgarh",
            "latitude": latitude,
            "longitude": longitude,
            "location_source": location_source,
            "location_verified": location_verified,
            "members": row.get("members"),
            "women_members": row.get("women_members"),
            "major_crops": str(row.get("major_crops") or row.get("crop_name") or ""),
            "record_source": "imported",
            "created_by": current_user.username,
        })
        from app.utils.categories import normalize_record_categories
        fpo_data = normalize_record_categories("fpo", fpo_data)
        try:
            fpo_data = _coerce_model_values(FPO, fpo_data, idx + 2)
        except HTTPException as exc:
            errors.append({"row": int(idx) + 2, "error": str(exc.detail)})
            continue

        required_errors = _required_column_errors(FPO, fpo_data)
        if required_errors:
            errors.append({"row": int(idx) + 2, "error": "; ".join(required_errors)})
            continue

        from app.utils.weights import weight_columns
        converted = weight_columns(fpo_data)
        weight_review.append({"row": int(idx) + 2, **converted})
        invalid, weight_warnings = quantity_validation(converted)
        if invalid:
            errors.append({"row": int(idx) + 2, "error": "; ".join(invalid)})
            skipped += 1
            continue
        warnings.extend({"row": int(idx) + 2, **warning} for warning in weight_warnings)
        try:
            async with db.begin_nested():
                if existing:
                    fields_changed = {}
                    protected = {"id", "external_fpo_id", "master_data", "is_sample", "verified", "record_source", "created_by", "crop_name", "major_crops", "working_product_name", "brand_name", "available_quantity_for_sale", "produce_quantity"}
                    for k, v in fpo_data.items():
                        if k in ("latitude", "longitude", "location_source", "location_verified", "members", "women_members", "state_name") and missing(row.get(k)):
                            continue
                        if k not in protected and not missing(v):
                            if getattr(existing, k) != v:
                                fields_changed[k] = {"existing": getattr(existing, k), "incoming": v}
                            setattr(existing, k, v)
                    if fields_changed:
                        changes.append({"entity": "FPO", "id": existing.id, "fields": fields_changed})
                    existing.is_active = True
                    target = existing
                else:
                    target = FPO(**fpo_data, crop_details=[])
                    db.add(target)
                await db.flush()
                children = await import_crop_rows(db, target, fpo_data["import_source_data"], current_user.username)
                from app.services.commodity_review import record_commodity_issues
                import_reviews = fpo_data["import_source_data"].get("__commodity_review__", []) if isinstance(fpo_data.get("import_source_data"), dict) else []
                await record_commodity_issues(db, fpo_id=target.id, issues=import_reviews, source=fpo_data["import_source_data"])
            if existing:
                if target.id not in inserted_ids:
                    updated_ids.add(target.id)
            else:
                inserted_ids.add(target.id)
                registry.append(target)
            if key:
                registered[key] = target
            for field in detail_counts:
                detail_counts[field] += children[field]
        except (IntegrityError, HTTPException, ValueError) as exc:
            if isinstance(exc, IntegrityError) and not dry_run:
                raise
            errors.append({"row": int(idx) + 2, "error": str(getattr(exc, "detail", None) or getattr(exc, "orig", None) or exc)})
            skipped += 1

    inserted, updated = len(inserted_ids), len(updated_ids)

    log = AuditLog(
        user=current_user.username,
        action="BULK_IMPORT",
        entity_type="FPO",
        details=f"Bulk import: {inserted} inserted, {updated} updated, {len(errors)} errors from {file.filename}",
    )
    db.add(log)
    return await finish_bulk(db, contents, current_user.username, {
        "inserted": inserted,
        "updated": updated,
        "skipped": skipped,
        "crop_details": detail_counts,
        "identity_merge": identity_merge,
        "backup": backup,
        "errors": errors,
        "total_rows": len(df),
        "extraction": extraction_audit,
        "weight_conversion": weight_review,
        "changes": changes, "warnings": warnings,
    }, dry_run, preview_token)


@router.post("/apus")
@atomic_bulk
async def bulk_import_apus(
    file: UploadFile = File(...),
    mode: str = Form("insert"),
    dry_run: bool = Form(False),
    approved: bool = Form(False),
    preview_token: str = Form(""),
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    contents = await file.read()
    check_bulk_approval(contents, current_user.username, dry_run, approved, preview_token)
    df = _read_file(contents, file.filename or "upload.csv")
    df = _normalise_columns(df, APU_COLUMN_MAP)
    df = df.where(pd.notna(df), None)
    df, extraction_audit = apply_contact_extraction(df)
    if len(df) > settings.MAX_UPLOAD_ROWS:
        raise HTTPException(status_code=413, detail=f"Upload exceeds the {settings.MAX_UPLOAD_ROWS} row limit")
    geo_errors = _validate_geo_coordinates(df)

    inserted = 0
    updated = 0
    errors = []
    weight_review = []
    changes, warnings = [], []

    apu_registry = list((await db.execute(select(APU))).scalars().all())
    for idx, row in df.iterrows():
        if idx in geo_errors:
            errors.append({"row": int(idx) + 2, "error": geo_errors[idx]})
            continue
        apu_name = _cell_text(row.get("apu_name"))
        district = _cell_text(row.get("district"))
        if not apu_name or not district:
            errors.append({"row": idx + 2, "error": "apu_name and district are required"})
            continue

        incoming = row.to_dict()
        existing = _find_existing_apu(apu_registry, incoming)
        name_district_matches = [item for item in apu_registry if normalize_identity(item.apu_name) == normalize_identity(apu_name) and normalize_identity(item.district) == normalize_identity(district)]
        if existing is None and len(name_district_matches) > 1:
            errors.append({"row": int(idx) + 2, "error": "Multiple APUs match this name and district, and no registration or source-row identifier disambiguates them. Add a CIN/registration number or Source File and Source Row No."})
            continue

        apu_data = {column.name: row.get(column.name) for column in APU.__table__.columns if not column.computed and column.name in df.columns}
        source_values = _apu_source_data(apu_data.get("source_data"))
        raw_material = next((value for key, value in source_values.items()
                             if re.sub(r"[^a-z0-9]+", " ", str(key).casefold()).strip() in {"raw material mou", "raw material mou crop"}), None)
        if raw_material is not None:
            # Commodity matching uses the MoU input material, never finished products.
            apu_data["major_crops"] = _cell_text(raw_material)
        latitude, longitude, location_source, location_verified = _resolve_import_coordinates(
            row.get("latitude"), row.get("longitude"), row.get("location_source"), row.get("location_verified")
        )
        apu_data.update({"apu_name": apu_name, "district": district, "state": _cell_text(row.get("state")) or "Chhattisgarh", "latitude": latitude, "longitude": longitude, "location_source": location_source, "location_verified": location_verified, "members": row.get("members"), "women_members": row.get("women_members"), "record_source": "imported", "created_by": current_user.username})
        from app.utils.categories import normalize_record_categories
        apu_data = normalize_record_categories("apu", apu_data)
        try:
            apu_data = _coerce_model_values(APU, apu_data, idx + 2)
        except HTTPException as exc:
            errors.append({"row": int(idx) + 2, "error": str(exc.detail)})
            continue

        required_errors = _required_column_errors(APU, apu_data)
        if required_errors:
            errors.append({"row": int(idx) + 2, "error": "; ".join(required_errors)})
            continue

        from app.utils.weights import weight_columns
        converted = weight_columns(apu_data)
        weight_review.append({"row": int(idx) + 2, **converted})
        invalid, weight_warnings = quantity_validation(converted)
        if invalid:
            errors.append({"row": int(idx) + 2, "error": "; ".join(invalid)})
            continue
        warnings.extend({"row": int(idx) + 2, **warning} for warning in weight_warnings)
        # APUs are imported as a synchronized workbook snapshot. Any matching
        # identity must be refreshed regardless of the UI's insert/skip mode;
        # otherwise a re-upload can silently leave the old row untouched.
        if existing:
            try:
                async with db.begin_nested():
                    fields_changed = {}
                    for k, v in apu_data.items():
                        if k not in {"id", "created_at", "updated_at", "created_by", "verified", "is_sample"}:
                            # Synthetic/default fields absent from the workbook
                            # must not erase data. If a source column exists but
                            # its latest cell is blank, the null value is applied.
                            if k in {"latitude", "longitude", "location_source", "location_verified", "members", "women_members", "state"} and k not in df.columns:
                                continue
                            if getattr(existing, k) != v:
                                fields_changed[k] = {"existing": getattr(existing, k), "incoming": v}
                            setattr(existing, k, v)
                    if not existing.is_active:
                        fields_changed["is_active"] = {"existing": False, "incoming": True}
                        existing.is_active = True
                    if fields_changed:
                        changes.append({"entity": "APU", "id": existing.id, "fields": fields_changed})
                    await db.flush()
                    from app.services.commodity_review import record_commodity_issues
                    source = apu_data.get("source_data") if isinstance(apu_data.get("source_data"), dict) else {}
                    await record_commodity_issues(db, apu_id=existing.id, issues=source.get("__commodity_review__", []), source=source)
                updated += 1
            except IntegrityError as exc:
                if not dry_run:
                    raise
                errors.append({"row": int(idx) + 2, "error": str(exc.orig or exc)})
        elif not existing:
            try:
                async with db.begin_nested():
                    created = APU(**apu_data)
                    db.add(created)
                    await db.flush()
                    from app.services.commodity_review import record_commodity_issues
                    source = apu_data.get("source_data") if isinstance(apu_data.get("source_data"), dict) else {}
                    await record_commodity_issues(db, apu_id=created.id, issues=source.get("__commodity_review__", []), source=source)
                apu_registry.append(created)
                inserted += 1
            except IntegrityError as exc:
                if not dry_run:
                    raise
                errors.append({"row": int(idx) + 2, "error": str(exc.orig or exc)})

    log = AuditLog(
        user=current_user.username,
        action="BULK_IMPORT",
        entity_type="APU",
        details=f"Bulk import: {inserted} inserted, {updated} updated, {len(errors)} errors from {file.filename}",
    )
    db.add(log)
    return await finish_bulk(db, contents, current_user.username, {"inserted": inserted, "updated": updated, "errors": errors, "total_rows": len(df), "extraction": extraction_audit, "weight_conversion": weight_review, "changes": changes, "warnings": warnings}, dry_run, preview_token)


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
    df, extraction_audit = apply_contact_extraction(df)

    return {
        "columns": list(df.columns),
        "total_rows": len(df),
        "preview": df.head(20).to_dict(orient="records"),
        "extraction": extraction_audit[:20],
    }
