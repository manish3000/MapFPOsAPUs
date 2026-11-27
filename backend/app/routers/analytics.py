"""Analytics & KPI router."""
from fastapi import APIRouter, Depends, Query, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, text, cast
from geoalchemy2 import Geography
from math import radians, cos, sin, asin, sqrt
import re
from collections import Counter

from app.core.database import get_db
from app.models.fpo import FPO
from app.models.crop_detail import FPOIdentityAlias
from app.models.apu import APU
from app.models.user import User
from app.core.deps import get_optional_user
from app.utils.commodities import canonical_commodities, canonical_commodity, resolve_commodity

router = APIRouter()


def crop_names(record):
    if isinstance(record, FPO) and (record.crop_details or record.external_fpo_id):
        return canonical_commodities(row.crop for row in record.crop_details if row.is_active and row.crop and row.review_status == "confirmed" and not row.crop_review)
    if isinstance(record, APU) and isinstance(record.source_data, dict):
        raw_materials = [
            value for label, value in record.source_data.items()
            if re.search(r"raw\s*material|input\s*commodity", str(label), re.I)
            and not re.search(r"need|requirement|quantity|procured|procurred|quintal|tonne|\bkg\b", str(label), re.I)
            and isinstance(value, str)
        ]
        if raw_materials:
            parts = [part.strip() for value in raw_materials for part in re.split(r"[;,/|]+", value) if part.strip()]
            resolutions = [resolve_commodity(part, "raw_material") for part in parts]
            if any(result["status"] != "matched" or result["kind"] != "raw_material" for result in resolutions):
                return []
            return list(dict.fromkeys(result["id"] for result in resolutions))
    context = "raw_material" if isinstance(record, APU) else "crop"
    raw_values = record.major_crops or ""
    if not raw_values and isinstance(record, FPO):
        raw_values = record.crop_name or ""
    values = [part.strip() for part in re.split(r"[;,/|]+", raw_values) if part.strip()]
    resolutions = [resolve_commodity(part, context) for part in values]
    expected_kind = "raw_material" if isinstance(record, APU) else "crop"
    if any(result["status"] != "matched" or result["kind"] != expected_kind for result in resolutions):
        return []
    return list(dict.fromkeys(result["id"] for result in resolutions))



def _haversine(lat1, lon1, lat2, lon2) -> float:
    """Return distance in km between two GPS points."""
    R = 6371.0
    dlat = radians(lat2 - lat1)
    dlon = radians(lon2 - lon1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2) ** 2
    return R * 2 * asin(sqrt(a))


@router.get("/kpi")
async def get_kpi(current_user: User | None = Depends(get_optional_user), db: AsyncSession = Depends(get_db)):
    """Dashboard KPI summary."""
    if current_user and current_user.role in ("fpo_user", "apu_user"):
        if current_user.role == "fpo_user":
            org = (await db.execute(select(FPO).where(FPO.id == current_user.organization_id, FPO.is_active == True, ~FPO.id.in_(select(FPOIdentityAlias.existing_id))))).scalar_one_or_none()
            return {"fpo_total": int(org is not None), "apu_total": 0, "fpo_verified": int(bool(org and org.verified)), "apu_verified": 0, "total_entities": int(org is not None), "organization_name": org.fpo_name if org else None}
        org = (await db.execute(select(APU).where(APU.id == current_user.organization_id, APU.is_active == True))).scalar_one_or_none()
        return {"fpo_total": 0, "apu_total": int(org is not None), "fpo_verified": 0, "apu_verified": int(bool(org and org.verified)), "total_entities": int(org is not None), "organization_name": org.apu_name if org else None}
    fpo_total = (await db.execute(select(func.count(FPO.id)).where(FPO.is_active == True, ~FPO.id.in_(select(FPOIdentityAlias.existing_id))))).scalar_one()
    apu_rows = (await db.execute(select(APU).where(APU.is_active == True))).scalars().all()
    unique_apus = {}
    for apu in apu_rows:
        source_data = apu.source_data if isinstance(apu.source_data, dict) else {}
        registration = str(apu.cin or apu.registration_number or "").strip().casefold()
        source_file = str(source_data.get("Source File") or "").strip().casefold()
        source_row = str(source_data.get("Source Row No.") or "").strip().casefold()
        key = f"registration:{registration}" if registration else f"source:{source_file}:{source_row}" if source_file and source_row else f"id:{apu.id}"
        unique_apus.setdefault(key, apu)
    apu_rows = list(unique_apus.values())
    apu_total = len(apu_rows)
    fpo_verified = (await db.execute(select(func.count(FPO.id)).where(FPO.is_active == True, ~FPO.id.in_(select(FPOIdentityAlias.existing_id)), FPO.verified == True))).scalar_one()
    apu_verified = sum(apu.verified for apu in apu_rows)

    # District breakdown
    fpo_by_district = (await db.execute(
        select(FPO.district, func.count(FPO.id).label("count"))
        .where(FPO.is_active == True, ~FPO.id.in_(select(FPOIdentityAlias.existing_id)))
        .group_by(FPO.district)
        .order_by(func.count(FPO.id).desc())
    )).all()

    apu_by_district = Counter(apu.district for apu in apu_rows if apu.district)

    return {
        "fpo_total": fpo_total,
        "apu_total": apu_total,
        "fpo_verified": fpo_verified,
        "apu_verified": apu_verified,
        "total_entities": fpo_total + apu_total,
        "fpo_by_district": [{"district": r.district, "count": r.count} for r in fpo_by_district],
        "apu_by_district": [{"district": district, "count": count} for district, count in apu_by_district.most_common()],
    }


@router.get("/districts")
async def get_district_stats(current_user: User | None = Depends(get_optional_user), db: AsyncSession = Depends(get_db)):
    """Per-district FPO+APU counts for map choropleth."""
    if current_user and current_user.role in ("fpo_user", "apu_user"):
        model = FPO if current_user.role == "fpo_user" else APU
        org = (await db.execute(select(model).where(model.id == current_user.organization_id, model.is_active == True))).scalar_one_or_none()
        if not org: return {"districts": []}
        return {"districts": [{"district": org.district, "fpo_count": 1 if current_user.role == "fpo_user" else 0, "apu_count": 1 if current_user.role == "apu_user" else 0}]}
    fpos = (await db.execute(
        select(FPO.district, func.count(FPO.id).label("fpo_count"))
        .where(FPO.is_active == True, ~FPO.id.in_(select(FPOIdentityAlias.existing_id))).group_by(FPO.district)
    )).all()
    apus = (await db.execute(
        select(APU.district, func.count(APU.id).label("apu_count"))
        .where(APU.is_active == True).group_by(APU.district)
    )).all()

    districts: dict[str, dict] = {}
    for r in fpos:
        districts.setdefault(r.district, {"district": r.district, "fpo_count": 0, "apu_count": 0})["fpo_count"] = r.fpo_count
    for r in apus:
        districts.setdefault(r.district, {"district": r.district, "fpo_count": 0, "apu_count": 0})["apu_count"] = r.apu_count

    return {"districts": list(districts.values())}


@router.get("/distance")
async def get_distance(
    fpo_id: str = Query(...),
    apu_id: str = Query(...),
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    """Calculate haversine distance between an FPO and an APU."""
    if current_user and current_user.role in ("fpo_user", "apu_user"):
        raise HTTPException(status_code=403, detail="Cross-organization matching is not available to organization accounts")
    fpo = (await db.execute(select(FPO).where(FPO.id == fpo_id))).scalar_one_or_none()
    apu = (await db.execute(select(APU).where(APU.id == apu_id))).scalar_one_or_none()

    if not fpo or not apu:
        return {"error": "FPO or APU not found"}

    if any(value is None for value in (fpo.latitude, fpo.longitude, apu.latitude, apu.longitude)):
        return {"error": "Location coordinates are unavailable", "distance_km": None}

    if db.bind.dialect.name == "postgresql":
        dist = (await db.execute(text("SELECT ST_DistanceSphere(ST_SetSRID(ST_MakePoint(:flon,:flat),4326), ST_SetSRID(ST_MakePoint(:alon,:alat),4326))/1000"), {"flon": fpo.longitude, "flat": fpo.latitude, "alon": apu.longitude, "alat": apu.latitude})).scalar_one()
    else:
        dist = _haversine(fpo.latitude, fpo.longitude, apu.latitude, apu.longitude)
    return {
        "fpo_id": fpo_id,
        "apu_id": apu_id,
        "fpo_name": fpo.fpo_name,
        "apu_name": apu.apu_name,
        "distance_km": round(dist, 2),
    }


@router.get("/matching")
async def get_matching(
    fpo_id: str | None = Query(None),
    apu_id: str | None = Query(None),
    max_distance_km: float = Query(100.0, ge=0, le=20000),
    limit: int = Query(100, ge=1, le=100),
    crop: str | None = Query(None),
    district: str | None = Query(None),
    verified: bool | None = Query(None),
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    """Rank nearby counterpart organizations using PostGIS distance and crop fit."""
    if current_user and current_user.role in ("fpo_user", "apu_user"):
        raise HTTPException(status_code=403, detail="Cross-organization matching is not available to organization accounts")
    if bool(fpo_id) == bool(apu_id):
        return {"error": "Provide exactly one of fpo_id or apu_id", "matches": []}
    source = (await db.execute(select(FPO if fpo_id else APU).where((FPO.id == fpo_id) if fpo_id else (APU.id == apu_id), (FPO.is_active if fpo_id else APU.is_active) == True))).scalar_one_or_none()
    if not source:
        return {"error": "Source organization not found", "matches": []}
    if source.latitude is None or source.longitude is None:
        return {"source_id": source.id, "matches": [], "message": "No Road Route Available: source coordinates are missing."}
    source_is_fpo = fpo_id is not None
    target = APU if source_is_fpo else FPO
    source_crops = set(crop_names(source))
    query = select(target).where(target.is_active == True)
    if target is FPO:
        query = query.where(~FPO.id.in_(select(FPOIdentityAlias.existing_id)))
    if district:
        query = query.where(target.district.ilike(f"%{district}%"))
    if verified is not None:
        query = query.where(target.verified == verified)
    query = query.where(target.latitude.is_not(None), target.longitude.is_not(None))
    if db.bind.dialect.name == "postgresql":
        source_point = func.ST_SetSRID(func.ST_MakePoint(source.longitude, source.latitude), 4326)
        distance_expr = func.ST_DistanceSphere(target.location, source_point)
        query = query.where(func.ST_DWithin(cast(target.location, Geography(srid=4326)), cast(source_point, Geography(srid=4326)), max_distance_km * 1000)).order_by(distance_expr)
        rows = (await db.execute(query.add_columns(distance_expr.label("distance_m")))).all()
        candidates = [(row[0], row[1] / 1000) for row in rows]
    else:
        targets = (await db.execute(query)).scalars().all()
        candidates = [(candidate, _haversine(source.latitude, source.longitude, candidate.latitude, candidate.longitude)) for candidate in targets]
    if target is APU:
        seen_apus = set()
        unique_candidates = []
        for candidate, distance in candidates:
            source_data = candidate.source_data if isinstance(candidate.source_data, dict) else {}
            registration = str(candidate.cin or candidate.registration_number or "").strip().casefold()
            source_file = str(source_data.get("Source File") or "").strip().casefold()
            source_row = str(source_data.get("Source Row No.") or "").strip().casefold()
            key = f"registration:{registration}" if registration else f"source:{source_file}:{source_row}" if source_file and source_row else f"id:{candidate.id}"
            if key not in seen_apus:
                seen_apus.add(key)
                unique_candidates.append((candidate, distance))
        candidates = unique_candidates

    matches = []
    from app.utils.weights import parse_weight
    def numeric(value, unit=None):
        return parse_weight(value, unit)["kg"] or 0.0
    for candidate, dist in candidates:
        if dist > max_distance_km:
            continue
        candidate_crops = set(crop_names(candidate))
        common = sorted(source_crops & candidate_crops)
        if not common:
            continue
        crop_score = (len(common) / max(len(source_crops), len(candidate_crops)) * 100) if common else 0
        distance_score = max(0, 100 - dist / 300 * 100)
        from app.services.crop_details import detail_totals
        from app.schemas.crop_detail import confirmed_quantity
        supplier = source if source_is_fpo else candidate
        buyer = candidate if source_is_fpo else source
        supply = detail_totals(supplier)["available"] if supplier.crop_details or supplier.external_fpo_id else numeric(supplier.available_quantity_for_sale, supplier.available_quantity_for_sale_unit)
        if supply <= 0 and not (supplier.crop_details or supplier.external_fpo_id):
            supply = numeric(supplier.produce_quantity, supplier.produce_quantity_unit)
        demand_unit = buyer.raw_material_requirements_unit
        if not demand_unit and isinstance(buyer.source_data, dict):
            demand_unit = next((
                "quintal"
                for label in buyer.source_data
                if "yearly need of raw material for production" in str(label).casefold()
                and "quintal" in str(label).casefold()
            ), None)
        demand_measure = parse_weight(buyer.raw_material_requirements, demand_unit)
        demand_status = "reported"
        if demand_measure["kg"] is None:
            demand_measure = parse_weight(buyer.procurement_quantity, buyer.procurement_quantity_unit)
            demand_status = "estimated"
        if demand_measure["kg"] is None:
            demand_measure = parse_weight(buyer.processing_capacity, buyer.processing_capacity_unit)
            demand_status = "estimated"
        demand_value = demand_measure["kg"]
        demand = demand_value if demand_value is not None else 0.0
        buyer_commodities = crop_names(buyer)
        commodity_demand = demand_value / len(buyer_commodities) if demand_value is not None and buyer_commodities else demand_value
        balance_demand_status = "missing" if demand_value is None else ("estimated" if len(buyer_commodities) > 1 else demand_status)
        balances = []
        for commodity in common:
            rows = [row for row in getattr(supplier, "crop_details", []) if row.is_active and canonical_commodity(row.crop) == commodity]
            confirmed = [confirmed_quantity(row, "available") for row in rows]
            confirmed = [value for value in confirmed if value is not None]
            estimated = []
            if not confirmed:
                for row in rows:
                    measured = parse_weight(row.available_quantity_original)
                    amount = measured["kg"] if measured["kg"] is not None else row.available_quantity_kg
                    if amount is not None and float(amount) >= 0:
                        estimated.append(float(amount))
            if confirmed:
                commodity_supply = sum(confirmed)
                commodity_status = "confirmed"
            elif estimated:
                commodity_supply = sum(estimated)
                commodity_status = "estimated"
            elif rows or supplier.crop_details or supplier.external_fpo_id:
                commodity_supply = None
                commodity_status = "missing"
            else:
                supplier_commodities = crop_names(supplier)
                commodity_supply = supply if len(supplier_commodities) == 1 and supplier_commodities[0] == commodity else None
                commodity_status = "estimated" if commodity_supply is not None else "missing"
            balances.append({"commodity": commodity, "supply_kg": commodity_supply, "supply_status": commodity_status,
                             "demand_kg": commodity_demand, "demand_status": balance_demand_status,
                             "gap_kg": commodity_demand - commodity_supply if commodity_demand is not None and commodity_supply is not None else None})
        measured = [(item["supply_kg"], item["demand_kg"]) for item in balances if item["supply_kg"] is not None and item["demand_kg"] is not None]
        capacity_score = sum(min(100, supply_value / demand_value * 100) if demand_value > 0 else 0 for supply_value, demand_value in measured) / len(measured) if measured else 25
        score = round(crop_score * .45 + distance_score * .35 + capacity_score * .2)
        matches.append({"id": candidate.id, "name": candidate.apu_name if source_is_fpo else candidate.fpo_name, "type": "apu" if source_is_fpo else "fpo", "district": candidate.district, "distance_km": round(dist, 2), "latitude": candidate.latitude, "longitude": candidate.longitude, "shared_crops": common, "commodity_balances": balances, "score": score, "verified": candidate.verified, "location_verified": candidate.location_verified, "location_estimated": not candidate.location_verified})
    if crop:
        canonical_filter = canonical_commodity(crop)
        matches = [match for match in matches if canonical_filter in match["shared_crops"]]
    matches.sort(key=lambda item: item["distance_km"])
    return {"source_id": source.id, "source_name": source.fpo_name if source_is_fpo else source.apu_name, "matches": matches[:limit]}

