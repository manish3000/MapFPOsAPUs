"""SQLAlchemy ORM models for RBAC: DataEntry, AbnormalityThreshold, RegistrationRequest."""
import uuid
from datetime import datetime, timezone
from sqlalchemy import JSON, Numeric, String, Boolean, DateTime, Float, Integer, Text, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column
from app.core.database import Base


def _utcnow():
    return datetime.now(timezone.utc)


class DataEntry(Base):
    """Tracks data submissions by FPO/APU users with abnormality detection metadata."""
    __tablename__ = "data_entries"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    detail_row_id: Mapped[str | None] = mapped_column(ForeignKey("fpo_crop_details.detail_row_id", ondelete="RESTRICT"), nullable=True, index=True)
    organization_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    organization_type: Mapped[str] = mapped_column(String(10), nullable=False)  # "FPO" | "APU"
    user_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    username: Mapped[str] = mapped_column(String(64), nullable=False)

    # What was changed
    field_name: Mapped[str] = mapped_column(String(100), nullable=False)
    field_value: Mapped[str] = mapped_column(Text, nullable=True)
    value_kg: Mapped[float | None] = mapped_column(Numeric(24, 6), nullable=True)
    weight_audit: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    previous_value: Mapped[str | None] = mapped_column(Text, nullable=True)
    historical_average: Mapped[str | None] = mapped_column(String(100), nullable=True)

    # Abnormality assessment
    deviation_percent: Mapped[float | None] = mapped_column(Float, nullable=True)
    severity: Mapped[str | None] = mapped_column(String(20), nullable=True)  # "low" | "medium" | "high" | "critical"
    is_abnormal: Mapped[bool] = mapped_column(Boolean, default=False)

    # User justification (required for high/critical)
    justification: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Admin review
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="auto_approved")
    # "auto_approved" | "pending_review" | "approved" | "rejected" | "flagged"
    reviewed_by: Mapped[str | None] = mapped_column(String(36), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    review_notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Timestamps
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, index=True)


class AbnormalityThreshold(Base):
    """Configurable thresholds for detecting data abnormalities."""
    __tablename__ = "abnormality_thresholds"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    field_name: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    display_name: Mapped[str] = mapped_column(String(255), nullable=False)
    low_warn_pct: Mapped[float] = mapped_column(Float, default=30.0)      # 30% deviation = low
    medium_warn_pct: Mapped[float] = mapped_column(Float, default=50.0)   # 50% = medium
    high_warn_pct: Mapped[float] = mapped_column(Float, default=100.0)    # 100% = high
    critical_pct: Mapped[float] = mapped_column(Float, default=200.0)     # 200% = critical
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow)


class RegistrationRequest(Base):
    """FPO/APU user self-registration requests awaiting admin approval."""
    __tablename__ = "registration_requests"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    organization_name: Mapped[str] = mapped_column(String(255), nullable=False)
    organization_type: Mapped[str] = mapped_column(String(10), nullable=False)  # "FPO" | "APU"
    district: Mapped[str] = mapped_column(String(100), nullable=False)
    block: Mapped[str | None] = mapped_column(String(100), nullable=True)
    contact_details: Mapped[str | None] = mapped_column(String(255), nullable=True)
    registration_number: Mapped[str | None] = mapped_column(String(100), nullable=True)
    legal_form: Mapped[str | None] = mapped_column(String(100), nullable=True)
    additional_info: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Status: "pending" | "approved" | "rejected"
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending", index=True)
    admin_notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reviewed_by: Mapped[str | None] = mapped_column(String(36), nullable=True)

