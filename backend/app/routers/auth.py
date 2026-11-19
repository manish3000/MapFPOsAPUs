"""Auth router — login, refresh, register, change password."""
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status, Request
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from typing import Optional

from app.core.database import get_db
from app.core.security import create_access_token, create_refresh_token, decode_token
from app.core.seed import verify_password, hash_password
from app.core.deps import get_current_user
from app.core.config import settings
from app.models.user import User
from app.models.audit import AuditLog
from app.models.rbac import RegistrationRequest
from app.models.fpo import FPO
from app.models.apu import APU
from app.schemas.auth import LoginRequest, TokenResponse, RefreshRequest, ChangePasswordRequest

router = APIRouter()

MAX_FAILED_ATTEMPTS = 5
LOCKOUT_MINUTES = 15


# ── Schemas ──────────────────────────────────────────────────────────
class RegisterRequest(BaseModel):
    username: Optional[str] = None
    password: str = Field(min_length=8)
    full_name: Optional[str] = None
    email: EmailStr
    organization_name: str = Field(min_length=1, max_length=255)
    organization_type: str  # "FPO" | "APU"
    district: Optional[str] = None
    block: Optional[str] = None
    contact_details: Optional[str] = None
    registration_number: str = Field(min_length=1, max_length=100)
    legal_form: str = Field(min_length=1)
    additional_info: Optional[str] = None


# ── Helpers ──────────────────────────────────────────────────────────
def _user_dict(u: User) -> dict:
    return {
        "id": u.id,
        "username": u.username,
        "fullName": u.full_name,
        "email": u.email,
        "role": u.role,
        "accountStatus": u.account_status,
        "verificationStatus": u.verification_status,
        "adminRemarks": u.admin_remarks,
        "organizationId": u.organization_id,
        "organizationType": u.organization_type,
        "forcePasswordChange": u.force_password_change,
        "lastLogin": u.last_login.isoformat() if u.last_login else None,
    }


# ── Test credentials endpoint ────────────────────────────────────────
@router.get("/test-credentials")
async def get_test_credentials():
    if not settings.ENABLE_TEST_LOGIN:
        raise HTTPException(status_code=404, detail="Test login is disabled")
    return {
        "admin": {"username": settings.TEST_ADMIN_USERNAME, "password": settings.TEST_ADMIN_PASSWORD},
    }


# ── Register (FPO/APU self-registration) ─────────────────────────────
@router.post("/register", status_code=201)
async def register(req: RegisterRequest, db: AsyncSession = Depends(get_db)):
    """FPO/APU registration requires administrator approval before sign in."""
    # Validate org type
    if req.organization_type not in ("FPO", "APU"):
        raise HTTPException(status_code=400, detail="organization_type must be 'FPO' or 'APU'")
    if req.legal_form not in ("Cooperative Society", "Registered Company"):
        raise HTTPException(status_code=422, detail="Choose Cooperative Society or Registered Company")
    username = (req.username or req.email).strip()
    email = req.email.strip().lower()

    # Check uniqueness
    existing_user = (await db.execute(
        select(User).where((User.username == username) | (User.email == email))
    )).scalar_one_or_none()
    if existing_user:
        raise HTTPException(status_code=409, detail="Username or email already registered")

    # Reuse a matching organization record where possible; otherwise create a
    # minimal unverified record so the new user can immediately complete it.
    if req.organization_type == "FPO":
        from app.services.fpo_identity import find_registered_fpo
        org = await find_registered_fpo(db, req.organization_name, req.registration_number, active_only=True)
    else:
        org = (await db.execute(
            select(APU).where(APU.apu_name.ilike(req.organization_name.strip()), APU.is_active == True).limit(1)
        )).scalar_one_or_none()

    if not org:
        if req.organization_type == "FPO":
            org = FPO(fpo_name=req.organization_name.strip(), district=(req.district or "Not provided").strip(),
                block=(req.block or "Not provided").strip(), legal_form=req.legal_form,
                registration_number=req.registration_number.strip(), email_id=email, email_address=email,
                contact_details=req.contact_details, verified=False, is_active=True, created_by=username)
        else:
            org = APU(apu_name=req.organization_name.strip(), district=(req.district or "Not provided").strip(),
                legal_form=req.legal_form, registration_number=req.registration_number.strip(),
                email_address=email, contact_details=req.contact_details, verified=False,
                is_active=True, created_by=username)
        db.add(org)
        await db.flush()

    role = "fpo_user" if req.organization_type == "FPO" else "apu_user"

    # New accounts require administrator approval; existing accounts are untouched.
    user = User(
        username=username,
        full_name=(req.full_name or req.organization_name).strip(),
        email=email,
        hashed_password=hash_password(req.password),
        role=role,
        account_status="pending",
        verification_status="pending",
        organization_id=org.id,
        organization_type=req.organization_type,
        is_active=True,
        force_password_change=False,
    )
    db.add(user)
    await db.flush()

    # Create registration request for admin review
    reg_request = RegistrationRequest(
        user_id=user.id,
        organization_name=req.organization_name,
        organization_type=req.organization_type,
        district=(req.district or "Not provided").strip(),
        block=req.block,
        contact_details=req.contact_details,
        registration_number=req.registration_number,
        legal_form=req.legal_form,
        additional_info=req.additional_info,
        status="pending",
    )
    db.add(reg_request)

    # Audit log
    db.add(AuditLog(
        user=username,
        action="REGISTER",
        entity_type="User",
        entity_id=user.id,
        entity_name=username,
        details=f"New {req.organization_type} registration: {req.organization_name} ({req.district or 'district not provided'})",
    ))
    await db.commit()

    return {
        "message": "Registration submitted. Administrator approval is required before sign in.",
        "user_id": user.id,
        "status": "pending",
        "verification_status": user.verification_status,
    }


# ── Login ────────────────────────────────────────────────────────────
@router.post("/login", response_model=TokenResponse)
async def login(req: LoginRequest, request: Request, db: AsyncSession = Depends(get_db)):
    user: User | None = (
        await db.execute(select(User).where((User.username == req.username) | (User.email == req.username)))
    ).scalar_one_or_none()

    ip = request.client.host if request.client else "unknown"

    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")

    # Check account status — allow login but include status in response
    if user.account_status == "deactivated":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your account has been deactivated. Contact the administrator.")
    if user.account_status == "suspended":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your account has been suspended. Contact the administrator.")
    if user.account_status in ("pending", "rejected"):
        raise HTTPException(status_code=403, detail="Your account requires administrator approval before sign in.")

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

    token_data = {
        "sub": user.id,
        "username": user.username,
        "role": user.role,
        "account_status": user.account_status,
        "organization_id": user.organization_id,
        "organization_type": user.organization_type,
    }
    access = create_access_token(token_data)
    refresh = create_refresh_token(token_data)

    log = AuditLog(user=user.username, action="LOGIN", entity_type="User", entity_id=user.id,
                   entity_name=user.username, details=f"Login from {ip}", ip_address=ip)
    db.add(log)
    await db.commit()

    return TokenResponse(access_token=access, refresh_token=refresh, user=_user_dict(user))


# ── Refresh ──────────────────────────────────────────────────────────
@router.post("/refresh")
async def refresh(req: RefreshRequest, db: AsyncSession = Depends(get_db)):
    payload = decode_token(req.refresh_token)
    if not payload or payload.get("type") != "refresh":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")

    user = (await db.execute(select(User).where(User.id == payload["sub"]))).scalar_one_or_none()
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    if user.account_status in ("pending", "rejected", "suspended", "deactivated"):
        raise HTTPException(status_code=403, detail="Account is not approved for access")

    token_data = {
        "sub": user.id,
        "username": user.username,
        "role": user.role,
        "account_status": user.account_status,
        "organization_id": user.organization_id,
        "organization_type": user.organization_type,
    }
    return {
        "access_token": create_access_token(token_data),
        "refresh_token": create_refresh_token(token_data),
        "token_type": "bearer",
    }


# ── Change Password ──────────────────────────────────────────────────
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


# ── Get Current User ─────────────────────────────────────────────────
@router.get("/me")
async def get_me(current_user: User = Depends(get_current_user)):
    return _user_dict(current_user)
