"""Pydantic schemas for APU endpoints."""
from __future__ import annotations
from pydantic import BaseModel, field_validator, model_validator
from typing import Optional
from datetime import datetime


class APUBase(BaseModel):
    apu_name: str
    district: str
    state: str = "Chhattisgarh"
    legal_form: Optional[str] = None
    registration_number: Optional[str] = None
    address: Optional[str] = None
    pincode: Optional[str] = None
    contact_details: Optional[str] = None
    contact_number: Optional[str] = None
    email_address: Optional[str] = None
    industry_type: Optional[str] = None
    activity_or_product_focus: Optional[str] = None
    major_crops: Optional[str] = None
    commodities: Optional[str] = None
    raw_material_requirements: Optional[str] = None
    produce_quantity_unit: Optional[str] = None
    available_quantity_for_sale_unit: Optional[str] = None
    procurement_quantity_unit: Optional[str] = None
    processing_capacity_unit: Optional[str] = None
    raw_material_requirements_unit: Optional[str] = None
    produce_quantity: Optional[str] = None
    available_quantity_for_sale: Optional[str] = None
    processing_capacity: Optional[str] = None
    procurement_quantity: Optional[str] = None
    total_land_coverage: Optional[str] = None
    turnover: Optional[str] = None
    last_year_turnover_lakhs: Optional[str] = None
    authorized_capital: Optional[str] = None
    paid_up_capital: Optional[str] = None
    cin: Optional[str] = None
    company_status: Optional[str] = None
    roc: Optional[str] = None
    registered_address: Optional[str] = None
    ceo_name: Optional[str] = None
    ceo_phone: Optional[str] = None
    other_business_activities: Optional[str] = None
    supporting_agencies: Optional[str] = None
    members: Optional[int] = None
    women_members: Optional[int] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    location_verified: bool = False
    location_source: Optional[str] = None
    verified: bool = False
    health_score: Optional[float] = None
    lifecycle: Optional[str] = None
    availability: Optional[str] = None
    officer: Optional[str] = None
    phone: Optional[str] = None
    is_sample: bool = False
    record_source: str = "manual"
    remarks: Optional[str] = None
    fpo_age: Optional[str] = None
    involved_in_inputs: Optional[str] = None
    source_data: Optional[dict] = None

    @field_validator("latitude")
    @classmethod
    def valid_latitude(cls, value: float | None) -> float | None:
        if value is None:
            return None
        if not -90 <= value <= 90:
            raise ValueError("Latitude must be between -90 and 90")
        return value

    @field_validator("longitude")
    @classmethod
    def valid_longitude(cls, value: float | None) -> float | None:
        if value is None:
            return None
        if not -180 <= value <= 180:
            raise ValueError("Longitude must be between -180 and 180")
        return value

    @model_validator(mode="after")
    def validate_location(self):
        if type(self).__name__ == "APUOut":
            return self
        if self.latitude is not None and not 5 <= self.latitude <= 38:
            raise ValueError("Latitude must be within India (5 to 38)")
        if self.longitude is not None and not 68 <= self.longitude <= 98:
            raise ValueError("Longitude must be within India (68 to 98)")
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("Enter both latitude and longitude, or leave both blank")
        if self.location_verified and (self.latitude is None or self.longitude is None):
            raise ValueError("Verified location requires both latitude and longitude")
        return self


class APUCreate(APUBase):
    pass


class APUUpdate(APUBase):
    apu_name: Optional[str] = None
    district: Optional[str] = None


class APUOut(APUBase):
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


class APUListResponse(BaseModel):
    items: list[APUOut]
    total: int
    page: int
    page_size: int
    pages: int

