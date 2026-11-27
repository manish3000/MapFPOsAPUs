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
from app.utils.commodities import canonical_commodity, resolve_commodity, GROUPS, ITEMS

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
    parts = [name.strip() for name in re.split(r"[;,/|]+", raw_material) if name.strip()]
    resolutions = [resolve_commodity(name, "raw_material") for name in parts]
    names = list(dict.fromkeys(result["id"] for result in resolutions
                               if result["status"] == "matched" and result["kind"] == "raw_material"))
    if any(result["status"] != "matched" or result["kind"] != "raw_material" for result in resolutions):
        names = []  # Ambiguous inputs cannot inherit the full total as known-crop demand.
    unit = apu.raw_material_requirements_unit
    if not unit:
        for key in source_data:
            normalized = key.casefold()
            if "yearly need of raw material for production" in normalized and "quintal" in normalized:
                unit = "quintal"
                break
    return names, unit


def apu_demand_groups(apu):
    source_data = apu.source_data if isinstance(apu.source_data, dict) else {}
    raw_material = next((str(value).strip() for key, value in source_data.items()
                         if "raw material" in str(key).casefold() and "mou" in str(key).casefold() and value not in (None, "")), "")
    if not raw_material or raw_material.casefold() in {"n/a", "na", "not recorded", "-"}:
        raw_material = apu.major_crops or ""
    parts = [part.strip() for part in re.split(r"[;,/|]+", raw_material) if part.strip()]
    resolved = [resolve_commodity(part, "raw_material") for part in parts]
    if not resolved or any(item["status"] != "matched" or item["kind"] != "group" for item in resolved):
        return []
    return list(dict.fromkeys(item["group"] for item in resolved))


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
    unique_apus = {}
    for apu in apus:
        source_data = apu.source_data if isinstance(apu.source_data, dict) else {}
        registration = str(apu.cin or apu.registration_number or "").strip().casefold()
        source_file = str(source_data.get("Source File") or "").strip().casefold()
        source_row = str(source_data.get("Source Row No.") or "").strip().casefold()
        key = f"registration:{registration}" if registration else f"source:{source_file}:{source_row}" if source_file and source_row else f"id:{apu.id}"
        unique_apus.setdefault(key, apu)
    apus = list(unique_apus.values())
    by_crop, by_group, by_district = {}, {}, {}
    fpo_ids, master_ids, excluded = set(), set(), 0
    for fpo in fpos:
        details = [d for d in fpo.crop_details if d.is_active and d.review_status == "confirmed" and not d.crop_review and (not crop or canonical_commodity(d.crop, "crop") == canonical_commodity(crop, "crop"))]
        if crop and not details:
            continue
        fpo_ids.add(fpo.id)
        if fpo.external_fpo_id:
            master_ids.add(fpo.external_fpo_id)
        district_row = by_district.setdefault(fpo.district, {"district": fpo.district, "fpo_ids": set(), "production_kg": 0, "available_kg": 0})
        district_row["fpo_ids"].add(fpo.id)
        for detail in details:
            key = canonical_commodity(detail.crop, "crop")
            if not key:
                continue
            item = ITEMS[key]
            target = by_crop.setdefault(key, {"crop": item["name"], "commodity_id": key, "group": item["group"], "group_name": GROUPS[item["group"]], "fpo_ids": set(), "apu_ids": set(), "production_kg": 0, "available_kg": 0, "demand_kg": 0, "reported_demand_kg": 0, "estimated_demand_kg": 0})
            target["fpo_ids"].add(fpo.id)
            group_target = by_group.setdefault(item["group"], {"group": item["group"], "group_name": GROUPS[item["group"]], "crop_ids": set(), "fpo_ids": set(), "apu_ids": set(), "production_kg": 0, "available_kg": 0, "demand_kg": 0, "reported_demand_kg": 0, "estimated_demand_kg": 0})
            group_target["crop_ids"].add(key)
            group_target["fpo_ids"].add(fpo.id)
            for field, output in (("available", "available_kg"), ("produce", "production_kg")):
                value = confirmed_quantity(detail, field)
                if value is None:
                    if getattr(detail, field + "_quantity_original") or getattr(detail, field + "_quantity_kg") is not None:
                        excluded += 1
                else:
                    target[output] += value
                    group_target[output] += value
                    district_row[output] += value
        source_categories = [part.strip() for part in re.split(r"[;,/|]+", fpo.major_crops or "") if part.strip()]
        parent_groups = list(dict.fromkeys(result["group"] for result in (resolve_commodity(part, "crop") for part in source_categories)
                                           if result["status"] == "matched" and result["kind"] == "group"))
        for group_id in parent_groups:
            group_target = by_group.setdefault(group_id, {"group": group_id, "group_name": GROUPS[group_id], "crop_ids": set(), "fpo_ids": set(), "apu_ids": set(), "production_kg": 0, "available_kg": 0, "demand_kg": 0, "reported_demand_kg": 0, "estimated_demand_kg": 0})
            group_target["fpo_ids"].add(fpo.id)
    apu_ids = set()
    for apu in apus:
        names, demand_unit = apu_demand_source(apu)
        group_names = apu_demand_groups(apu)
        if not names and not group_names:
            continue
        if crop and canonical_commodity(crop, "raw_material") not in names:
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
        apu_ids.add(apu.id)
        listed_count = len(names) + len(group_names)
        amount_per_commodity = float(weight["kg"]) / listed_count if weight["kg"] is not None and listed_count else None
        if listed_count > 1 and amount_per_commodity is not None:
            demand_status = "estimated"
        for name in names:
            item = ITEMS[name]
            target = by_crop.setdefault(name, {"crop": item["name"], "commodity_id": name, "group": item["group"], "group_name": GROUPS[item["group"]], "fpo_ids": set(), "apu_ids": set(), "production_kg": 0, "available_kg": 0, "demand_kg": 0, "reported_demand_kg": 0, "estimated_demand_kg": 0})
            target["apu_ids"].add(apu.id)
            group_target = by_group.setdefault(item["group"], {"group": item["group"], "group_name": GROUPS[item["group"]], "crop_ids": set(), "fpo_ids": set(), "apu_ids": set(), "production_kg": 0, "available_kg": 0, "demand_kg": 0, "reported_demand_kg": 0, "estimated_demand_kg": 0})
            group_target["crop_ids"].add(name)
            group_target["apu_ids"].add(apu.id)
            if amount_per_commodity is not None:
                target["demand_kg"] += amount_per_commodity
                target[f"{demand_status}_demand_kg"] += amount_per_commodity
                group_target["demand_kg"] += amount_per_commodity
                group_target[f"{demand_status}_demand_kg"] += amount_per_commodity
        for group_id in group_names:
            group_target = by_group.setdefault(group_id, {"group": group_id, "group_name": GROUPS[group_id], "crop_ids": set(), "fpo_ids": set(), "apu_ids": set(), "production_kg": 0, "available_kg": 0, "demand_kg": 0, "reported_demand_kg": 0, "estimated_demand_kg": 0})
            group_target["apu_ids"].add(apu.id)
            if amount_per_commodity is not None:
                group_target["demand_kg"] += amount_per_commodity
                group_target[f"{demand_status}_demand_kg"] += amount_per_commodity
    def export(row):
        return {**{key: value for key, value in row.items() if not isinstance(value, set)},
            "fpo_count": len(row.get("fpo_ids", set())), "apu_count": len(row.get("apu_ids", set())),
            **({"crop_count": len(row.get("crop_ids", set()))} if "crop_ids" in row else {})}
    crops = [{**export(row), "shortage_kg": max(0, row["demand_kg"] - row["available_kg"])} for row in by_crop.values()]
    groups = [{**export(row), "shortage_kg": max(0, row["demand_kg"] - row["available_kg"])} for row in by_group.values()]
    return {"unique_fpos": len(fpo_ids), "cleaned_master_fpos": len(master_ids), "excluded_quantities": excluded,
        "unique_apus": len({apu.id for apu in apus}),
        "production_kg": sum(row["production_kg"] for row in by_crop.values()), "available_kg": sum(row["available_kg"] for row in by_crop.values()),
        "crops": sorted(crops, key=lambda row: row["shortage_kg"], reverse=True),
        "groups": sorted(groups, key=lambda row: row["shortage_kg"], reverse=True), "districts": [export(row) for row in by_district.values()]}
