"""FPO CRUD router."""
import math
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, or_

from app.core.database import get_db
from app.core.deps import get_current_user, get_optional_user, require_admin
from app.models.fpo import FPO
from app.models.audit import AuditLog
from app.models.user import User
from app.schemas.fpo import FPOCreate, FPOUpdate, FPOOut, FPOListResponse
from app.services.crop_details import save_crop_details
from app.services.fpo_validation import validate_fpo_fields
from app.services.fpo_identity import canonical_fpo_id, attach_merged_ids, find_registered_fpo
from app.models.crop_detail import CropProductDetail, FPOIdentityAlias
from app.services.commodity_review import record_commodity_issues
from app.utils.commodities import resolve_commodity

router = APIRouter()


def _to_out(f: FPO) -> FPOOut:
    result = FPOOut.model_validate(f)
    if f.crop_details or f.external_fpo_id:
        from app.services.crop_details import detail_totals
        totals = detail_totals(f)
        result.produce_quantity_kg = totals["produce"]
        result.available_quantity_for_sale_kg = totals["available"]
    return result


def _log(db, user, action, entity_id, entity_name, details):
    log = AuditLog(user=user.username, action=action, entity_type="FPO",
                   entity_id=entity_id, entity_name=entity_name, details=details)
    db.add(log)


async def _record_parent_commodity_issues(db, fpo):
    source = fpo.import_source_data if isinstance(fpo.import_source_data, dict) else {}
    await record_commodity_issues(db, fpo_id=fpo.id, issues=source.get("__commodity_review__", []), source=source)


@router.get("", response_model=FPOListResponse)
async def list_fpos(
    district: str | None = Query(None),
    crop: str | None = Query(None),
    block: str | None = Query(None),
    search: str | None = Query(None),
    verified: bool | None = Query(None),
    record_source: str | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=500),
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    q = select(FPO).where(FPO.is_active == True)
    if not current_user or current_user.role == "admin":
        q = q.where(~FPO.id.in_(select(FPOIdentityAlias.existing_id)))
    if current_user and current_user.role in ("fpo_user", "apu_user"):
        if current_user.role != "fpo_user" or not current_user.organization_id:
            q = q.where(FPO.id == "")
        else:
            q = q.where(FPO.id == current_user.organization_id)
    if district:
        q = q.where(FPO.district.ilike(f"%{district}%"))
    if block:
        q = q.where(FPO.block.ilike(f"%{block}%"))
    if crop:
        resolved = resolve_commodity(crop, "crop")
        needle = resolved["name"] if resolved["status"] == "matched" and resolved["kind"] == "crop" else crop
        q = q.where(or_(FPO.crop_details.any(CropProductDetail.crop.ilike(f"%{needle}%")), FPO.major_crops.ilike(f"%{needle}%")))
    if search:
        matching_id = await canonical_fpo_id(db, search.strip())
        q = q.where(or_(
            FPO.id == matching_id,
            FPO.fpo_name.ilike(f"%{search}%"),
            FPO.registration_number.ilike(f"%{search}%"),
            FPO.district.ilike(f"%{search}%"),
            FPO.block.ilike(f"%{search}%"),
            FPO.pincode.ilike(f"%{search}%"),
            FPO.external_fpo_id.ilike(f"%{search}%"),
            FPO.crop_details.any(CropProductDetail.crop.ilike(f"%{search}%")),
        ))
    if verified is not None:
        q = q.where(FPO.verified == verified)
    if record_source:
        q = q.where(FPO.record_source == record_source)

    total = (await db.execute(select(func.count()).select_from(q.subquery()))).scalar_one()
    items = (await db.execute(q.offset((page - 1) * page_size).limit(page_size))).scalars().all()
    await attach_merged_ids(db, items)
    return FPOListResponse(
        items=[_to_out(f) for f in items],
        total=total,
        page=page,
        page_size=page_size,
        pages=math.ceil(total / page_size) if total else 1,
    )


@router.get("/{fpo_id}", response_model=FPOOut)
async def get_fpo(fpo_id: str, current_user: User | None = Depends(get_optional_user), db: AsyncSession = Depends(get_db)):
    fpo_id = await canonical_fpo_id(db, fpo_id)
    q = select(FPO).where(FPO.id == fpo_id, FPO.is_active == True)
    if current_user and current_user.role in ("fpo_user", "apu_user") and (current_user.role != "fpo_user" or current_user.organization_id != fpo_id):
        raise HTTPException(status_code=404, detail="FPO not found")
    fpo = (await db.execute(q)).scalar_one_or_none()
    if not fpo:
        raise HTTPException(status_code=404, detail="FPO not found")
    await attach_merged_ids(db, [fpo])
    return _to_out(fpo)


@router.post("", response_model=FPOOut, status_code=201)
async def create_fpo(
    data: FPOCreate,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    values = data.model_dump(exclude={"crop_details"})
    validate_fpo_fields(values)
    existing = await find_registered_fpo(db, data.fpo_name, data.registration_number, district=data.district)
    if existing:
        raise HTTPException(409, "This registration number and FPO name already exist. Add crops/products to the existing FPO.")
    fpo = FPO(**values, created_by=current_user.username, crop_details=[])
    db.add(fpo)
    await db.flush()
    await save_crop_details(db, fpo, [row.model_dump() for row in data.crop_details] if data.crop_details is not None else None, current_user.username, admin=True)
    await db.flush()
    await _record_parent_commodity_issues(db, fpo)
    _log(db, current_user, "CREATE", fpo.id, fpo.fpo_name, f"Created FPO: {fpo.fpo_name}")
    await db.commit()
    await db.refresh(fpo)
    return _to_out(fpo)


@router.put("/{fpo_id}", response_model=FPOOut)
async def update_fpo(
    fpo_id: str,
    data: FPOUpdate,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    fpo_id = await canonical_fpo_id(db, fpo_id)
    fpo = (await db.execute(select(FPO).where(FPO.id == fpo_id, FPO.is_active == True))).scalar_one_or_none()
    if not fpo:
        raise HTTPException(status_code=404, detail="FPO not found")

    update_data = data.model_dump(exclude_unset=True)
    validate_fpo_fields(update_data, fpo)
    identity = await find_registered_fpo(db, update_data.get("fpo_name", fpo.fpo_name), update_data.get("registration_number", fpo.registration_number), district=update_data.get("district", fpo.district))
    if identity and identity.id != fpo.id:
        raise HTTPException(409, "This registration number and FPO name belong to another FPO. Add crops/products there.")
    if fpo.external_fpo_id and "external_fpo_id" in update_data and update_data["external_fpo_id"] != fpo.external_fpo_id:
        raise HTTPException(409, "The imported FPO ID is immutable")
    details = update_data.pop("crop_details", None)
    for key, val in update_data.items():
        setattr(fpo, key, val)
    await save_crop_details(db, fpo, details, current_user.username, admin=True)
    await db.flush()
    await _record_parent_commodity_issues(db, fpo)

    _log(db, current_user, "UPDATE", fpo.id, fpo.fpo_name, f"Updated FPO: {fpo.fpo_name}")
    await db.commit()
    await db.refresh(fpo)
    return _to_out(fpo)


@router.delete("/{fpo_id}", status_code=204)
async def delete_fpo(
    fpo_id: str,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    fpo_id = await canonical_fpo_id(db, fpo_id)
    fpo = (await db.execute(select(FPO).where(FPO.id == fpo_id, FPO.is_active == True))).scalar_one_or_none()
    if not fpo:
        raise HTTPException(status_code=404, detail="FPO not found")
    fpo.is_active = False
    _log(db, current_user, "DELETE", fpo.id, fpo.fpo_name, f"Deleted FPO: {fpo.fpo_name}")
    await db.commit()


@router.patch("/{fpo_id}/verify", response_model=FPOOut)
async def verify_fpo(
    fpo_id: str,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    fpo_id = await canonical_fpo_id(db, fpo_id)
    fpo = (await db.execute(select(FPO).where(FPO.id == fpo_id, FPO.is_active == True))).scalar_one_or_none()
    if not fpo:
        raise HTTPException(status_code=404, detail="FPO not found")
    fpo.verified = not fpo.verified
    related_ids = [fpo.id, *(await db.execute(select(FPOIdentityAlias.existing_id).where(FPOIdentityAlias.canonical_id == fpo.id))).scalars().all()]
    linked_users = (await db.execute(select(User).where(User.organization_id.in_(related_ids), User.organization_type == "FPO"))).scalars().all()
    for linked_user in linked_users:
        linked_user.verification_status = "verified" if fpo.verified else "pending"
        if fpo.verified: linked_user.admin_remarks = None
    _log(db, current_user, "VERIFY", fpo.id, fpo.fpo_name,
         f"{'Verified' if fpo.verified else 'Unverified'} FPO: {fpo.fpo_name}")
    await db.commit()
    await db.refresh(fpo)
    return _to_out(fpo)
