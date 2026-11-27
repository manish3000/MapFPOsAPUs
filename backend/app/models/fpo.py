"""SQLAlchemy ORM model for FPO records."""
import uuid
from datetime import datetime, timezone
from sqlalchemy import JSON, Numeric, String, Boolean, DateTime, Float, Integer, Text, Computed, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship
from geoalchemy2 import Geometry
from app.core.database import Base


def _utcnow():
    return datetime.now(timezone.utc)


class FPO(Base):
    __tablename__ = "fpos"
    __table_args__ = (Index("ix_fpos_location_gist", "location", postgresql_using="gist"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))

    import_source_data: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    external_fpo_id: Mapped[str | None] = mapped_column(String(100), nullable=True, unique=True)
    master_data: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    crop_details: Mapped[list["CropProductDetail"]] = relationship("CropProductDetail", lazy="selectin")

    # Core Identification
    fpo_name: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    district: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    block: Mapped[str | None] = mapped_column(String(100), nullable=True)
    village: Mapped[str] = mapped_column(String(100), nullable=True)
    state_name: Mapped[str] = mapped_column(String(100), default="Chhattisgarh")
    programme_name: Mapped[str] = mapped_column(String(255), nullable=True)

    # Registration
    legal_form: Mapped[str] = mapped_column(String(100), nullable=True)
    registration_number: Mapped[str] = mapped_column(String(100), nullable=True)
    registration_date: Mapped[str] = mapped_column(String(50), nullable=True)
    date_of_incorporation: Mapped[str] = mapped_column(String(50), nullable=True)
    cin: Mapped[str] = mapped_column(String(50), nullable=True)
    company_status: Mapped[str] = mapped_column(String(50), nullable=True)
    roc: Mapped[str] = mapped_column(String(100), nullable=True)

    # Contact & Address
    fpo_address: Mapped[str] = mapped_column(Text, nullable=True)
    fpo_registered_address: Mapped[str] = mapped_column(Text, nullable=True)
    fpo_office_address: Mapped[str] = mapped_column(Text, nullable=True)
    pincode: Mapped[str] = mapped_column(String(20), nullable=True, index=True)
    email_id: Mapped[str] = mapped_column(String(255), nullable=True)
    email_address: Mapped[str] = mapped_column(String(255), nullable=True)
    contact_details: Mapped[str] = mapped_column(String(255), nullable=True)
    contact_number: Mapped[str] = mapped_column(String(50), nullable=True)

    # CEO / Officials
    ceo_name: Mapped[str] = mapped_column(String(255), nullable=True)
    ceo_contact: Mapped[str] = mapped_column(String(50), nullable=True)
    ceo_phone: Mapped[str] = mapped_column(String(50), nullable=True)
    alternative_contact: Mapped[str] = mapped_column(String(50), nullable=True)
    officer: Mapped[str] = mapped_column(String(255), nullable=True)
    phone: Mapped[str] = mapped_column(String(50), nullable=True)

    # Promoting Agencies
    promoting_agency: Mapped[str] = mapped_column(String(255), nullable=True)
    other_promoting_agency: Mapped[str] = mapped_column(String(255), nullable=True)
    fund_name: Mapped[str] = mapped_column(String(255), nullable=True)
    resource_institution: Mapped[str] = mapped_column(String(255), nullable=True)
    cbbo_name: Mapped[str] = mapped_column(String(255), nullable=True)
    cbbo_contact: Mapped[str] = mapped_column(String(50), nullable=True)
    supporting_agencies: Mapped[str] = mapped_column(Text, nullable=True)

    # Membership
    members: Mapped[int | None] = mapped_column(Integer, nullable=True)
    women_members: Mapped[int | None] = mapped_column(Integer, nullable=True)

    # Produce & Products
    crop_name: Mapped[str] = mapped_column(Text, nullable=True)
    major_crops: Mapped[str] = mapped_column(Text, nullable=True)  # semicolon-separated
    available_quantity_for_sale: Mapped[str] = mapped_column(String(255), nullable=True)
    brand_name: Mapped[str] = mapped_column(String(255), nullable=True)
    working_product_name: Mapped[str] = mapped_column(Text, nullable=True)
    produce_quantity: Mapped[str] = mapped_column(String(255), nullable=True)
    processing_capacity: Mapped[str] = mapped_column(String(255), nullable=True)
    procurement_quantity: Mapped[str] = mapped_column(String(255), nullable=True)
    raw_material_requirements: Mapped[str] = mapped_column(Text, nullable=True)
    activity_or_product_focus: Mapped[str] = mapped_column(Text, nullable=True)
    commodities: Mapped[str] = mapped_column(Text, nullable=True)  # semicolon-separated
    total_land_coverage: Mapped[str] = mapped_column(String(100), nullable=True)
    licenses: Mapped[str] = mapped_column(Text, nullable=True)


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

    # Financials
    turnover_fy1: Mapped[str] = mapped_column(String(100), nullable=True)
    turnover_fy2: Mapped[str] = mapped_column(String(100), nullable=True)
    turnover_fy3: Mapped[str] = mapped_column(String(100), nullable=True)
    turnover: Mapped[str] = mapped_column(String(100), nullable=True)
    net_profit_loss_fy3: Mapped[str] = mapped_column(String(100), nullable=True)
    turnover_growth_percent: Mapped[str] = mapped_column(String(50), nullable=True)
    last_year_turnover_lakhs: Mapped[str] = mapped_column(String(100), nullable=True)
    authorized_capital: Mapped[str] = mapped_column(String(100), nullable=True)
    paid_up_capital: Mapped[str] = mapped_column(String(100), nullable=True)

    # Operations
    has_processing_facility: Mapped[str] = mapped_column(String(10), default="No")
    willing_for_contract_farming: Mapped[str] = mapped_column(String(10), default="No")
    involved_in_inputs: Mapped[str] = mapped_column(String(10), nullable=True)
    other_business_activities: Mapped[str] = mapped_column(Text, nullable=True)
    main_markets: Mapped[str] = mapped_column(Text, nullable=True)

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
    is_sample: Mapped[bool] = mapped_column(Boolean, default=False)
    record_source: Mapped[str] = mapped_column(String(20), default="manual")
    remarks: Mapped[str] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    s_no: Mapped[int | None] = mapped_column(Integer, nullable=True)
    fpo_age: Mapped[str] = mapped_column(String(50), nullable=True)
    district_name: Mapped[str] = mapped_column(String(100), nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow)
    created_by: Mapped[str] = mapped_column(String(100), default="system")



from sqlalchemy import event
from app.utils.weights import weight_columns_for_model


def normalize_fpo_categories(mapper, connection, target):
    from app.utils.categories import FIELDS, normalize_record_categories
    data = {field: getattr(target, field) for field in FIELDS["fpo"]}
    data["import_source_data"] = target.import_source_data
    normalize_record_categories("fpo", data)
    for field in (*FIELDS["fpo"].keys(), "import_source_data"):
        setattr(target, field, data.get(field))


event.listen(FPO, "before_insert", weight_columns_for_model)
event.listen(FPO, "before_update", weight_columns_for_model)
event.listen(FPO, "before_insert", normalize_fpo_categories)
event.listen(FPO, "before_update", normalize_fpo_categories)
