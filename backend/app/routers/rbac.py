"""Organization scoped data entry, registration approvals, and abnormality review."""
from datetime import datetime, timezone
import csv
import io
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from pydantic import BaseModel, model_validator, Field
from sqlalchemy import select, desc, or_
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user, require_admin, require_org_user
from app.models.user import User
from app.models.rbac import DataEntry, RegistrationRequest, AbnormalityThreshold
from app.models.fpo import FPO
from app.models.apu import APU
from app.models.audit import AuditLog

router = APIRouter()
DEFAULTS = {"low": 20.0, "medium": 50.0, "high": 100.0, "critical": 200.0}
MONITORED_FIELDS = {"produce_quantity", "procurement_quantity", "processing_capacity", "turnover_fy1", "turnover_fy2", "turnover_fy3", "members", "women_members", "available_quantity_for_sale", "total_land_coverage"}


class EntryInput(BaseModel):
    detail_row_id: str | None = None
    field: str
    value: float = Field(ge=0, allow_inf_nan=False)
    unit: str | None = None
    weight_audit: dict | None = None
    value_kg: float | None = None

    @model_validator(mode="after")
    def normalize_mass(self):
        import math
        from app.utils.weights import WEIGHT_FIELDS, parse_weight
        if not math.isfinite(self.value):
            raise ValueError("A finite numeric value is required")
        self.weight_audit = None
        self.value_kg = None
        if self.field in ("members", "women_members") and (not self.value.is_integer() or self.value > 2_147_483_647):
            raise ValueError("Membership must be a whole number within the supported range")
        if self.field in WEIGHT_FIELDS:
            result = parse_weight(self.value, self.unit)
            if result["kg"] is None:
                raise ValueError(result["reason"] or "An explicit mass unit is required")
            self.weight_audit = result
            self.value = result["kg"]
            self.value_kg = self.value
            self.unit = "KG"
        return self
    justification: str | None = None


class ReviewInput(BaseModel):
    status: str
    note: str | None = None


async def _validate_detail_owner(db, data, user):
    if user.organization_type == "FPO" and data.field in ("produce_quantity", "available_quantity_for_sale"):
        from app.models.crop_detail import CropProductDetail
        detail = await db.get(CropProductDetail, data.detail_row_id) if data.detail_row_id else None
        if not detail or detail.fpo_id != user.organization_id or not detail.is_active:
            raise HTTPException(422, "Select an active crop/product belonging to your FPO")
    elif data.detail_row_id:
        raise HTTPException(422, "Crop detail is only valid for FPO production or availability")


async def _apply_entry(db, row):
    from app.utils.weights import WEIGHT_FIELDS
    if row.detail_row_id:
        from app.models.crop_detail import CropProductDetail
        detail = await db.get(CropProductDetail, row.detail_row_id)
        if not detail or detail.fpo_id != row.organization_id:
            raise HTTPException(409, "Crop/product relationship no longer matches")
        field = "produce" if row.field_name == "produce_quantity" else "available"
        setattr(detail, field + "_quantity_kg", row.value_kg)
        setattr(detail, field + "_quantity_original", f"{row.field_value} KG")
        setattr(detail, field + "_status", "Confirmed")
    else:
        model = FPO if row.organization_type == "FPO" else APU
        item = await db.get(model, row.organization_id)
        if item and hasattr(item, row.field_name):
            if row.organization_type == "FPO" and row.field_name in ("produce_quantity", "available_quantity_for_sale"):
                raise HTTPException(422, "A crop/product link is required before approving this FPO quantity")
            value = int(float(row.field_value)) if row.field_name in ("members", "women_members") else row.field_value
            if row.field_name in WEIGHT_FIELDS:
                value = f"{row.value_kg} KG"
                setattr(item, row.field_name + "_unit", "KG")
            setattr(item, row.field_name, value)

class RegistrationDecision(BaseModel):
    note: str | None = None
    organization_id: str | None = None

class OrganizationProfileInput(BaseModel):
    model_config = {"extra": "allow"}


def _entry_out(row: DataEntry) -> dict:
    return {"id": row.id, "detail_row_id": row.detail_row_id, "organization_id": row.organization_id, "organization_type": row.organization_type,
            "field": row.field_name, "value": row.field_value, "value_kg": float(row.value_kg) if row.value_kg is not None else None, "unit": "KG" if row.value_kg is not None else None, "weight_audit": row.weight_audit, "previous_value": row.previous_value,
            "average": row.historical_average, "deviation_pct": row.deviation_percent, "severity": row.severity,
            "justification": row.justification, "status": row.status, "review_status": row.status,
            "username": row.username, "created_at": row.created_at.isoformat() if row.created_at else None}


async def _assess(db: AsyncSession, org_id: str, field: str, value: float, exclude_id: str | None = None, detail_row_id: str | None = None) -> dict:
    if field not in MONITORED_FIELDS:
        raise HTTPException(status_code=422, detail="Unsupported data field")
    query = select(DataEntry).where(DataEntry.organization_id == org_id, DataEntry.field_name == field,
        DataEntry.status.in_(("approved", "auto_approved")))
    if exclude_id: query = query.where(DataEntry.id != exclude_id)
    if detail_row_id: query = query.where(DataEntry.detail_row_id == detail_row_id)
    history = (await db.execute(query.order_by(desc(DataEntry.created_at)).limit(4))).scalars().all()
    from app.utils.weights import WEIGHT_FIELDS
    if field in WEIGHT_FIELDS:
        history = [x for x in history if x.value_kg is not None]
    previous = float(history[0].field_value) if history else None
    values = [float(x.field_value) for x in history if x.field_value is not None]
    average = sum(values) / len(values) if values else None
    if not values:
        from app.models.crop_detail import CropProductDetail
        from app.utils.weights import parse_weight
        if detail_row_id:
            detail = await db.get(CropProductDetail, detail_row_id)
            amount = getattr(detail, "produce_quantity_kg" if field == "produce_quantity" else "available_quantity_kg", None)
            previous = float(amount) if amount is not None else None
        else:
            organization = await db.get(FPO, org_id) or await db.get(APU, org_id)
            raw = getattr(organization, field, None)
            if field in WEIGHT_FIELDS:
                previous = parse_weight(raw, getattr(organization, field + "_unit", None))["kg"]
            elif raw is not None:
                try: previous = float(raw)
                except (TypeError, ValueError): pass
        average = previous
    duplicate = any(float(x.field_value) == value for x in history if x.field_value is not None)
    configs = (await db.execute(select(AbnormalityThreshold).where(or_(AbnormalityThreshold.field_name == field,
        AbnormalityThreshold.field_name == "*"), AbnormalityThreshold.is_active == True).order_by(AbnormalityThreshold.field_name))).scalars().first()
    bands = DEFAULTS if not configs else {"low": configs.low_warn_pct, "medium": configs.medium_warn_pct,
        "high": configs.high_warn_pct, "critical": configs.critical_pct}
    deviation = abs(value - average) / max(abs(average), 1) * 100 if average is not None else None
    severity = None
    if deviation is not None:
        if deviation >= bands["critical"]: severity = "critical"
        elif deviation >= bands["high"]: severity = "high"
        elif deviation >= bands["medium"]: severity = "medium"
        elif deviation >= bands["low"]: severity = "low"
    warnings = []
    if severity:
        warnings.append({"field": field, "severity": severity,
            "message": f"This value is {deviation:.1f}% {('higher' if value >= average else 'lower')} than the historical average ({average:.2f}).",
            "previous_value": previous, "average": average, "deviation_pct": round(deviation, 1),
            "requires_justification": severity in ("high", "critical")})
    if duplicate:
        warnings.append({"field": field, "severity": "medium", "message": "This value duplicates a recent entry for this field.",
            "previous_value": previous, "average": average, "deviation_pct": 0, "requires_justification": False})
    if field == "women_members":
        total = (await db.execute(select(DataEntry).where(DataEntry.organization_id == org_id,
            DataEntry.field_name == "members").order_by(desc(DataEntry.created_at)).limit(1))).scalar_one_or_none()
        if total and value > float(total.field_value):
            severity = "critical"
            warnings.append({"field": field, "severity": "critical", "message": f"Women members ({value:g}) cannot exceed total members ({float(total.field_value):g}).",
                "previous_value": previous, "average": average, "deviation_pct": None, "requires_justification": True})
    return {"previous": previous, "average": average, "deviation": deviation, "severity": severity,
            "duplicate": duplicate, "warnings": warnings}


@router.post("/validate/entry")
async def validate_entry(data: EntryInput, user: User = Depends(require_org_user), db: AsyncSession = Depends(get_db)):
    await _validate_detail_owner(db, data, user)
    assessed = await _assess(db, user.organization_id, data.field, data.value, detail_row_id=data.detail_row_id)
    return {"warnings": assessed["warnings"]}


@router.post("/my/data-entries", status_code=201)
async def submit_entry(data: EntryInput, user: User = Depends(require_org_user), db: AsyncSession = Depends(get_db)):
    if not data.field.strip() or len(data.field) > 100 or data.value < 0:
        raise HTTPException(status_code=422, detail="Field and non-negative quantity are required")
    await _validate_detail_owner(db, data, user)
    assessment = await _assess(db, user.organization_id, data.field, data.value, detail_row_id=data.detail_row_id)
    requires = assessment["severity"] in ("high", "critical")
    if requires and not (data.justification or "").strip():
        raise HTTPException(status_code=422, detail="A justification is required for high or critical deviations")
    row = DataEntry(organization_id=user.organization_id, organization_type=user.organization_type or "FPO",
        detail_row_id=data.detail_row_id, user_id=user.id, username=user.username, field_name=data.field, field_value=str(data.value), value_kg=data.value_kg, weight_audit=data.weight_audit,
        previous_value=str(assessment["previous"]) if assessment["previous"] is not None else None,
        historical_average=str(assessment["average"]) if assessment["average"] is not None else None,
        deviation_percent=assessment["deviation"], severity=assessment["severity"],
        is_abnormal=bool(assessment["warnings"]), justification=data.justification,
        status="pending_review" if assessment["warnings"] else "auto_approved")
    db.add(row)
    if row.detail_row_id:
        row.status = "pending_review"
    elif row.status == "auto_approved":
        await _apply_entry(db, row)
    db.add(AuditLog(user=user.username, action="DATA_ENTRY", entity_type="DataEntry", entity_name=data.field,
        details=f"Submitted {data.field}={data.value}; abnormality={assessment['severity'] or 'none'}; justification={data.justification or ''}"))
    await db.commit(); await db.refresh(row)
    return _entry_out(row)


@router.post("/my/bulk-upload", status_code=201)
async def bulk_upload(file: UploadFile = File(...), user: User = Depends(require_org_user), db: AsyncSession = Depends(get_db)):
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=422, detail="Upload a CSV with field,value,justification columns")
    try:
        content = (await file.read()).decode("utf-8-sig")
        reader = csv.DictReader(io.StringIO(content))
        if not reader.fieldnames or not {"field", "value"}.issubset({name.strip().lower() for name in reader.fieldnames}):
            raise ValueError("CSV must include field and value columns")
        created = []
        for line, raw in enumerate(reader, start=2):
            row_data = {str(k).strip().lower(): v for k, v in raw.items() if k}
            field = (row_data.get("field") or "").strip()
            value = float(row_data.get("value") or "")
            justification = (row_data.get("justification") or "").strip() or None
            if not field or len(field) > 100 or value < 0:
                raise ValueError(f"Invalid field or quantity on row {line}")
            normalized = EntryInput(field=field, value=value, unit=row_data.get("unit"), detail_row_id=row_data.get("detail_row_id"))
            await _validate_detail_owner(db, normalized, user)
            value = normalized.value
            assessment = await _assess(db, user.organization_id, field, value, detail_row_id=normalized.detail_row_id)
            if assessment["severity"] in ("high", "critical") and not justification:
                raise ValueError(f"Row {line} requires a justification for a high or critical deviation")
            entry = DataEntry(organization_id=user.organization_id, organization_type=user.organization_type or "FPO",
                detail_row_id=normalized.detail_row_id, user_id=user.id, username=user.username, field_name=field, field_value=str(value), value_kg=normalized.value_kg, weight_audit=normalized.weight_audit,
                previous_value=str(assessment["previous"]) if assessment["previous"] is not None else None,
                historical_average=str(assessment["average"]) if assessment["average"] is not None else None,
                deviation_percent=assessment["deviation"], severity=assessment["severity"],
                is_abnormal=bool(assessment["warnings"]), justification=justification,
                status="pending_review" if assessment["warnings"] else "auto_approved")
            if entry.detail_row_id: entry.status = "pending_review"
            elif entry.status == "auto_approved": await _apply_entry(db, entry)
            db.add(entry); created.append(entry)
        if not created: raise ValueError("CSV has no data rows")
    except (UnicodeDecodeError, csv.Error, ValueError) as exc:
        await db.rollback()
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    db.add(AuditLog(user=user.username, action="BULK_DATA_ENTRY", entity_type="DataEntry",
        details=f"Submitted {len(created)} organization-scoped CSV entries"))
    await db.commit()
    return {"created": len(created), "items": [_entry_out(row) for row in created]}


@router.get("/my/data-entries")
async def my_entries(user: User = Depends(require_org_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(DataEntry).where(DataEntry.organization_id == user.organization_id)
        .order_by(desc(DataEntry.created_at)).limit(500))).scalars().all()
    return {"items": [_entry_out(row) for row in rows]}


@router.put("/my/data-entries/{entry_id}")
async def edit_entry(entry_id: str, data: EntryInput, user: User = Depends(require_org_user), db: AsyncSession = Depends(get_db)):
    row = (await db.execute(select(DataEntry).where(DataEntry.id == entry_id,
        DataEntry.organization_id == user.organization_id))).scalar_one_or_none()
    if not row: raise HTTPException(status_code=404, detail="Entry not found")
    if data.field != row.field_name:
        raise HTTPException(status_code=422, detail="An entry's field cannot be changed")
    if data.detail_row_id and data.detail_row_id != row.detail_row_id:
        raise HTTPException(status_code=422, detail="An entry's crop/product link cannot be changed")
    if data.value < 0: raise HTTPException(status_code=422, detail="Quantity must be non-negative")
    data.detail_row_id = data.detail_row_id or row.detail_row_id
    await _validate_detail_owner(db, data, user)
    assessment = await _assess(db, user.organization_id, data.field, data.value, exclude_id=row.id, detail_row_id=data.detail_row_id)
    justification = (data.justification or "").strip()
    if assessment["severity"] in ("high", "critical") and not justification:
        raise HTTPException(status_code=422, detail="A justification is required for high or critical deviations")
    original = row.field_value
    row.field_value = str(data.value)
    row.value_kg = data.value_kg
    row.weight_audit = data.weight_audit
    row.previous_value = str(assessment["previous"]) if assessment["previous"] is not None else None
    row.historical_average = str(assessment["average"]) if assessment["average"] is not None else None
    row.deviation_percent = assessment["deviation"]
    row.severity = assessment["severity"]
    row.is_abnormal = bool(assessment["warnings"])
    row.status = "pending_review" if assessment["warnings"] else "auto_approved"
    if row.detail_row_id:
        row.status = "pending_review"
    elif row.status == "auto_approved":
        await _apply_entry(db, row)
    db.add(AuditLog(user=user.username, action="DATA_ENTRY_CORRECTION", entity_type="DataEntry", entity_id=row.id,
        entity_name=row.field_name, details=f"Original value={original}; corrected value={data.value}; correction justification={justification}; previous justification retained={row.justification or ''}"))
    await db.commit(); await db.refresh(row)
    return _entry_out(row)


@router.get("/my/analytics")
async def my_analytics(user: User = Depends(require_org_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(DataEntry).where(DataEntry.organization_id == user.organization_id))).scalars().all()
    numeric = [float(row.value_kg) for row in rows if row.value_kg is not None]
    return {"organization_id": user.organization_id, "entry_count": len(rows),
        "pending_review": sum(row.status == "pending_review" for row in rows),
        "abnormal_count": sum(row.is_abnormal for row in rows),
        "latest_entry_at": max((row.created_at.isoformat() for row in rows if row.created_at), default=None),
        "average_quantity_kg": sum(numeric) / len(numeric) if numeric else None}


@router.get("/my/organization")
async def my_organization(user: User = Depends(require_org_user), db: AsyncSession = Depends(get_db)):
    model = FPO if user.organization_type == "FPO" else APU
    item = (await db.execute(select(model).where(model.id == user.organization_id))).scalar_one_or_none()
    if not item: raise HTTPException(status_code=404, detail="Organization not found")
    values = {column.name: getattr(item, column.name) for column in model.__table__.columns
        if column.name not in ("location",)}
    values.update({"name": item.fpo_name if user.organization_type == "FPO" else item.apu_name,
        "type": user.organization_type, "verification_status": user.verification_status,
        "admin_remarks": user.admin_remarks})
    if user.organization_type == "FPO":
        from app.schemas.crop_detail import CropDetailOut
        from app.services.fpo_identity import attach_merged_ids
        await attach_merged_ids(db, [item])
        values["merged_fpo_ids"] = item.merged_fpo_ids
        values["crop_details"] = [CropDetailOut.model_validate(detail).model_dump() for detail in item.crop_details]
    return values


@router.put("/my/organization")
async def update_my_organization(data: OrganizationProfileInput, user: User = Depends(require_org_user), db: AsyncSession = Depends(get_db)):
    model = FPO if user.organization_type == "FPO" else APU
    item = (await db.execute(select(model).where(model.id == user.organization_id, model.is_active == True))).scalar_one_or_none()
    if not item: raise HTTPException(status_code=404, detail="Organization not found")
    protected = {"id", "external_fpo_id", "master_data", "location", "verified", "health_score", "is_sample", "record_source", "is_active", "created_at", "updated_at", "created_by", "s_no"}
    allowed = {column.name for column in model.__table__.columns} - protected
    quantity_warnings = []
    if user.organization_type == "FPO":
        from app.schemas.fpo import FPOUpdate
        from app.services.crop_details import save_crop_details
        from pydantic import ValidationError
        try:
            validated = FPOUpdate.model_validate(data.model_dump(exclude_unset=True))
        except ValidationError as error:
            raise HTTPException(422, str(error)) from error
        from app.services.fpo_validation import validate_fpo_fields
        validate_fpo_fields(validated.model_dump(exclude_unset=True), item)
        await save_crop_details(db, item, [row.model_dump() for row in validated.crop_details] if validated.crop_details is not None else None, user.username)
    for key, value in data.model_dump(exclude_unset=True).items():
        from app.utils.weights import WEIGHT_FIELDS, parse_weight
        if user.organization_type == "FPO" and key in ("produce_quantity", "available_quantity_for_sale"):
            continue  # FPO supply writes must identify a crop/product row.
        if user.organization_type == "APU" and key in WEIGHT_FIELDS and value != getattr(item, key, None):
            normalized = parse_weight(value, data.model_dump().get(key + "_unit"))
            if normalized["kg"] is None and value not in (None, ""):
                raise HTTPException(422, f"{key}: enter an explicit mass unit such as KG, quintal or tonne")
            old = parse_weight(getattr(item, key, None), getattr(item, key + "_unit", None))["kg"]
            new = normalized["kg"]
            if old is not None and new is not None and abs(new - old) / max(abs(old), 1) >= .5:
                deviation = abs(new - old) / max(abs(old), 1) * 100
                db.add(DataEntry(organization_id=item.id, organization_type="APU", user_id=user.id, username=user.username,
                    field_name=key, field_value=str(new), value_kg=new, weight_audit=normalized,
                    previous_value=str(old), deviation_percent=deviation, severity="high", is_abnormal=True, status="pending_review"))
                quantity_warnings.append(f"{key}: {deviation:.1f}% change sent for review; previous confirmed quantity retained")
                continue
        if key in allowed and not key.endswith("_kg") and key != "weight_audit": setattr(item, key, value)
    # User edits never change verification; only admins can set this state.
    item.verified = user.verification_status == "verified"
    await db.commit(); await db.refresh(item)
    result = await my_organization(user, db)
    result["quantity_warnings"] = quantity_warnings
    return result


@router.get("/admin/registrations")
async def registrations(_: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(RegistrationRequest).where(RegistrationRequest.status.in_(["pending", "info_required", "rejected", "approved"]))
        .order_by(RegistrationRequest.submitted_at))).scalars().all()
    users = {u.id: u for u in (await db.execute(select(User).where(User.id.in_([r.user_id for r in rows])))).scalars().all()} if rows else {}
    profiles = {}
    for row in rows:
        account = users.get(row.user_id)
        if account and account.organization_id:
            model = FPO if row.organization_type == "FPO" else APU
            organization = (await db.execute(select(model).where(model.id == account.organization_id))).scalar_one_or_none()
            if organization:
                profiles[row.id] = {column.name: getattr(organization, column.name) for column in model.__table__.columns if column.name != "location"}
    return {"items": [{"id": r.id, "user_id": r.user_id, "username": users.get(r.user_id).username if users.get(r.user_id) else "",
        "full_name": users.get(r.user_id).full_name if users.get(r.user_id) else "", "email": users.get(r.user_id).email if users.get(r.user_id) else "",
        "organization_name": r.organization_name, "organization_type": r.organization_type, "district": r.district,
        "block": r.block, "contact_details": r.contact_details, "registration_number": r.registration_number, "legal_form": r.legal_form,
        "additional_info": r.additional_info, "verification_status": users.get(r.user_id).verification_status if users.get(r.user_id) else "pending",
        "admin_remarks": users.get(r.user_id).admin_remarks if users.get(r.user_id) else None, "organization_profile": profiles.get(r.id, {}),
        "created_at": r.submitted_at.isoformat(), "status": r.status} for r in rows]}


@router.post("/admin/registrations/{request_id}/{action}")
async def review_registration(request_id: str, action: str, data: RegistrationDecision | None = None, user: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    if action not in ("approve", "verify", "reject", "info-required"): raise HTTPException(status_code=400, detail="Action must be verify, reject, or info-required")
    request = (await db.execute(select(RegistrationRequest).where(RegistrationRequest.id == request_id))).scalar_one_or_none()
    if not request or request.status not in ("pending", "info_required", "rejected"): raise HTTPException(status_code=404, detail="Registration request not found")
    applicant = (await db.execute(select(User).where(User.id == request.user_id))).scalar_one_or_none()
    if not applicant: raise HTTPException(status_code=404, detail="Applicant not found")
    if action in ("approve", "verify"):
        selected_id = (data.organization_id if data and data.organization_id else applicant.organization_id)
        if request.organization_type == "FPO":
            from app.services.fpo_identity import canonical_fpo_id, find_registered_fpo
            if selected_id:
                selected_id = await canonical_fpo_id(db, selected_id)
            query = select(FPO).where(FPO.is_active == True)
            if selected_id: query = query.where(FPO.id == selected_id)
            else:
                matched = await find_registered_fpo(db, request.organization_name, request.registration_number)
                query = query.where(FPO.id == (matched.id if matched else ""))
            org = (await db.execute(query.limit(1))).scalar_one_or_none()
        else:
            query = select(APU).where(APU.is_active == True)
            if selected_id: query = query.where(APU.id == selected_id)
            else: query = query.where(APU.apu_name.ilike(request.organization_name.strip()))
            org = (await db.execute(query.limit(1))).scalar_one_or_none()
        if not org:
            if request.organization_type == "FPO": org = (await db.execute(select(FPO).where(FPO.id == applicant.organization_id))).scalar_one_or_none()
            else: org = (await db.execute(select(APU).where(APU.id == applicant.organization_id))).scalar_one_or_none()
        if not org:
            # Older pending registrations may not yet have an organization row
            # or organization_id. Recover them from their submitted details.
            if request.organization_type == "FPO":
                org = FPO(fpo_name=request.organization_name, district=request.district or "Not provided",
                    block=request.block or "Not provided", legal_form=request.legal_form,
                    registration_number=request.registration_number, contact_details=request.contact_details,
                    verified=False, is_active=True, created_by=user.username)
            else:
                org = APU(apu_name=request.organization_name, district=request.district or "Not provided",
                    legal_form=request.legal_form, registration_number=request.registration_number,
                    contact_details=request.contact_details, verified=False, is_active=True,
                    created_by=user.username)
            db.add(org)
            await db.flush()
        applicant.organization_id = org.id
        org.verified = True
        linked_users = (await db.execute(select(User).where(User.organization_id == org.id, User.organization_type == request.organization_type))).scalars().all()
        for linked_user in linked_users:
            linked_user.verification_status = "verified"
            linked_user.admin_remarks = data.note if data else None
        applicant.approved_at = datetime.now(timezone.utc)
        applicant.approved_by = user.id
    elif action == "reject":
        if applicant.organization_type == "FPO":
            org = (await db.execute(select(FPO).where(FPO.id == applicant.organization_id))).scalar_one_or_none()
        else:
            org = (await db.execute(select(APU).where(APU.id == applicant.organization_id))).scalar_one_or_none()
        if org:
            org.verified = False
            linked_users = (await db.execute(select(User).where(User.organization_id == org.id, User.organization_type == applicant.organization_type))).scalars().all()
            for linked_user in linked_users:
                linked_user.verification_status = "rejected"
                linked_user.admin_remarks = data.note if data else None
    else:
        if applicant.organization_type == "FPO":
            org = (await db.execute(select(FPO).where(FPO.id == applicant.organization_id))).scalar_one_or_none()
        else:
            org = (await db.execute(select(APU).where(APU.id == applicant.organization_id))).scalar_one_or_none()
        if org:
            org.verified = False
            linked_users = (await db.execute(select(User).where(User.organization_id == org.id, User.organization_type == applicant.organization_type))).scalars().all()
        else:
            linked_users = [applicant]
        for linked_user in linked_users:
            linked_user.verification_status = "info_required"
            linked_user.admin_remarks = data.note if data else None
        request.status = "info_required"
    if action != "info-required": request.status = "approved" if action in ("approve", "verify") else "rejected"
    if action in ("approve", "verify"):
        applicant.account_status = "approved"
    elif applicant.account_status == "pending" and action == "reject":
        applicant.account_status = "rejected"
    request.reviewed_at = datetime.now(timezone.utc); request.reviewed_by = user.id
    db.add(AuditLog(user=user.username, action=f"REGISTRATION_{action.upper()}", entity_type="User", entity_id=applicant.id,
        entity_name=applicant.username, details=f"{action.title()} registration for {request.organization_name}; note={data.note if data else ''}"))
    await db.commit()
    return {"status": request.status, "user_id": applicant.id, "organization_id": applicant.organization_id}

@router.get("/admin/registration-organizations")
async def registration_organizations(_: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    from app.models.crop_detail import FPOIdentityAlias
    fpos = (await db.execute(select(FPO).where(FPO.is_active == True, ~FPO.id.in_(select(FPOIdentityAlias.existing_id))).order_by(FPO.fpo_name))).scalars().all()
    apus = (await db.execute(select(APU).where(APU.is_active == True).order_by(APU.apu_name))).scalars().all()
    return {"items": [{"id": o.id, "name": o.fpo_name, "type": "FPO", "district": o.district} for o in fpos] + [{"id": o.id, "name": o.apu_name, "type": "APU", "district": o.district} for o in apus]}


@router.get("/admin/alerts")
async def alerts(_: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(DataEntry).where(or_(DataEntry.is_abnormal == True, DataEntry.status == "pending_review")).order_by(desc(DataEntry.created_at)).limit(1000))).scalars().all()
    names = {}
    for row in rows:
        model = FPO if row.organization_type == "FPO" else APU
        org = (await db.execute(select(model).where(model.id == row.organization_id))).scalar_one_or_none()
        names[row.organization_id] = (org.fpo_name if row.organization_type == "FPO" else org.apu_name) if org else row.organization_id
    return {"items": [{**_entry_out(r), "organization_name": names.get(r.organization_id, r.organization_id),
        "entered_quantity": r.field_value, "historical_average": r.historical_average} for r in rows]}


@router.patch("/admin/alerts/{entry_id}")
async def review_alert(entry_id: str, data: ReviewInput, user: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    if data.status not in ("approved", "rejected", "flagged"): raise HTTPException(status_code=400, detail="Invalid review status")
    row = (await db.execute(select(DataEntry).where(DataEntry.id == entry_id))).scalar_one_or_none()
    if not row: raise HTTPException(status_code=404, detail="Entry not found")
    row.status = data.status; row.reviewed_by = user.id; row.reviewed_at = datetime.now(timezone.utc); row.review_notes = data.note
    if data.status == "approved": await _apply_entry(db, row)
    db.add(AuditLog(user=user.username, action=f"ENTRY_{data.status.upper()}", entity_type="DataEntry", entity_id=row.id,
        entity_name=row.field_name, details=f"Reviewed original value {row.field_value}; decision={data.status}; note={data.note or ''}"))
    await db.commit(); return _entry_out(row)


@router.get("/admin/thresholds")
async def get_thresholds(_: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(AbnormalityThreshold))).scalars().all()
    if not rows: return {"thresholds": DEFAULTS}
    first = rows[0]
    return {"thresholds": {"low": first.low_warn_pct, "medium": first.medium_warn_pct, "high": first.high_warn_pct, "critical": first.critical_pct}}


@router.put("/admin/thresholds")
async def put_thresholds(payload: dict, user: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    values = payload.get("thresholds", {})
    bands = {key: float(values.get(key, DEFAULTS[key])) for key in DEFAULTS}
    if not (0 <= bands["low"] < bands["medium"] < bands["high"] < bands["critical"]):
        raise HTTPException(status_code=422, detail="Thresholds must increase from low to critical")
    rows = (await db.execute(select(AbnormalityThreshold))).scalars().all()
    if not rows:
        rows = [AbnormalityThreshold(field_name="*", display_name="All fields")]; db.add(rows[0])
    for row in rows:
        row.low_warn_pct=bands["low"]; row.medium_warn_pct=bands["medium"]; row.high_warn_pct=bands["high"]; row.critical_pct=bands["critical"]
    db.add(AuditLog(user=user.username, action="THRESHOLDS_CHANGE", entity_type="Settings", details=str(bands)))
    await db.commit(); return {"thresholds": bands}
