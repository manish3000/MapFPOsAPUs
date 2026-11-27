"""Shared transactional detail writes for admin and organization APIs."""
import hashlib
import json
from decimal import Decimal
from fastapi import HTTPException
from sqlalchemy import select
from app.models.crop_detail import CropProductDetail, DataQualityIssue
from app.schemas.crop_detail import CropDetailInput, confirmed_quantity
from app.utils.commodities import resolve_commodity, commodity_review_items
from app.services.commodity_review import record_commodity_issues


async def save_crop_details(db, fpo, details, actor, *, admin=False):
    if details is None:
        return
    ids = [row["detail_row_id"] for row in details]
    if len(ids) != len(set(ids)):
        raise HTTPException(422, "Detail Row IDs must be unique")
    existing = {row.detail_row_id: row for row in fpo.crop_details}
    collisions = (await db.execute(select(CropProductDetail).where(CropProductDetail.detail_row_id.in_(ids)))).scalars().all() if ids else []
    if any(row.fpo_id != fpo.id for row in collisions):
        raise HTTPException(409, "A Detail Row ID already belongs to another FPO")
    for raw in details:
        try:
            data = CropDetailInput.model_validate(raw).model_dump()
        except ValueError as error:
            raise HTTPException(422, str(error)) from error
        commodity_issue = []
        if data.get("crop"):
            original_crop = data["crop"]
            resolution = resolve_commodity(original_crop, "crop")
            if resolution["status"] == "matched":
                data["crop"] = resolution["name"]
                if resolution["kind"] != "crop":
                    data["crop_review"] = f"{resolution['kind']} belongs in a product/activity field, not crop"
                    data["review_status"] = "pending"
                    commodity_issue = [{"field":"crop", "raw":original_crop, "status":"wrong_class", "kind":resolution["kind"], "canonical":resolution["name"]}]
                elif original_crop != resolution["name"]:
                    source = dict(data.get("source_data") or {})
                    originals = source.get("__normalization_originals__")
                    originals = dict(originals) if isinstance(originals, dict) else {}
                    originals.setdefault("crop", original_crop)
                    source["__normalization_originals__"] = originals
                    data["source_data"] = source
            else:
                data["crop_review"] = "Commodity name is ambiguous or absent from the commodity master; admin mapping required"
                data["review_status"] = "pending"
                commodity_issue = commodity_review_items(original_crop, "crop", "crop") or [{"field":"crop", "raw":original_crop, "status":"unknown", "candidates":[]}]
        previous = existing.get(data["detail_row_id"])
        before = {key: getattr(previous, key) for key in data} if previous else None
        # Approval, source evidence, and review notes cannot be self-certified.
        for field in ("available", "produce"):
            amount = data[f"{field}_quantity_kg"]
            old_amount = getattr(previous, f"{field}_quantity_kg", None)
            changed = amount != (float(old_amount) if old_amount is not None else None)
            if previous and not changed and not (admin and data[f"{field}_status"] == "Confirmed"):
                data[f"{field}_status"] = getattr(previous, f"{field}_status")
            elif amount is not None:
                data[f"{field}_status"] = "Confirmed"
        def same_value(key, value):
            original = getattr(previous, key)
            if key.endswith("_quantity_kg") and original is not None and value is not None:
                return Decimal(str(original)) == Decimal(str(value))
            return original == value
        changed = not previous or any(not same_value(key, val) for key, val in data.items() if key not in {"review_status", "source_data"})
        if admin and previous and previous.review_status != data["review_status"]:
            changed = True
        reasons = []
        for field in ("available", "produce"):
            old = getattr(previous, f"{field}_quantity_kg", None)
            new = data[f"{field}_quantity_kg"]
            if old is not None and new is not None and float(old) != float(new):
                deviation = abs(float(new) - float(old)) / max(abs(float(old)), 1) * 100
                if deviation >= 50:
                    reasons.append(f"{field} quantity changed by {deviation:.1f}% ({old} to {new} KG)")
            if new is not None and new > 100_000_000:
                reasons.append(f"Abnormal {field} quantity: {new:g} KG")
        if not admin:
            data["source_data"] = previous.source_data if previous else None
            for key in ("relationship_review", "quantity_review", "crop_review"):
                data[key] = getattr(previous, key, None)
            data["review_status"] = "pending" if changed else previous.review_status
        else:
            if data["review_status"] not in ("confirmed", "pending", "rejected"):
                raise HTTPException(422, "Choose confirmed, pending or rejected for the crop/product review")
        if reasons:
            data["review_status"] = "pending"
        if not previous:
            previous = CropProductDetail(fpo_id=fpo.id, **data)
            db.add(previous)
            fpo.crop_details.append(previous)
        else:
            for key, value in data.items():
                setattr(previous, key, value)
        if data["review_status"] == "pending" and changed and (reasons or not commodity_issue):
            payload = {"detail_row_id": previous.detail_row_id, "before": json.loads(json.dumps(before, default=str)), "changes": data, "actor": actor}
            issue_id = hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()
            if not await db.get(DataQualityIssue, issue_id):
                await db.flush()
                db.add(DataQualityIssue(id=issue_id, category="quantity_change", fpo_id=fpo.id,
                    detail_row_id=previous.detail_row_id, message="; ".join(reasons) or "Organization crop/product changes require admin review", payload=payload))
        if commodity_issue:
            await record_commodity_issues(db, fpo_id=fpo.id, detail_row_id=previous.detail_row_id, issues=commodity_issue, source=data.get("source_data"))
        if changed:
            from app.models.audit import AuditLog
            db.add(AuditLog(user=actor, action="UPDATE" if before else "CREATE", entity_type="FPO", entity_id=fpo.id,
                details=f"Crop/product detail {previous.detail_row_id}", changes=json.dumps({"before": before, "after": data}, default=str)))
    # Removal is explicit and reversible; omission never deletes a row.
    active = [row for row in fpo.crop_details if row.is_active]
    names = ";".join(dict.fromkeys(row.crop for row in active if row.crop))
    for field in ("major_crops", "crop_name"):
        limit = getattr(fpo.__table__.columns[field].type, "length", None)
        if not limit or len(names) <= limit:
            setattr(fpo, field, names)


def detail_totals(fpo):
    rows = fpo.crop_details
    return {field: sum(confirmed_quantity(row, field) or 0 for row in rows) for field in ("available", "produce")}
