"""Strict, idempotent cleaned workbook import; no document text is executed."""
from collections import Counter
from datetime import date, datetime
from decimal import Decimal
import hashlib
from io import BytesIO
import json
import re
import uuid

import openpyxl
from sqlalchemy import select, text, func
from app.models.fpo import FPO
from app.models.audit import AuditLog
from app.models.crop_detail import CropProductDetail, DataQualityIssue, MasterImport, WorkbookEvidence, FPOIdentityAlias
from app.services.fpo_identity import merge_registered_fpos, canonical_fpo_id, registration_key

MASTER_FIELDS = {
    "Serial No.": "s_no", "District": "district", "Block": "block", "Village": "village", "FPO Name": "fpo_name",
    "Legal Form of FPO (Cooperative Society/Registered Company)": "legal_form", "Registration No. (CIN No.)": "registration_number",
    "Registration Date": "registration_date", "Address of FPO (add pin-code))": "fpo_address", "Promoting Agency": "promoting_agency",
    "If Others Promoting Agency, Specify Name": "other_promoting_agency", "Name of Fund": "fund_name",
    "Name of Resource Institution": "resource_institution", "Name of CBBO/POPI": "cbbo_name", "CBBO/POPI Contact No.": "cbbo_contact",
    "Email ID": "email_id", "CEO Name": "ceo_name", "CEO Contact No.": "ceo_contact", "Alternative Contact No.": "alternative_contact",
    "No. of Members": "members", "Women Members": "women_members", "Licenses": "licenses", "GPS Lat": "latitude", "GPS Long": "longitude",
    "Processing Facility (Y/N)": "has_processing_facility", "Willing for Pilot / Contract Farming (Y/N)": "willing_for_contract_farming",
    "Main Markets": "main_markets", "Annual Turnover FY1 (₹)": "turnover_fy1", "Annual Turnover FY2 (₹)": "turnover_fy2",
    "Annual Turnover FY3 (₹)": "turnover_fy3", "Net Profit/Loss FY3 (₹)": "net_profit_loss_fy3",
    "Turnover Growth FY2→FY3 (%)": "turnover_growth_percent", "Name of Work": "activity_or_product_focus", "Remarks": "remarks", "Status": "company_status",
}
DETAIL_FIELDS = {"Detail Row ID": "detail_row_id", "Crop": "crop", "Working Product Name": "working_product_name", "Brand Name": "brand_name",
    "Available Quantity (kg)": "available_quantity_kg", "Produce Quantity (kg)": "produce_quantity_kg",
    "Available Quantity (original)": "available_quantity_original", "Produce Quantity (original)": "produce_quantity_original",
    "Available Quantity kg Status": "available_status", "Produce Quantity kg Status": "produce_status",
    "Relationship review": "relationship_review", "Quantity Review": "quantity_review", "Crop Review": "crop_review"}


def normalized(value):
    return re.sub(r"[^\w]", "", str(value or "").casefold())


def json_value(value):
    return value.isoformat() if isinstance(value, (date, datetime)) else value


def split_crop_records(raw):
    """Adapt the single-sheet manual-cleaning export to parent/child records."""
    headers = [str(value or "").strip() for value in raw[0]]
    required = {"FPO ID", "Detail Row ID", "FPO Name", "District", "Crop"}
    if not required.issubset(headers):
        raise ValueError("FPO Crop Records requires FPO ID, Detail Row ID, FPO Name, District and Crop")
    parents, details = {}, []
    for number, cells in enumerate(raw[1:], 2):
        if not any(value is not None for value in cells):
            continue
        row = dict(zip(headers, cells))
        row["Registration Date"] = row.get("Registration Date", row.get("Registeration Date"))
        row["Available Quantity (kg)"] = row.get("Available Quantity (kg)", row.get("Available Quantity for sale purpose"))
        row["Produce Quantity (original)"] = row.get("Produce Quantity (original)", row.get("Produce Quantity"))
        row["Source Excel Row"] = row.get("Source Excel Row") or number
        # Keep inferred names visible for review, without including them in totals.
        crop_status = str(row.get("Crop data status") or "")
        if crop_status.startswith("Derived"):
            row["Crop Review"] = crop_status
        external_id = row.get("FPO ID")
        if not external_id:
            raise ValueError(f"Row {number}: missing FPO ID")
        parent = parents.setdefault(external_id, {"FPO ID": external_id})
        for heading in MASTER_FIELDS:
            value = row.get(heading)
            if value is None or not str(value).strip():
                continue
            if heading == "Name of Work" and heading in parent:
                activities = str(parent[heading]).split("; ")
                if str(value).strip() not in activities:
                    parent[heading] = "; ".join([*activities, str(value).strip()])
                continue
            if heading in parent and normalized(parent[heading]) != normalized(value):
                raise ValueError(f"Row {number}: conflicting {heading} for {external_id}")
            parent[heading] = value
        details.append(row)
    master_headers = ["FPO ID", *MASTER_FIELDS]
    detail_headers = list(dict.fromkeys(["FPO ID", *DETAIL_FIELDS, *headers, "Source Excel Row"]))
    return {
        "FPO Master": [master_headers, *[[row.get(key) for key in master_headers] for row in parents.values()]],
        "Crop Product Details": [detail_headers, *[[row.get(key) for key in detail_headers] for row in details]],
        "Data Quality": [["Status", "Message"]],
        "Audit Log": [["Status", "Message"]],
    }


def read_workbook(content):
    if len(content) > 20_000_000:
        raise ValueError("Workbook exceeds the 20 MB limit")
    import zipfile
    if not zipfile.is_zipfile(BytesIO(content)):
        raise ValueError("Upload a valid .xlsx workbook")
    with zipfile.ZipFile(BytesIO(content)) as archive:
        if sum(item.file_size for item in archive.infolist()) > 100_000_000:
            raise ValueError("Uncompressed workbook exceeds the 100 MB limit")
    workbook = openpyxl.load_workbook(BytesIO(content), read_only=True, data_only=True)
    required = {"FPO Master", "Crop Product Details", "Data Quality", "Audit Log"}
    sheets = {}
    try:
        names = {"FPO Crop Records"} if "FPO Crop Records" in workbook.sheetnames and not required.issubset(workbook.sheetnames) else required | ({"Source Additional"} & set(workbook.sheetnames))
        if not names.issubset(workbook.sheetnames):
            raise ValueError("Upload FPO Crop Records or the FPO Master / Crop Product Details workbook")
        for name in names:
            raw = []
            for row in workbook[name].values:
                raw.append(list(map(json_value, row)))
                if len(raw) > 10_001:
                    raise ValueError("A sheet exceeds 10,000 rows")
            sheets[name] = raw
        if "FPO Crop Records" in sheets:
            if not sheets["FPO Crop Records"]:
                raise ValueError("FPO Crop Records has no column headers")
            sheets = split_crop_records(sheets["FPO Crop Records"])
    finally:
        workbook.close()
    def records(name):
        rows = sheets[name]
        if not rows:
            raise ValueError(f"{name} has no column headers")
        return [dict(zip(rows[0], row)) for row in rows[1:] if any(value is not None for value in row)]
    masters, details = records("FPO Master"), records("Crop Product Details")
    if not set(MASTER_FIELDS).issubset(sheets["FPO Master"][0]) or not set(DETAIL_FIELDS).issubset(sheets["Crop Product Details"][0]):
        raise ValueError("Workbook column structure does not match the cleaned master")
    fpo_ids = [row.get("FPO ID") for row in masters]
    detail_ids = [row.get("Detail Row ID") for row in details]
    if any(not value for value in fpo_ids + detail_ids) or len(set(fpo_ids)) != len(fpo_ids) or len(set(detail_ids)) != len(detail_ids):
        raise ValueError("Missing or duplicate FPO ID / Detail Row ID")
    if any(row.get("FPO ID") not in set(fpo_ids) for row in details):
        raise ValueError("Crop/product row references an unknown FPO ID")
    return masters, details, sheets


def master_values(row):
    values = {}
    for heading, field in MASTER_FIELDS.items():
        value = row.get(heading)
        if value is None or not str(value).strip():
            continue
        if field in ("members", "women_members", "s_no"):
            try:
                numeric = float(value)
                if numeric < 0 or numeric > 2_147_483_647 or not numeric.is_integer():
                    continue
                value = int(numeric)
            except (ValueError, TypeError):
                continue
        elif field in ("latitude", "longitude"):
            try:
                value = float(value)
                if not (-90 <= value <= 90 if field == "latitude" else -180 <= value <= 180):
                    continue
            except (ValueError, TypeError):
                continue
        elif field in ("has_processing_facility", "willing_for_contract_farming"):
            value = "Yes" if str(value).casefold() in ("y", "yes", "true") else "No"
        else:
            value = str(value).strip()
            if field == "registration_date":
                value = value[:10]
        column = FPO.__table__.columns[field]
        limit = getattr(column.type, "length", None)
        if limit and isinstance(value, str) and len(value) > limit:
            continue  # Complete source text remains in master_data.
        values[field] = value
    return values


async def import_master(db, content, filename, actor, *, dry_run=False):
    masters, details, sheets = read_workbook(content)
    checksum = hashlib.sha256(content).hexdigest()
    if db.bind.dialect.name == "postgresql":
        await db.execute(text("SELECT pg_advisory_xact_lock(20261118)"))
    prior = await db.get(MasterImport, checksum)
    if prior:
        unique_fpos = (await db.execute(select(func.count(func.distinct(func.coalesce(FPOIdentityAlias.canonical_id, FPO.id))))
            .select_from(FPO).outerjoin(FPOIdentityAlias, FPOIdentityAlias.existing_id == FPO.id)
            .where(FPO.external_fpo_id.in_([row["FPO ID"] for row in masters])))).scalar_one()
        return {"checksum": checksum, "already_imported": True, "dry_run": dry_run, "source_fpos": len(masters), "source_details": len(details), "unique_fpos": unique_fpos, "pending_identity_matches": prior.summary.get("pending_identity_matches", 0), "fpos": {"inserted": 0, "updated": 0, "unchanged": len(masters), "skipped": 0, "conflicting": 0},
                "details": {"inserted": 0, "updated": 0, "unchanged": len(details), "skipped": 0, "conflicting": 0}, "previous_import": prior.summary}
    summary = {"checksum": checksum, "filename": filename, "dry_run": dry_run, "source_fpos": len(masters), "source_details": len(details),
        "fpos": dict.fromkeys(("inserted", "updated", "unchanged", "skipped", "conflicting"), 0),
        "details": dict.fromkeys(("inserted", "updated", "unchanged", "skipped", "conflicting"), 0), "pending_identity_matches": 0, "issues": 0, "identity_links": [], "legacy_aliases": 0}
    existing = list((await db.execute(select(FPO))).scalars().all())
    master_name_counts = Counter((normalized(row.get("FPO Name")), normalized(row.get("District"))) for row in masters)
    linked = {}
    async def issue(category, message, payload, fpo_id=None, detail_id=None):
        key = hashlib.sha256(json.dumps([category, payload], sort_keys=True, default=str).encode()).hexdigest()
        if not await db.get(DataQualityIssue, key):
            db.add(DataQualityIssue(id=key, import_checksum=checksum, category=category, message=message,
                payload=payload, fpo_id=fpo_id, detail_row_id=detail_id))
            summary["issues"] += 1
    for row in masters:
        external_id, values = str(row["FPO ID"]), master_values(row)
        if not values.get("fpo_name") or not values.get("district"):
            raise ValueError(f"{external_id}: FPO Name and District are required")
        candidates = [f for f in existing if f.external_fpo_id == external_id or f.id == external_id]
        if not candidates:
            candidates = [f for f in existing if (not f.external_fpo_id or f.external_fpo_id == external_id) and normalized(f.district) == normalized(values["district"]) and normalized(f.fpo_name) == normalized(values["fpo_name"]) and (not registration_key(values.get("registration_number")) or not registration_key(f.registration_number) or registration_key(values.get("registration_number")) == registration_key(f.registration_number))]
        if not candidates and values.get("registration_number"):
            candidates = [f for f in existing if (not f.external_fpo_id or f.external_fpo_id == external_id) and normalized(f.registration_number) == normalized(values["registration_number"]) and normalized(f.fpo_name) == normalized(values["fpo_name"])]
        duplicates = []
        if len(candidates) > 1:
            # Retain duplicate legacy records but bind the master only to a unique
            # account-linked record, otherwise require explicit admin resolution.
            from app.models.user import User
            account_ids = set((await db.execute(select(User.organization_id).where(User.organization_id.in_([f.id for f in candidates])))).scalars().all())
            owned = [f for f in candidates if f.id in account_ids]
            # Repeated historical imports have the same name and district.
            # Canonical links are reversible and do not rewrite any account FK.
            source_registration = normalized(values.get("registration_number"))
            registrations = {normalized(f.registration_number) for f in candidates if normalized(f.registration_number)}
            compatible = len(registrations) <= 1 or all(reg in source_registration for reg in registrations)
            if len(owned) <= 1 and compatible:
                duplicates = list(candidates) if master_name_counts[(normalized(values["fpo_name"]), normalized(values["district"]))] == 1 else []
                candidates = owned or [sorted(candidates, key=lambda f: (not f.is_active, -len((f.import_source_data or {}).get("sourceRowsJson", "")), str(f.created_at), f.id))[0]]
            elif len(owned) == 1:
                candidates = owned
            else:
                await issue("identity_conflict", f"Multiple existing matches for {external_id}; choose an existing ID before importing", {"master": row, "candidate_ids": [f.id for f in candidates]})
                summary["fpos"]["conflicting"] += 1
                continue
        if candidates:
            fpo = candidates[0]
            if fpo.external_fpo_id and fpo.external_fpo_id != external_id:
                await issue("identity_conflict", "Existing FPO already has a different master identifier", {"master": row, "existing": fpo.external_fpo_id}, fpo.id)
                summary["fpos"]["conflicting"] += 1
                continue
            changed, conflicts = False, {}
            if not fpo.is_active:
                # The user's verified replacement master republishes matched
                # archived identities; all other legacy rows remain archived.
                fpo.is_active = True
                changed = True
                summary.setdefault("reactivated_master_fpos", 0)
                summary["reactivated_master_fpos"] += 1
            for key, value in values.items():
                old = getattr(fpo, key)
                if old is None or old == "":
                    setattr(fpo, key, value)
                    changed = True
                elif normalized(old) != normalized(value):
                    conflicts[key] = {"existing": old, "incoming": value}
            if fpo.external_fpo_id != external_id:
                fpo.external_fpo_id = external_id
                changed = True
            # Complete workbook evidence is kept separately from operational fields.
            fpo.master_data = row
            summary["fpos"]["updated" if changed else "unchanged"] += 1
            if conflicts:
                summary["fpos"]["conflicting"] += 1
                await issue("field_conflict", "Populated existing fields retained; incoming values await review", {"external_fpo_id": external_id, "conflicts": conflicts}, fpo.id)
        else:
            fpo = FPO(id=external_id, external_fpo_id=external_id, master_data=row, **values, record_source="imported", verified=False, created_by=actor)
            db.add(fpo)
            existing.append(fpo)
            summary["fpos"]["inserted"] += 1
        linked[external_id] = fpo
        await db.flush()
        for duplicate in duplicates:
            if duplicate.id != fpo.id and not await db.get(FPOIdentityAlias, duplicate.id):
                db.add(FPOIdentityAlias(existing_id=duplicate.id, canonical_id=fpo.id,
                    evidence={"external_fpo_id": external_id, "rule": "exact normalized name and district; compatible registration", "checksum": checksum}))
                summary["legacy_aliases"] += 1
        summary["identity_links"].append({"fpo_id": external_id, "existing_id": fpo.id})
    await db.flush()
    grouped = await merge_registered_fpos(db, actor)
    summary["identity_merge"] = {**grouped, "dry_run": dry_run}
    for external, parent in list(linked.items()):
        canonical_id = await canonical_fpo_id(db, parent.id)
        linked[external] = await db.get(FPO, canonical_id)
    summary["unique_fpos"] = len({parent.id for parent in linked.values()})
    for raw in details:
        fpo = linked.get(raw["FPO ID"])
        if not fpo:
            summary["details"]["skipped"] += 1
            continue
        values = {field: raw.get(heading) for heading, field in DETAIL_FIELDS.items()}
        for field in ("available_quantity_original", "produce_quantity_original"):
            if values[field] is not None:
                values[field] = str(values[field])
        for field in ("available_quantity_kg", "produce_quantity_kg"):
            value = values[field]
            if value is not None:
                try:
                    value = Decimal(str(value))
                    if not value.is_finite() or value < 0:
                        raise ValueError("Invalid mass")
                    values[field] = value
                except Exception as error:
                    raise ValueError(f"Invalid quantity in {raw['Detail Row ID']}") from error
        values["source_data"] = raw
        values["available_status"] = values["available_status"] or "Missing"
        values["produce_status"] = values["produce_status"] or "Missing"
        values["review_status"] = "confirmed"
        item = await db.get(CropProductDetail, values["detail_row_id"])
        if item:
            if item.fpo_id != fpo.id:
                await issue("detail_conflict", "Detail Row ID belongs to another FPO; relationship preserved", raw, fpo.id)
                summary["details"]["conflicting"] += 1
                continue
            conflicts = {key: {"existing": str(getattr(item, key)), "incoming": str(val)} for key, val in values.items() if key != "source_data" and getattr(item, key) not in (None, "") and val is not None and getattr(item, key) != val}
            changed = False
            for key, val in values.items():
                if getattr(item, key) in (None, "") and val is not None:
                    setattr(item, key, val); changed = True
            summary["details"]["updated" if changed else "unchanged"] += 1
            if conflicts:
                summary["details"]["conflicting"] += 1
                await issue("detail_conflict", "Existing detail values retained", {"detail": raw, "conflicts": conflicts}, fpo.id, item.detail_row_id)
        else:
            db.add(CropProductDetail(fpo_id=fpo.id, **values))
            summary["details"]["inserted"] += 1
    await db.flush()
    await db.execute(select(FPO).where(FPO.id.in_({parent.id for parent in linked.values()})).execution_options(populate_existing=True))
    for sheet in ("Data Quality", "Audit Log", "Source Additional"):
        for index, raw in enumerate(sheets.get(sheet, [])[1:], 2):
            payload = {"cells": raw}
            key = hashlib.sha256(json.dumps([checksum, sheet, index]).encode()).hexdigest()
            db.add(WorkbookEvidence(id=key, import_checksum=checksum, sheet=sheet, row_number=index, payload=payload))
            if sheet == "Audit Log" and raw and raw[0] == "CONFLICT":
                summary["pending_identity_matches"] += 1
                await issue("pending_identity", "Unresolved source identity; excluded from master and supply totals", dict(zip(sheets[sheet][0], raw)))
            if sheet == "Data Quality" and raw and str(raw[0]) in ("Review", "Warning", "Error"):
                headers = ["Severity", "Entity", "Record ID", "Field", "Original Value", "Issue / Required Action", "Source"]
                payload = dict(zip(headers, raw))
                record_id = str(payload.get("Record ID") or "")
                external = record_id.split("-R")[0]
                parent = linked.get(external)
                detail = await db.get(CropProductDetail, record_id)
                await issue("workbook_quality", str(payload.get("Issue / Required Action") or "Source data needs review"), payload, parent.id if parent else None, detail.detail_row_id if detail else None)
    db.add(MasterImport(checksum=checksum, filename=filename, summary=summary))
    db.add(AuditLog(user=actor, action="BULK_IMPORT", entity_type="FPO", details=json.dumps(summary)))
    await db.flush()
    return summary
