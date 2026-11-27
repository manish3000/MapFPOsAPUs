"""APU CRUD router."""
import math
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, or_

from app.core.database import get_db
from app.core.deps import get_optional_user, require_admin
from app.models.apu import APU
from app.models.audit import AuditLog
from app.models.user import User
from app.schemas.apu import APUCreate, APUUpdate, APUOut, APUListResponse
from app.utils.commodities import commodity_review_items, normalize_commodity_list
from app.services.commodity_review import record_commodity_issues
from app.utils.commodities import resolve_commodity

router = APIRouter()


def _to_out(a: APU) -> APUOut:
    return APUOut.model_validate(a)


def _log(db, user, action, entity_id, entity_name, details):
    log = AuditLog(user=user.username, action=action, entity_type="APU",
                   entity_id=entity_id, entity_name=entity_name, details=details)
    db.add(log)


async def _normalize_apu_commodities(db, apu):
    source = dict(apu.source_data or {})
    originals = source.get("__normalization_originals__")
    originals = dict(originals) if isinstance(originals, dict) else {}
    reviews = []
    for field in ("major_crops", "commodities"):
        value = getattr(apu, field)
        if not value:
            continue
        normalized = normalize_commodity_list(value, "raw_material")
        if normalized != value:
            originals.setdefault(field, value)
            setattr(apu, field, normalized)
        reviews.extend(commodity_review_items(value, field, "raw_material"))
    raw_material = next((value for label, value in source.items() if "raw material" in str(label).casefold() and "mou" in str(label).casefold() and value not in (None, "")), None)
    if raw_material is not None:
        reviews.extend(commodity_review_items(raw_material, "Raw Material (MoU)", "raw_material"))
    if originals:
        source["__normalization_originals__"] = originals
    source["__commodity_review__"] = reviews
    apu.source_data = source
    await record_commodity_issues(db, apu_id=apu.id, issues=reviews, source=source)


@router.get("", response_model=APUListResponse)
async def list_apus(
    district: str | None = Query(None),
    crop: str | None = Query(None),
    search: str | None = Query(None),
    verified: bool | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=500),
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    q = select(APU).where(APU.is_active == True)
    if current_user and current_user.role in ("fpo_user", "apu_user"):
        if current_user.role != "apu_user" or not current_user.organization_id:
            q = q.where(APU.id == "")
        else:
            q = q.where(APU.id == current_user.organization_id)
    if district:
        q = q.where(APU.district.ilike(f"%{district}%"))
    if crop:
        resolved = resolve_commodity(crop, "raw_material")
        needle = resolved["name"] if resolved["status"] == "matched" and resolved["kind"] == "raw_material" else crop
        q = q.where(APU.major_crops.ilike(f"%{needle}%"))
    if search:
        q = q.where(or_(
            APU.apu_name.ilike(f"%{search}%"),
            APU.district.ilike(f"%{search}%"),
            APU.pincode.ilike(f"%{search}%"),
        ))
    if verified is not None:
        q = q.where(APU.verified == verified)

    total = (await db.execute(select(func.count()).select_from(q.subquery()))).scalar_one()
    items = (await db.execute(q.offset((page - 1) * page_size).limit(page_size))).scalars().all()
    return APUListResponse(
        items=[_to_out(a) for a in items],
        total=total,
        page=page,
        page_size=page_size,
        pages=math.ceil(total / page_size) if total else 1,
    )


@router.get("/{apu_id}", response_model=APUOut)
async def get_apu(apu_id: str, current_user: User | None = Depends(get_optional_user), db: AsyncSession = Depends(get_db)):
    if current_user and current_user.role in ("fpo_user", "apu_user") and (current_user.role != "apu_user" or current_user.organization_id != apu_id):
        raise HTTPException(status_code=404, detail="APU not found")
    apu = (await db.execute(select(APU).where(APU.id == apu_id, APU.is_active == True))).scalar_one_or_none()
    if not apu:
        raise HTTPException(status_code=404, detail="APU not found")
    return _to_out(apu)


@router.post("", response_model=APUOut, status_code=201)
async def create_apu(
    data: APUCreate,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    apu = APU(**data.model_dump(), created_by=current_user.username)
    db.add(apu)
    await db.flush()
    await _normalize_apu_commodities(db, apu)
    _log(db, current_user, "CREATE", apu.id, apu.apu_name, f"Created APU: {apu.apu_name}")
    await db.commit()
    await db.refresh(apu)
    return _to_out(apu)


@router.put("/{apu_id}", response_model=APUOut)
async def update_apu(
    apu_id: str,
    data: APUUpdate,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    apu = (await db.execute(select(APU).where(APU.id == apu_id, APU.is_active == True))).scalar_one_or_none()
    if not apu:
        raise HTTPException(status_code=404, detail="APU not found")

    for key, val in data.model_dump(exclude_unset=True).items():
        setattr(apu, key, val)

    await _normalize_apu_commodities(db, apu)

    _log(db, current_user, "UPDATE", apu.id, apu.apu_name, f"Updated APU: {apu.apu_name}")
    await db.commit()
    await db.refresh(apu)
    return _to_out(apu)


@router.delete("/{apu_id}", status_code=204)
async def delete_apu(
    apu_id: str,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    apu = (await db.execute(select(APU).where(APU.id == apu_id, APU.is_active == True))).scalar_one_or_none()
    if not apu:
        raise HTTPException(status_code=404, detail="APU not found")
    apu.is_active = False
    _log(db, current_user, "DELETE", apu.id, apu.apu_name, f"Deleted APU: {apu.apu_name}")
    await db.commit()


@router.patch("/{apu_id}/verify", response_model=APUOut)
async def verify_apu(
    apu_id: str,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    apu = (await db.execute(select(APU).where(APU.id == apu_id, APU.is_active == True))).scalar_one_or_none()
    if not apu:
        raise HTTPException(status_code=404, detail="APU not found")
    apu.verified = not apu.verified
    linked_users = (await db.execute(select(User).where(User.organization_id == apu.id, User.organization_type == "APU"))).scalars().all()
    for linked_user in linked_users:
        linked_user.verification_status = "verified" if apu.verified else "pending"
        if apu.verified: linked_user.admin_remarks = None
    _log(db, current_user, "VERIFY", apu.id, apu.apu_name,
         f"{'Verified' if apu.verified else 'Unverified'} APU: {apu.apu_name}")
    await db.commit()
    await db.refresh(apu)
    return _to_out(apu)

