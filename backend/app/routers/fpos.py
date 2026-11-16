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

router = APIRouter()


def _to_out(f: FPO) -> FPOOut:
    return FPOOut.model_validate(f)


def _log(db, user, action, entity_id, entity_name, details):
    log = AuditLog(user=user.username, action=action, entity_type="FPO",
                   entity_id=entity_id, entity_name=entity_name, details=details)
    db.add(log)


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
        q = q.where(FPO.major_crops.ilike(f"%{crop}%"))
    if search:
        q = q.where(or_(
            FPO.fpo_name.ilike(f"%{search}%"),
            FPO.district.ilike(f"%{search}%"),
            FPO.block.ilike(f"%{search}%"),
            FPO.pincode.ilike(f"%{search}%"),
        ))
    if verified is not None:
        q = q.where(FPO.verified == verified)
    if record_source:
        q = q.where(FPO.record_source == record_source)

    total = (await db.execute(select(func.count()).select_from(q.subquery()))).scalar_one()
    items = (await db.execute(q.offset((page - 1) * page_size).limit(page_size))).scalars().all()
    return FPOListResponse(
        items=[_to_out(f) for f in items],
        total=total,
        page=page,
        page_size=page_size,
        pages=math.ceil(total / page_size) if total else 1,
    )


@router.get("/{fpo_id}", response_model=FPOOut)
async def get_fpo(fpo_id: str, current_user: User | None = Depends(get_optional_user), db: AsyncSession = Depends(get_db)):
    q = select(FPO).where(FPO.id == fpo_id, FPO.is_active == True)
    if current_user and current_user.role in ("fpo_user", "apu_user") and (current_user.role != "fpo_user" or current_user.organization_id != fpo_id):
        raise HTTPException(status_code=404, detail="FPO not found")
    fpo = (await db.execute(q)).scalar_one_or_none()
    if not fpo:
        raise HTTPException(status_code=404, detail="FPO not found")
    return _to_out(fpo)


@router.post("", response_model=FPOOut, status_code=201)
async def create_fpo(
    data: FPOCreate,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    fpo = FPO(**data.model_dump(), created_by=current_user.username)
    db.add(fpo)
    await db.flush()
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
    fpo = (await db.execute(select(FPO).where(FPO.id == fpo_id, FPO.is_active == True))).scalar_one_or_none()
    if not fpo:
        raise HTTPException(status_code=404, detail="FPO not found")

    update_data = data.model_dump(exclude_unset=True)
    for key, val in update_data.items():
        setattr(fpo, key, val)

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
    fpo = (await db.execute(select(FPO).where(FPO.id == fpo_id, FPO.is_active == True))).scalar_one_or_none()
    if not fpo:
        raise HTTPException(status_code=404, detail="FPO not found")
    fpo.verified = not fpo.verified
    linked_users = (await db.execute(select(User).where(User.organization_id == fpo.id, User.organization_type == "FPO"))).scalars().all()
    for linked_user in linked_users:
        linked_user.verification_status = "verified" if fpo.verified else "pending"
        if fpo.verified: linked_user.admin_remarks = None
    _log(db, current_user, "VERIFY", fpo.id, fpo.fpo_name,
         f"{'Verified' if fpo.verified else 'Unverified'} FPO: {fpo.fpo_name}")
    await db.commit()
    await db.refresh(fpo)
    return _to_out(fpo)
