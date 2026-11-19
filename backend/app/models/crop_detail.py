"""Normalized master data. Legacy FPO/account identifiers remain unchanged."""
from datetime import datetime, timezone
import uuid
from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, JSON, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column
from app.core.database import Base


class CropProductDetail(Base):
    __tablename__ = "fpo_crop_details"
    __table_args__ = (
        CheckConstraint("available_quantity_kg IS NULL OR available_quantity_kg >= 0", name="ck_detail_available_nonnegative"),
        CheckConstraint("produce_quantity_kg IS NULL OR produce_quantity_kg >= 0", name="ck_detail_produce_nonnegative"),
    )
    detail_row_id: Mapped[str] = mapped_column(String(100), primary_key=True)
    fpo_id: Mapped[str] = mapped_column(ForeignKey("fpos.id", ondelete="RESTRICT"), nullable=False, index=True)
    crop: Mapped[str | None] = mapped_column(Text, nullable=True, index=True)
    working_product_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    brand_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    available_quantity_kg: Mapped[float | None] = mapped_column(Numeric(24, 6), nullable=True)
    produce_quantity_kg: Mapped[float | None] = mapped_column(Numeric(24, 6), nullable=True)
    available_quantity_original: Mapped[str | None] = mapped_column(Text, nullable=True)
    produce_quantity_original: Mapped[str | None] = mapped_column(Text, nullable=True)
    available_status: Mapped[str] = mapped_column(String(150), default="Missing")
    produce_status: Mapped[str] = mapped_column(String(150), default="Missing")
    relationship_review: Mapped[str | None] = mapped_column(Text, nullable=True)
    quantity_review: Mapped[str | None] = mapped_column(Text, nullable=True)
    crop_review: Mapped[str | None] = mapped_column(Text, nullable=True)
    review_status: Mapped[str] = mapped_column(String(30), default="confirmed")
    source_data: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class MasterImport(Base):
    __tablename__ = "master_imports"
    checksum: Mapped[str] = mapped_column(String(64), primary_key=True)
    filename: Mapped[str] = mapped_column(Text)
    summary: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class FPOIdentityAlias(Base):
    """Reversible canonical links; existing rows and account IDs are retained."""
    __tablename__ = "fpo_identity_aliases"
    existing_id: Mapped[str] = mapped_column(ForeignKey("fpos.id", ondelete="RESTRICT"), primary_key=True)
    canonical_id: Mapped[str] = mapped_column(ForeignKey("fpos.id", ondelete="RESTRICT"), index=True)
    evidence: Mapped[dict] = mapped_column(JSON)


class DataQualityIssue(Base):
    __tablename__ = "data_quality_issues"
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: str(uuid.uuid4()))
    import_checksum: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    category: Mapped[str] = mapped_column(String(60), index=True)
    fpo_id: Mapped[str | None] = mapped_column(ForeignKey("fpos.id", ondelete="RESTRICT"), nullable=True, index=True)
    detail_row_id: Mapped[str | None] = mapped_column(ForeignKey("fpo_crop_details.detail_row_id", ondelete="RESTRICT"), nullable=True)
    message: Mapped[str] = mapped_column(Text)
    payload: Mapped[dict] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(String(30), default="pending", index=True)
    review_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed_by: Mapped[str | None] = mapped_column(String(100), nullable=True)


class WorkbookEvidence(Base):
    __tablename__ = "master_workbook_evidence"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    import_checksum: Mapped[str] = mapped_column(String(64), index=True)
    sheet: Mapped[str] = mapped_column(String(100))
    row_number: Mapped[int]
    payload: Mapped[dict] = mapped_column(JSON)
