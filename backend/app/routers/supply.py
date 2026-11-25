"""Crop and district analytics from normalized confirmed quantities."""
from collections import defaultdict
import re
from fastapi import APIRouter, Depends
from sqlalchemy import select
from app.core.database import get_db
from app.core.deps import get_optional_user
from app.models.fpo import FPO
from app.models.apu import APU
from app.models.crop_detail import CropProductDetail, FPOIdentityAlias
from app.schemas.crop_detail import confirmed_quantity
from app.utils.weights import parse_weight
from app.utils.commodities import canonical_commodity

router = APIRouter()


def apu_demand_source(apu):
    source_data = apu.source_data if isinstance(apu.source_data, dict) else {}
    raw_material = next((
        str(value).strip()
        for key, value in source_data.items()
        if "raw material" in key.casefold() and "mou" in key.casefold() and value not in (None, "")
    ), "")
    if not raw_material or raw_material.casefold() in {"n/a", "na", "not recorded", "-"}:
        raw_material = apu.major_crops or ""
    names = list(dict.fromkeys(
        canonical_commodity(name)
        for name in re.split(r"[;,/|]+", raw_material)
        if canonical_commodity(name)
    ))
    unit = apu.raw_material_requirements_unit
    if not unit:
        for key in source_data:
            normalized = key.casefold()
            if "yearly need of raw material for production" in normalized and "quintal" in normalized:
                unit = "quintal"
                break
    return names, unit


@router.get("/supply")
async def supply(district: str | None = None, crop: str | None = None, user=Depends(get_optional_user), db=Depends(get_db)):
    query = select(FPO).where(FPO.is_active == True, ~FPO.id.in_(select(FPOIdentityAlias.existing_id)))
    apu_query = select(APU).where(APU.is_active == True)
    if user and user.role in ("fpo_user", "apu_user"):
        query = query.where(FPO.id == (user.organization_id if user.role == "fpo_user" else ""))
        apu_query = apu_query.where(APU.id == (user.organization_id if user.role == "apu_user" else ""))
    if district:
        query = query.where(FPO.district.ilike(district))
        apu_query = apu_query.where(APU.district.ilike(district))
    fpos = (await db.execute(query)).scalars().all()
    apus = (await db.execute(apu_query)).scalars().all()
    by_crop, by_district = {}, {}
    fpo_ids, master_ids, excluded = set(), set(), 0
    for fpo in fpos:
        details = [d for d in fpo.crop_details if d.is_active and (not crop or canonical_commodity(d.crop) == canonical_commodity(crop))]
        if crop and not details:
            continue
        fpo_ids.add(fpo.id)
        if fpo.external_fpo_id:
            master_ids.add(fpo.external_fpo_id)
        district_row = by_district.setdefault(fpo.district, {"district": fpo.district, "fpo_ids": set(), "production_kg": 0, "available_kg": 0})
        district_row["fpo_ids"].add(fpo.id)
        for detail in details:
            raw_name = detail.crop or detail.working_product_name or "Unspecified"
            key = canonical_commodity(raw_name)
            target = by_crop.setdefault(key, {"crop": raw_name, "fpo_ids": set(), "production_kg": 0, "available_kg": 0, "demand_kg": 0, "reported_demand_kg": 0, "estimated_demand_kg": 0})
            target["fpo_ids"].add(fpo.id)
            for field, output in (("available", "available_kg"), ("produce", "production_kg")):
                value = confirmed_quantity(detail, field)
                if value is None:
                    if getattr(detail, field + "_quantity_original") or getattr(detail, field + "_quantity_kg") is not None:
                        excluded += 1
                else:
                    target[output] += value
                    district_row[output] += value
    for apu in apus:
        names, demand_unit = apu_demand_source(apu)
        if not names:
            continue
        if crop and canonical_commodity(crop) not in names:
            continue
        # Prefer stated raw-material demand. Procurement and processing capacity
        # are fallbacks and remain explicitly estimated in the response.
        weight = parse_weight(apu.raw_material_requirements, demand_unit)
        demand_status = "reported"
        if weight["kg"] is None:
            weight = parse_weight(apu.procurement_quantity, apu.procurement_quantity_unit)
            demand_status = "estimated"
        if weight["kg"] is None:
            weight = parse_weight(apu.processing_capacity, apu.processing_capacity_unit)
            demand_status = "estimated"
        if weight["kg"] is None:
            continue
        amount_per_commodity = float(weight["kg"]) / len(names)
        if len(names) > 1:
            demand_status = "estimated"
        for name in names:
            target = by_crop.setdefault(name, {"crop": name.replace("_", " ").title(), "fpo_ids": set(), "production_kg": 0, "available_kg": 0, "demand_kg": 0, "reported_demand_kg": 0, "estimated_demand_kg": 0})
            target["demand_kg"] += amount_per_commodity
            target[f"{demand_status}_demand_kg"] += amount_per_commodity
    def export(row):
        return {**{key: value for key, value in row.items() if key != "fpo_ids"}, "fpo_count": len(row["fpo_ids"])}
    crops = [{**export(row), "shortage_kg": max(0, row["demand_kg"] - row["available_kg"])} for row in by_crop.values()]
    return {"unique_fpos": len(fpo_ids), "cleaned_master_fpos": len(master_ids), "excluded_quantities": excluded,
        "production_kg": sum(row["production_kg"] for row in by_crop.values()), "available_kg": sum(row["available_kg"] for row in by_crop.values()),
        "crops": sorted(crops, key=lambda row: row["shortage_kg"], reverse=True), "districts": [export(row) for row in by_district.values()]}
