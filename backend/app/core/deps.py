"""Dependency injection helpers for RBAC."""
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.core.database import get_db
from app.core.security import decode_token
from app.models.user import User

bearer_scheme = HTTPBearer()
# Allow optional auth (no 403 if token missing — used for public endpoints)
bearer_scheme_optional = HTTPBearer(auto_error=False)


async def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    token = credentials.credentials
    payload = decode_token(token)
    if not payload or payload.get("type") != "access":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token")

    user_id = payload.get("sub")
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found or inactive")

    # Block suspended/deactivated users
    if user.account_status in ("pending", "rejected", "suspended", "deactivated"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Your account has been {user.account_status}. Contact the administrator.",
        )

    if user.role == "fpo_user" and user.organization_id:
        from app.services.fpo_identity import canonical_fpo_id, FPOUserScope
        organization_id = await canonical_fpo_id(db, user.organization_id)
        if organization_id != user.organization_id:
            return FPOUserScope(user, organization_id)
    return user


async def get_optional_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme_optional),
    db: AsyncSession = Depends(get_db),
) -> User | None:
    """Returns user if valid token present, None otherwise. Never raises 401."""
    if not credentials:
        return None
    # A supplied but invalid or blocked session must not fall back to the
    # anonymous public view, which would bypass organization scoping.
    return await get_current_user(credentials, db)


async def require_admin(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin privileges required")
    return current_user


async def require_super_admin(current_user: User = Depends(get_current_user)) -> User:
    # Legacy dependency name retained for routers; both managed Admin aliases
    # receive the same permissions in the two-role model.
    return await require_admin(current_user)


async def require_org_user(current_user: User = Depends(get_current_user)) -> User:
    """Require an approved FPO/APU organization user."""
    if current_user.role not in ("fpo_user", "apu_user"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Organization user access required")
    if not current_user.organization_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No organization linked to your account")
    return current_user


async def require_verified_org_user(current_user: User = Depends(get_current_user)) -> User:
    """Require a verified FPO/APU organization user. Use for operations that need verified status."""
    if current_user.role not in ("fpo_user", "apu_user"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Organization user access required")
    if current_user.verification_status != "verified":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your organization verification is still pending or was rejected.",
        )
    return current_user
