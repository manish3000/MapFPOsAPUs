"""Auth router — login, refresh, logout, change password."""
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status, Request
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.core.database import get_db
from app.core.security import create_access_token, create_refresh_token, decode_token
from app.core.seed import verify_password, hash_password
from app.core.deps import get_current_user
from app.core.config import settings
from app.models.user import User
from app.models.audit import AuditLog
from app.schemas.auth import LoginRequest, TokenResponse, RefreshRequest, ChangePasswordRequest

router = APIRouter()

MAX_FAILED_ATTEMPTS = 5
LOCKOUT_MINUTES = 15


@router.get("/test-credentials")
async def get_test_credentials():
    """Return disposable login credentials only when test login is explicitly enabled."""
    if not settings.ENABLE_TEST_LOGIN:
        raise HTTPException(status_code=404, detail="Test login is disabled")
    return {
        "admin": {"username": settings.TEST_ADMIN_USERNAME, "password": settings.TEST_ADMIN_PASSWORD},
        "viewer": {"username": settings.TEST_VIEWER_USERNAME, "password": settings.TEST_VIEWER_PASSWORD},
    }


def _user_dict(u: User) -> dict:
    return {
        "id": u.id,
        "username": u.username,
        "fullName": u.full_name,
        "email": u.email,
        "role": u.role,
        "forcePasswordChange": u.force_password_change,
        "lastLogin": u.last_login.isoformat() if u.last_login else None,
    }


@router.post("/login", response_model=TokenResponse)
async def login(req: LoginRequest, request: Request, db: AsyncSession = Depends(get_db)):
    user: User | None = (
        await db.execute(select(User).where((User.username == req.username) | (User.email == req.username)))
    ).scalar_one_or_none()

    ip = request.client.host if request.client else "unknown"

    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")

    # Check lockout
    if user.locked_until and user.locked_until > datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_423_LOCKED,
            detail=f"Account locked until {user.locked_until.isoformat()}. Too many failed attempts.",
        )

    if not verify_password(req.password, user.hashed_password):
        user.failed_attempts = (user.failed_attempts or 0) + 1
        if user.failed_attempts >= MAX_FAILED_ATTEMPTS:
            from datetime import timedelta
            user.locked_until = datetime.now(timezone.utc) + timedelta(minutes=LOCKOUT_MINUTES)
            user.failed_attempts = 0
        await db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")

    # Successful login
    user.failed_attempts = 0
    user.locked_until = None
    user.last_login = datetime.now(timezone.utc)
    await db.commit()

    token_data = {"sub": user.id, "username": user.username, "role": user.role}
    access = create_access_token(token_data)
    refresh = create_refresh_token(token_data)

    log = AuditLog(user=user.username, action="LOGIN", entity_type="User", entity_id=user.id,
                   entity_name=user.username, details=f"Login from {ip}", ip_address=ip)
    db.add(log)
    await db.commit()

    return TokenResponse(access_token=access, refresh_token=refresh, user=_user_dict(user))


@router.post("/refresh")
async def refresh(req: RefreshRequest, db: AsyncSession = Depends(get_db)):
    payload = decode_token(req.refresh_token)
    if not payload or payload.get("type") != "refresh":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")

    user = (await db.execute(select(User).where(User.id == payload["sub"]))).scalar_one_or_none()
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")

    token_data = {"sub": user.id, "username": user.username, "role": user.role}
    return {
        "access_token": create_access_token(token_data),
        "refresh_token": create_refresh_token(token_data),
        "token_type": "bearer",
    }


@router.post("/change-password")
async def change_password(
    req: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not verify_password(req.current_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Current password is incorrect")

    current_user.hashed_password = hash_password(req.new_password)
    current_user.force_password_change = False
    await db.commit()
    return {"message": "Password changed successfully"}


@router.get("/me")
async def get_me(current_user: User = Depends(get_current_user)):
    return _user_dict(current_user)

