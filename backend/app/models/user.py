"""SQLAlchemy ORM model for Users — supports Admin and FPO/APU roles."""
import uuid
from datetime import datetime, timezone
from sqlalchemy import String, Boolean, DateTime, Integer, Text
from sqlalchemy.orm import Mapped, mapped_column
from app.core.database import Base


def _utcnow():
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "admin_users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    username: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)

    # Role: "admin" | "super_admin" | "fpo_user" | "apu_user"
    role: Mapped[str] = mapped_column(String(32), nullable=False, default="fpo_user")

    # Account status: "pending" | "approved" | "suspended" | "deactivated"
    account_status: Mapped[str] = mapped_column(String(20), nullable=False, default="approved")

    # Organization binding (for fpo_user / apu_user)
    organization_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    organization_type: Mapped[str | None] = mapped_column(String(10), nullable=True)  # "FPO" | "APU"

    # Approval tracking
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    approved_by: Mapped[str | None] = mapped_column(String(36), nullable=True)

    # Organization verification (separate from account login status)
    verification_status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    # "pending" | "verified" | "rejected" | "info_required"
    admin_remarks: Mapped[str | None] = mapped_column(Text, nullable=True)

    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    force_password_change: Mapped[bool] = mapped_column(Boolean, default=False)
    failed_attempts: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_login: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow)
