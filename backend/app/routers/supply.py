"""Crop and district analytics from normalized confirmed quantities."""
from collections import defaultdict
from fastapi import APIRouter, Depends
from sqlalchemy import select
from app.core.database import get_db
from app.core.deps import get_optional_user
from app.models.fpo import FPO
from app.models.apu import APU
from app.models.crop_detail import CropProductDetail, FPOIdentityAlias
from app.schemas.crop_detail import confirmed_quantity
from app.utils.weights import parse_weight

router = APIRouter()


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
        details = [d for d in fpo.crop_details if d.is_active and (not crop or (d.crop or "").casefold() == crop.casefold())]
        if crop and not details:
            continue
        fpo_ids.add(fpo.id)
        if fpo.external_fpo_id:
            master_ids.add(fpo.external_fpo_id)
        district_row = by_district.setdefault(fpo.district, {"district": fpo.district, "fpo_ids": set(), "production_kg": 0, "available_kg": 0})
        district_row["fpo_ids"].add(fpo.id)
        for detail in details:
            name = detail.crop or detail.working_product_name or "Unspecified"
            target = by_crop.setdefault(name, {"crop": name, "fpo_ids": set(), "production_kg": 0, "available_kg": 0, "demand_kg": 0})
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
        names = [name.strip() for name in (apu.major_crops or "").split(";") if name.strip()]
        # A total covering several crops has no safe crop allocation.
        if len(names) != 1 or (crop and names[0].casefold() != crop.casefold()):
            continue
        name = names[0]
        target = by_crop.setdefault(name, {"crop": name, "fpo_ids": set(), "production_kg": 0, "available_kg": 0, "demand_kg": 0})
        weight = parse_weight(apu.procurement_quantity, apu.procurement_quantity_unit)
        if weight["kg"] is not None:
            target["demand_kg"] += float(weight["kg"])
    def export(row):
        return {**{key: value for key, value in row.items() if key != "fpo_ids"}, "fpo_count": len(row["fpo_ids"])}
    crops = [{**export(row), "shortage_kg": max(0, row["demand_kg"] - row["available_kg"])} for row in by_crop.values()]
    return {"unique_fpos": len(fpo_ids), "cleaned_master_fpos": len(master_ids), "excluded_quantities": excluded,
        "production_kg": sum(row["production_kg"] for row in by_crop.values()), "available_kg": sum(row["available_kg"] for row in by_crop.values()),
        "crops": sorted(crops, key=lambda row: row["shortage_kg"], reverse=True), "districts": [export(row) for row in by_district.values()]}
