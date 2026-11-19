"""Pydantic schemas for FPO endpoints."""
from __future__ import annotations
from pydantic import BaseModel, Field, field_validator, model_validator
from typing import Optional
from datetime import datetime
from app.schemas.crop_detail import CropDetailInput, CropDetailOut


class FPOBase(BaseModel):
    crop_details: Optional[list[CropDetailInput]] = None
    external_fpo_id: Optional[str] = None
    master_data: Optional[dict] = None
    import_source_data: Optional[dict] = None
    fpo_name: str
    district: str
    block: Optional[str] = None
    village: Optional[str] = None
    state_name: str = "Chhattisgarh"
    programme_name: Optional[str] = None
    legal_form: Optional[str] = None
    registration_number: Optional[str] = None
    registration_date: Optional[str] = None
    date_of_incorporation: Optional[str] = None
    cin: Optional[str] = None
    company_status: Optional[str] = None
    roc: Optional[str] = None
    fpo_address: Optional[str] = None
    fpo_registered_address: Optional[str] = None
    fpo_office_address: Optional[str] = None
    pincode: Optional[str] = None
    email_id: Optional[str] = None
    email_address: Optional[str] = None
    contact_details: Optional[str] = None
    contact_number: Optional[str] = None
    ceo_name: Optional[str] = None
    ceo_contact: Optional[str] = None
    ceo_phone: Optional[str] = None
    alternative_contact: Optional[str] = None
    officer: Optional[str] = None
    phone: Optional[str] = None
    promoting_agency: Optional[str] = None
    other_promoting_agency: Optional[str] = None
    fund_name: Optional[str] = None
    resource_institution: Optional[str] = None
    cbbo_name: Optional[str] = None
    cbbo_contact: Optional[str] = None
    supporting_agencies: Optional[str] = None
    members: Optional[int] = Field(default=None, ge=0, le=2_147_483_647)
    women_members: Optional[int] = Field(default=None, ge=0, le=2_147_483_647)
    crop_name: Optional[str] = None
    major_crops: Optional[str] = None
    available_quantity_for_sale: Optional[str] = None
    brand_name: Optional[str] = None
    working_product_name: Optional[str] = None
    produce_quantity: Optional[str] = None
    produce_quantity_unit: Optional[str] = None
    available_quantity_for_sale_unit: Optional[str] = None
    procurement_quantity_unit: Optional[str] = None
    processing_capacity_unit: Optional[str] = None
    raw_material_requirements_unit: Optional[str] = None
    processing_capacity: Optional[str] = None
    procurement_quantity: Optional[str] = None
    raw_material_requirements: Optional[str] = None
    activity_or_product_focus: Optional[str] = None
    commodities: Optional[str] = None
    total_land_coverage: Optional[str] = None
    licenses: Optional[str] = None
    turnover_fy1: Optional[str] = None
    turnover_fy2: Optional[str] = None
    turnover_fy3: Optional[str] = None
    turnover: Optional[str] = None
    net_profit_loss_fy3: Optional[str] = None
    turnover_growth_percent: Optional[str] = None
    last_year_turnover_lakhs: Optional[str] = None
    authorized_capital: Optional[str] = None
    paid_up_capital: Optional[str] = None
    has_processing_facility: str = "No"
    willing_for_contract_farming: str = "No"
    involved_in_inputs: Optional[str] = None
    other_business_activities: Optional[str] = None
    main_markets: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    location_verified: bool = False
    location_source: Optional[str] = None
    verified: bool = False
    health_score: Optional[float] = None
    lifecycle: Optional[str] = None
    availability: Optional[str] = None
    is_sample: bool = False
    record_source: str = "manual"
    remarks: Optional[str] = None
    s_no: Optional[int] = None
    fpo_age: Optional[str] = None
    district_name: Optional[str] = None

    @field_validator("latitude")
    @classmethod
    def valid_latitude(cls, value: float | None) -> float | None:
        if value is None:
            return None
        if not -90 <= value <= 90:
            raise ValueError("Latitude must be between -90 and 90")
        return value

    @model_validator(mode="after")
    def validate_members(self):
        if type(self).__name__ == "FPOOut":
            return self
        if self.latitude is not None and not 5 <= self.latitude <= 38:
            raise ValueError("Latitude must be within India (5 to 38)")
        if self.longitude is not None and not 68 <= self.longitude <= 98:
            raise ValueError("Longitude must be within India (68 to 98)")
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("Enter both latitude and longitude, or leave both blank")
        if self.location_verified and (self.latitude is None or self.longitude is None):
            raise ValueError("Verified location requires both latitude and longitude")
        if self.members is not None and self.women_members is not None and self.women_members > self.members:
            raise ValueError("Women members cannot exceed total membership")
        if self.email_id and "email_id" in self.model_fields_set:
            import re
            if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", self.email_id):
                raise ValueError("Enter a valid email address")
        return self

    @field_validator("longitude")
    @classmethod
    def valid_longitude(cls, value: float | None) -> float | None:
        if value is None:
            return None
        if not -180 <= value <= 180:
            raise ValueError("Longitude must be between -180 and 180")
        return value


class FPOCreate(FPOBase):
    pass


class FPOUpdate(FPOBase):
    fpo_name: Optional[str] = None
    district: Optional[str] = None
    block: Optional[str] = None


class FPOOut(FPOBase):
    merged_fpo_ids: list[str] = []
    crop_details: list[CropDetailOut] = []
    produce_quantity_kg: Optional[float] = None
    available_quantity_for_sale_kg: Optional[float] = None
    procurement_quantity_kg: Optional[float] = None
    processing_capacity_kg: Optional[float] = None
    raw_material_requirements_kg: Optional[float] = None
    weight_audit: Optional[dict] = None

    id: str
    is_active: bool
    created_at: datetime
    updated_at: datetime
    created_by: str

    model_config = {"from_attributes": True}


class FPOListResponse(BaseModel):
    items: list[FPOOut]
    total: int
    page: int
    page_size: int
    pages: int

