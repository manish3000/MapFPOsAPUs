"""SQLAlchemy ORM model for APU records."""
import uuid
from datetime import datetime, timezone
from sqlalchemy import JSON, Numeric, String, Boolean, DateTime, Float, Integer, Text, Computed, Index
from sqlalchemy.orm import Mapped, mapped_column
from geoalchemy2 import Geometry
from app.core.database import Base


def _utcnow():
    return datetime.now(timezone.utc)


class APU(Base):
    __tablename__ = "apus"
    __table_args__ = (Index("ix_apus_location_gist", "location", postgresql_using="gist"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))

    # Core
    apu_name: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    district: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    state: Mapped[str] = mapped_column(String(100), default="Chhattisgarh")
    legal_form: Mapped[str] = mapped_column(String(100), nullable=True)
    registration_number: Mapped[str] = mapped_column(String(100), nullable=True)
    address: Mapped[str] = mapped_column(Text, nullable=True)
    pincode: Mapped[str] = mapped_column(String(20), nullable=True)
    contact_details: Mapped[str] = mapped_column(String(255), nullable=True)
    contact_number: Mapped[str] = mapped_column(String(50), nullable=True)
    email_address: Mapped[str] = mapped_column(String(255), nullable=True)

    # Industry
    industry_type: Mapped[str] = mapped_column(String(100), nullable=True)
    activity_or_product_focus: Mapped[str] = mapped_column(Text, nullable=True)
    major_crops: Mapped[str] = mapped_column(Text, nullable=True)  # semicolon-separated
    commodities: Mapped[str] = mapped_column(Text, nullable=True)

    # Capacity
    raw_material_requirements: Mapped[str] = mapped_column(Text, nullable=True)
    processing_capacity: Mapped[str] = mapped_column(String(255), nullable=True)
    procurement_quantity: Mapped[str] = mapped_column(String(255), nullable=True)
    total_land_coverage: Mapped[str] = mapped_column(String(100), nullable=True)


    # Derived KG values; original source strings above remain the audit source.
    produce_quantity_kg: Mapped[float | None] = mapped_column(Numeric(24, 6), nullable=True)
    available_quantity_for_sale_kg: Mapped[float | None] = mapped_column(Numeric(24, 6), nullable=True)
    procurement_quantity_kg: Mapped[float | None] = mapped_column(Numeric(24, 6), nullable=True)
    processing_capacity_kg: Mapped[float | None] = mapped_column(Numeric(24, 6), nullable=True)
    raw_material_requirements_kg: Mapped[float | None] = mapped_column(Numeric(24, 6), nullable=True)
    produce_quantity_unit: Mapped[str | None] = mapped_column(String(50), nullable=True)
    available_quantity_for_sale_unit: Mapped[str | None] = mapped_column(String(50), nullable=True)
    procurement_quantity_unit: Mapped[str | None] = mapped_column(String(50), nullable=True)
    processing_capacity_unit: Mapped[str | None] = mapped_column(String(50), nullable=True)
    raw_material_requirements_unit: Mapped[str | None] = mapped_column(String(50), nullable=True)
    weight_audit: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    produce_quantity: Mapped[str | None] = mapped_column(String(255), nullable=True)
    available_quantity_for_sale: Mapped[str | None] = mapped_column(String(255), nullable=True)

    # Financial
    turnover: Mapped[str] = mapped_column(String(100), nullable=True)
    last_year_turnover_lakhs: Mapped[str] = mapped_column(String(100), nullable=True)
    authorized_capital: Mapped[str] = mapped_column(String(100), nullable=True)
    paid_up_capital: Mapped[str] = mapped_column(String(100), nullable=True)

    # MCA Fields
    cin: Mapped[str] = mapped_column(String(50), nullable=True)
    company_status: Mapped[str] = mapped_column(String(50), nullable=True)
    roc: Mapped[str] = mapped_column(String(100), nullable=True)
    registered_address: Mapped[str] = mapped_column(Text, nullable=True)
    ceo_name: Mapped[str] = mapped_column(String(255), nullable=True)
    ceo_phone: Mapped[str] = mapped_column(String(50), nullable=True)
    other_business_activities: Mapped[str] = mapped_column(Text, nullable=True)
    supporting_agencies: Mapped[str] = mapped_column(Text, nullable=True)
    members: Mapped[int | None] = mapped_column(Integer, nullable=True)
    women_members: Mapped[int | None] = mapped_column(Integer, nullable=True)

    # Geography
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    location_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    location_source: Mapped[str | None] = mapped_column(String(40), nullable=True)
    location = mapped_column(Geometry(geometry_type="POINT", srid=4326), Computed("ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)", persisted=True), nullable=True)

    # Metadata
    verified: Mapped[bool] = mapped_column(Boolean, default=False)
    health_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    lifecycle: Mapped[str] = mapped_column(String(50), nullable=True)
    availability: Mapped[str] = mapped_column(String(50), nullable=True)
    officer: Mapped[str] = mapped_column(String(255), nullable=True)
    phone: Mapped[str] = mapped_column(String(50), nullable=True)
    is_sample: Mapped[bool] = mapped_column(Boolean, default=False)
    record_source: Mapped[str] = mapped_column(String(20), default="manual")
    remarks: Mapped[str] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    fpo_age: Mapped[str] = mapped_column(String(50), nullable=True)
    involved_in_inputs: Mapped[str] = mapped_column(String(10), nullable=True)
    # Retain the complete original workbook row for fields that do not have
    # dedicated columns in the operational schema.
    source_data: Mapped[dict | None] = mapped_column(JSON, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow)
    created_by: Mapped[str] = mapped_column(String(100), default="system")



from sqlalchemy import event
from app.utils.weights import weight_columns_for_model


def normalize_apu_categories(mapper, connection, target):
    from app.utils.categories import FIELDS, normalize_record_categories
    data = {field: getattr(target, field) for field in FIELDS["apu"]}
    data["source_data"] = target.source_data
    normalize_record_categories("apu", data)
    for field in (*FIELDS["apu"].keys(), "source_data"):
        setattr(target, field, data.get(field))


event.listen(APU, "before_insert", weight_columns_for_model)
event.listen(APU, "before_update", weight_columns_for_model)
event.listen(APU, "before_insert", normalize_apu_categories)
event.listen(APU, "before_update", normalize_apu_categories)
