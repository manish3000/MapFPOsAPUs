"""Reference-schema mapping and row validation, independent of database writes."""
from collections import Counter, defaultdict
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
import re

from app.utils.weights import parse_weight

MISSING = {"", "-", "_", "—", "n/a", "na", "nil", "none", "null", "not available", "not avilable", "data note available", "'not available", "not applicable", "not provided"}


def missing(value):
    return value is None or str(value).strip().casefold() in MISSING


def key(value):
    return re.sub(r"[\W_]+", "", str(value or "").casefold())


def yes_no(value):
    if missing(value):
        return None
    value = str(value).strip().casefold()
    if value in {"yes", "y", "true", "1", "हाँ", "हां"} or re.match(r"^yes\s*[.(]", value):
        return "Yes"
    if value in {"no", "n", "false", "0", "नहीं"} or re.match(r"^no\s*[.(]", value):
        return "No"
    raise ValueError("Use Yes, No or N/A")


def active_status(value):
    if missing(value):
        return None
    value = str(value).strip().casefold()
    if value in {"active", "operational", "operating", "enabled", "yes", "true", "1"}:
        return "Active"
    if value in {"inactive", "in active", "in-active", "non operational", "non-operational", "disabled", "no", "false", "0"}:
        return "Inactive"
    raise ValueError("Use Active, Inactive or N/A")


def validate_crop_rows(raw, master_fields, detail_fields):
    """Return accepted source rows and a complete downloadable rejection report."""
    canonical = ["FPO ID", *master_fields, *detail_fields, "Source Excel Row", "Crop data status", "Working Product data status"]
    lookup = {key(heading): heading for heading in canonical}
    lookup.update({key(field): heading for heading, field in {**master_fields, **detail_fields}.items()})
    lookup.update({"externalfpoid": "FPO ID", "registerationdate": "Registration Date", "gpslatitude": "GPS Lat", "gpslongitude": "GPS Long",
        "availablequantityforsalepurpose": "Available Quantity (kg)", "availablequantitykg": "Available Quantity (kg)",
        "cropname": "Crop", "fponame": "FPO Name", "registrationnumber": "Registration No. (CIN No.)",
        "lifecycle": "Status", "companystatus": "Status"})
    headers = [str(value or "").strip() for value in raw[0]]
    mapped = [lookup.get(key(heading), heading) for heading in headers]
    for required in ("FPO ID", "Detail Row ID", "FPO Name", "District"):
        if required not in mapped:
            raise ValueError(f"Required column missing: {required}")
    if len(set(mapped)) != len(mapped):
        raise ValueError("Multiple Excel columns map to the same field; remove duplicate mapped columns")
    rows = [(number, dict(zip(mapped, cells)), dict(zip(headers, cells))) for number, cells in enumerate(raw[1:], 2) if any(not missing(v) for v in cells)]
    ids = Counter(str(row.get("Detail Row ID") or "").strip() for _, row, _ in rows)
    identities = defaultdict(set)
    for _, row, _ in rows:
        identities[str(row.get("FPO ID") or "").strip()].add((key(row.get("FPO Name")), key(row.get("District")), key(row.get("Registration No. (CIN No.)")) if not missing(row.get("Registration No. (CIN No.)")) else ""))
    accepted, rejected, warnings, preview = [], [], [], []
    for number, source, original in rows:
        row = {field: None if missing(value) else value.strip() if isinstance(value, str) else value for field, value in source.items()}
        errors, notes = [], []
        for required in ("FPO ID", "Detail Row ID", "FPO Name", "District"):
            if missing(row.get(required)):
                errors.append({"field": required, "message": "Required value is missing"})
            elif required in ("FPO ID", "Detail Row ID"):
                row[required] = str(row[required]).strip()
                if len(row[required]) > 100:
                    errors.append({"field": required, "message": "Identifier exceeds 100 characters"})
        if ids[str(row.get("Detail Row ID") or "")] > 1:
            errors.append({"field": "Detail Row ID", "message": "Duplicate detail ID; all occurrences rejected"})
        if len(identities[str(row.get("FPO ID") or "")]) > 1:
            errors.append({"field": "FPO ID", "message": "Same FPO ID has conflicting name, district or registration number"})
        for field in ("Processing Facility (Y/N)", "Willing for Pilot / Contract Farming (Y/N)", "Status"):
            try:
                row[field] = active_status(row.get(field)) if field == "Status" else yes_no(row.get(field))
                if not missing(source.get(field)) and str(source[field]).strip() != row[field]:
                    notes.append({"field": field, "message": f"Standardized to {row[field]}; original retained in source evidence"})
            except ValueError as error:
                errors.append({"field": field, "message": str(error)})
        for field in ("No. of Members", "Women Members", "Serial No.", "GPS Lat", "GPS Long"):
            if missing(row.get(field)):
                continue
            try:
                value = Decimal(str(row[field]).replace(",", ""))
                valid = value.is_finite()
                if field in ("GPS Lat", "GPS Long"):
                    limit = 90 if field == "GPS Lat" else 180
                    valid = valid and -limit <= value <= limit
                    row[field] = float(value)
                else:
                    valid = valid and 0 <= value <= 2147483647 and value == value.to_integral_value()
                    row[field] = int(value)
                if not valid:
                    raise ValueError()
            except (ValueError, InvalidOperation, OverflowError):
                errors.append({"field": field, "message": "Invalid number or out-of-range value"})
        if isinstance(row.get("Women Members"), int) and isinstance(row.get("No. of Members"), int) and row["Women Members"] > row["No. of Members"]:
            errors.append({"field": "Women Members", "message": "Women members cannot exceed total members"})
        for field in ("Annual Turnover FY1 (₹)", "Annual Turnover FY2 (₹)", "Annual Turnover FY3 (₹)", "Net Profit/Loss FY3 (₹)", "Turnover Growth FY2→FY3 (%)"):
            if not missing(row.get(field)):
                try:
                    if not Decimal(str(row[field]).replace(",", "").replace("₹", "")).is_finite():
                        raise ValueError()
                except (InvalidOperation, ValueError):
                    errors.append({"field": field, "message": "Expected a finite numeric value"})
        if not missing(row.get("Registration Date")):
            value = row["Registration Date"]
            parsed = value if isinstance(value, (date, datetime)) else None
            for pattern in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y"):
                if parsed:
                    break
                try:
                    parsed = datetime.strptime(re.sub(r"\s+", "", str(value))[:10], pattern)
                except ValueError:
                    pass
            if parsed:
                row["Registration Date"] = parsed.strftime("%Y-%m-%d")
            else:
                errors.append({"field": "Registration Date", "message": "Use a valid date (YYYY-MM-DD or DD/MM/YYYY)"})
        for field, status, original_field in (("Available Quantity (kg)", "Available Quantity kg Status", "Available Quantity (original)"), ("Produce Quantity (kg)", "Produce Quantity kg Status", "Produce Quantity (original)")):
            value = row.get(field)
            if not missing(value):
                result = parse_weight(value, "kg" if re.fullmatch(r"[\d,.]+", str(value).strip()) else None)
                if result["kg"] is None:
                    errors.append({"field": field, "message": f"Invalid quantity/unit: {result['reason']}"})
                else:
                    row[field] = result["kg"]
                    row[status] = row.get(status) or ("Zero" if result["kg"] == 0 else "Confirmed")
                    row[original_field] = row.get(original_field) if not missing(row.get(original_field)) else str(value)
            else:
                row[field] = None
                row[status] = row.get(status) or "Missing"
                if not missing(row.get(original_field)):
                    result = parse_weight(row[original_field])
                    if result["kg"] is not None:
                        row[field], row[status] = result["kg"], "Converted"
                    else:
                        notes.append({"field": field, "message": "Original quantity retained; no confirmed KG value"})
        if missing(row.get("Crop")) and missing(row.get("Working Product Name")):
            notes.append({"field": "Crop", "message": "No crop or product provided; row retained without contributing to crop totals"})
        for heading, field in master_fields.items():
            value = row.get(heading)
            limit = {"district": 100, "block": 100, "village": 100, "legal_form": 100, "registration_number": 100,
                "registration_date": 50, "cbbo_contact": 50, "ceo_contact": 50, "alternative_contact": 50, "company_status": 50}.get(field, 255)
            if not missing(value) and field not in {"fpo_address", "remarks", "licenses"} and len(str(value)) > limit:
                errors.append({"field": heading, "message": f"Value exceeds maximum text length ({limit})"})
        record = {"sheet": "FPO Crop Records", "row": number, "fpo_id": row.get("FPO ID"), "detail_id": row.get("Detail Row ID"), "data": original}
        if errors:
            rejected.append({**record, "errors": errors})
        else:
            # Keep complete unmodified source evidence alongside standardized values.
            row["Source original data"] = original
            row["Upload Excel Row"] = number
            accepted.append(row)
            if len(preview) < 100:
                preview.append({"row": number, "data": {k: v for k, v in row.items() if k != "Source original data"}})
        if notes:
            warnings.append({**record, "warnings": notes})
    # Conflicting parent attributes cannot be silently chosen from one crop row.
    parent_values = defaultdict(lambda: defaultdict(set))
    for row in accepted:
        for heading in master_fields:
            if heading != "Name of Work" and not missing(row.get(heading)):
                parent_values[row["FPO ID"]][heading].add(key(row[heading]))
    conflicts = {identifier: [heading for heading, values in fields.items() if len(values) > 1] for identifier, fields in parent_values.items()}
    retained = []
    for row in accepted:
        if conflicts.get(row["FPO ID"]):
            rejected.append({"row": row["Upload Excel Row"], "fpo_id": row["FPO ID"], "detail_id": row["Detail Row ID"], "data": row["Source original data"], "errors": [{"field": field, "message": "Conflicting parent values across this FPO's crop rows"} for field in conflicts[row["FPO ID"]]]})
        else:
            retained.append(row)
    accepted = retained
    accepted_numbers = {row["Upload Excel Row"] for row in accepted}
    preview = [row for row in preview if row["row"] in accepted_numbers]
    output_headers = list(dict.fromkeys([*mapped, *canonical, "Source original data", "Upload Excel Row"]))
    report = {"total_rows": len(rows), "accepted_rows": len(accepted), "rejected_rows": rejected, "warnings": warnings,
        "preview": preview, "column_mappings": [{"source": source, "target": target, "field": master_fields.get(target) or detail_fields.get(target) or target} for source, target in zip(headers, mapped)]}
    return [output_headers, *[[row.get(field) for field in output_headers] for row in accepted]], report
