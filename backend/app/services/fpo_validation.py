"""Validate changed fields without rejecting unrelated legacy source values."""
from fastapi import HTTPException
from app.models.fpo import FPO


def validate_fpo_fields(values, current=None):
    for key, value in values.items():
        column = FPO.__table__.columns.get(key)
        if column is None:
            continue
        if value is None and not column.nullable:
            raise HTTPException(422, f"{key} cannot be empty")
        limit = getattr(column.type, "length", None)
        if value is not None and limit and len(str(value)) > limit:
            raise HTTPException(422, f"{key} must contain at most {limit} characters")
        if key in ("fpo_name", "district") and not str(value or "").strip():
            raise HTTPException(422, f"{key} is required")
    if {"members", "women_members"} & values.keys():
        members = values.get("members", getattr(current, "members", None))
        women = values.get("women_members", getattr(current, "women_members", None))
        if members is not None and women is not None and women > members:
            raise HTTPException(422, "Women members cannot exceed total membership")
