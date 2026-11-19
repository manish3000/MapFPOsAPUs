from pydantic import BaseModel, Field, model_validator
import math

CONFIRMED_STATUSES = frozenset({"Converted", "Converted from explicit unit", "Zero", "Confirmed"})


class CropDetailInput(BaseModel):
    detail_row_id: str = Field(min_length=1, max_length=100)
    crop: str | None = None
    working_product_name: str | None = None
    brand_name: str | None = None
    available_quantity_kg: float | None = Field(default=None, ge=0, lt=1e18, allow_inf_nan=False)
    produce_quantity_kg: float | None = Field(default=None, ge=0, lt=1e18, allow_inf_nan=False)
    available_quantity_original: str | None = None
    produce_quantity_original: str | None = None
    available_status: str = "Missing"
    produce_status: str = "Missing"
    relationship_review: str | None = None
    quantity_review: str | None = None
    crop_review: str | None = None
    review_status: str = "confirmed"
    source_data: dict | None = None
    is_active: bool = True

    @model_validator(mode="after")
    def validate_identity(self):
        if not (self.crop or self.working_product_name):
            # Blank source rows remain valid when they carry source evidence.
            if not self.source_data:
                raise ValueError("Enter a crop or working product name")
        return self


class CropDetailOut(CropDetailInput):
    fpo_id: str
    model_config = {"from_attributes": True}


def confirmed_quantity(detail, field: str):
    """Unknown, inferred, pending, ambiguous and inactive data never contributes."""
    get = detail.get if isinstance(detail, dict) else lambda key, default=None: getattr(detail, key, default)
    if not get("is_active", True) or get("review_status", "confirmed") != "confirmed":
        return None
    if get("relationship_review") or get("crop_review"):
        return None
    if get(f"{field}_status") not in CONFIRMED_STATUSES:
        return None
    value = get(f"{field}_quantity_kg")
    return float(value) if value is not None and math.isfinite(float(value)) and float(value) >= 0 else None
