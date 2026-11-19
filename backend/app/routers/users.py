"""Admin Users CRUD router."""
import math
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from typing import Optional

from app.core.database import get_db
from app.core.deps import require_super_admin
from app.core.seed import hash_password
from app.models.user import User
from app.models.audit import AuditLog

router = APIRouter()


class UserCreate(BaseModel):
    username: str
    full_name: str
    email: str
    password: str
    role: str = "fpo_user"


class UserUpdate(BaseModel):
    full_name: Optional[str] = None
    email: Optional[str] = None
    role: Optional[str] = None
    is_active: Optional[bool] = None


class PasswordReset(BaseModel):
    password: str


class AccountStatusUpdate(BaseModel):
    status: str


def _user_out(u: User) -> dict:
    return {
        "id": u.id,
        "username": u.username,
        "fullName": u.full_name,
        "email": u.email,
        "role": u.role,
        "accountStatus": u.account_status,
        "organizationId": u.organization_id,
        "organizationType": u.organization_type,
        "isActive": u.is_active,
        "lastLogin": u.last_login.isoformat() if u.last_login else None,
        "createdAt": u.created_at.isoformat(),
    }


@router.get("")
async def list_users(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    current_user: User = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    q = select(User)
    total = (await db.execute(select(func.count()).select_from(q.subquery()))).scalar_one()
    items = (await db.execute(q.offset((page - 1) * page_size).limit(page_size))).scalars().all()
    return {
        "items": [_user_out(u) for u in items],
        "total": total,
        "page": page,
        "pages": math.ceil(total / page_size) if total else 1,
    }


@router.post("", status_code=201)
async def create_user(
    data: UserCreate,
    current_user: User = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    if data.role not in ("admin", "fpo_user", "apu_user"):
        raise HTTPException(status_code=422, detail="Role must be admin, fpo_user, or apu_user")
    if data.role != "admin":
        raise HTTPException(status_code=422, detail="FPO/APU users must register and be linked to an organization before approval")
    existing = (await db.execute(select(User).where(User.username == data.username))).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=400, detail="Username already exists")

    user = User(
        username=data.username,
        full_name=data.full_name,
        email=data.email,
        hashed_password=hash_password(data.password),
        role=data.role,
        is_active=True,
        force_password_change=True,
    )
    db.add(user)
    await db.flush()

    log = AuditLog(user=current_user.username, action="CREATE", entity_type="User",
                   entity_id=user.id, entity_name=user.username,
                   details=f"Created user: {user.username} (role: {user.role})")
    db.add(log)
    await db.commit()
    await db.refresh(user)
    return _user_out(user)


@router.put("/{user_id}")
async def update_user(
    user_id: str,
    data: UserUpdate,
    current_user: User = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if data.role is not None and data.role not in ("admin", "fpo_user", "apu_user"):
        raise HTTPException(status_code=422, detail="Role must be admin, fpo_user, or apu_user")
    if data.role in ("fpo_user", "apu_user") and not user.organization_id:
        raise HTTPException(status_code=422, detail="FPO/APU roles require an approved organization link")
    if user_id == current_user.id and (data.is_active is False or data.role not in (None, "admin")):
        raise HTTPException(status_code=400, detail="Administrators cannot deactivate or demote their own account")

    for field, val in data.model_dump(exclude_unset=True).items():
        setattr(user, field, val)

    log = AuditLog(user=current_user.username, action="UPDATE", entity_type="User",
                   entity_id=user.id, entity_name=user.username,
                   details=f"Updated user: {user.username}")
    db.add(log)
    await db.commit()
    await db.refresh(user)
    return _user_out(user)


@router.delete("/{user_id}", status_code=204)
async def delete_user(
    user_id: str,
    current_user: User = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    if user_id == current_user.id:
        raise HTTPException(status_code=400, detail="Administrators cannot deactivate their own account")
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user.is_active = False
    log = AuditLog(user=current_user.username, action="DELETE", entity_type="User",
                   entity_id=user.id, entity_name=user.username,
                   details=f"Deactivated user: {user.username}")
    db.add(log)
    await db.commit()


@router.put("/{user_id}/password")
async def reset_password(
    user_id: str,
    data: PasswordReset,
    current_user: User = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
):
    if len(data.password) < 12:
        raise HTTPException(status_code=422, detail="Password must contain at least 12 characters")
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user.hashed_password = hash_password(data.password)
    user.force_password_change = True
    user.failed_attempts = 0
    user.locked_until = None
    db.add(AuditLog(user=current_user.username, action="PASSWORD_RESET", entity_type="User", entity_id=user.id, entity_name=user.username, details="Password reset by administrator"))
    await db.commit()
    return {"message": "Password reset successfully"}


@router.patch("/{user_id}/status")
async def update_account_status(user_id: str, data: AccountStatusUpdate,
        current_user: User = Depends(require_super_admin), db: AsyncSession = Depends(get_db)):
    if data.status not in ("approved", "suspended", "deactivated"):
        raise HTTPException(status_code=422, detail="Status must be approved, suspended, or deactivated")
    if user_id == current_user.id and data.status != "approved":
        raise HTTPException(status_code=400, detail="Administrators cannot suspend or deactivate their own account")
    target = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    target.account_status = data.status
    target.is_active = data.status != "deactivated"
    log = AuditLog(user=current_user.username, action="ACCOUNT_STATUS", entity_type="User", entity_id=target.id,
        entity_name=target.username, details=f"Account status changed to {data.status}")
    db.add(log); await db.commit()
    return _user_out(target)

