"""Import the supplied Top 30 APU workbook into the local PostGIS database.

Runs SQL through the database container's local socket so it uses the same
persistent database as the running API. Re-running updates these same source
rows and leaves every other APU and linked account untouched.
"""
from __future__ import annotations

import json
import subprocess
import uuid
from datetime import date, datetime
from pathlib import Path

import openpyxl


WORKBOOK = Path(r"C:\Users\hp\Downloads\Top_30_APU_Original_Columns.xlsx")
DB_CONTAINER = "mapfposandapus-db-1"


def clean(value):
    if value is None:
        return None
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, str):
        value = value.strip()
        return value or None
    return value


def sql(value, json_value=False):
    if value is None:
        return "NULL"
    if json_value:
        value = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    elif isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    elif isinstance(value, (int, float)):
        return str(value)
    return "'" + str(value).replace("'", "''") + "'"


def rows_from_workbook():
    sheet = openpyxl.load_workbook(WORKBOOK, data_only=True, read_only=True)["APU"]
    rows = iter(sheet.values)
    headings = [str(value).strip() if value is not None else "" for value in next(rows)]
    for values in rows:
        raw = {heading: clean(value) for heading, value in zip(headings, values) if heading}
        name = raw.get("Agro Processing Unit Name")
        district = raw.get("District")
        if not name or not district:
            raise ValueError(f"Workbook row {raw.get('Serial No. ')} is missing an APU name or district")

        products = raw.get("Products Being Produced") or raw.get("Product Category")
        contact_name = raw.get("Contact Person's Name")
        coords = [raw.get("Latitude"), raw.get("Longitude")]
        lat = float(coords[0]) if coords[0] not in (None, "") else None
        lng = float(coords[1]) if coords[1] not in (None, "") else None
        if (lat is None) != (lng is None):
            lat = lng = None
        if lat is not None and not (5 <= lat <= 38 and 68 <= lng <= 98):
            lat = lng = None

        yield {
            "id": str(uuid.uuid4()),
            "apu_name": name,
            "district": district,
            "state": "Chhattisgarh",
            "legal_form": raw.get("Ownership Type"),
            "registration_number": raw.get("Registration No. (CIN No.)"),
            "cin": raw.get("Registration No. (CIN No.)"),
            "address": raw.get("Address of APU (add pin-code) (एफपीओ का पूर्ण पता (पिन कोड सहित))"),
            "pincode": raw.get("Pin Code"),
            "contact_details": contact_name,
            "contact_number": raw.get("Contact No."),
            "phone": raw.get("Contact No."),
            "ceo_name": contact_name,
            "ceo_phone": raw.get("Contact No."),
            "officer": raw.get("Position (CEO/Member/Others)"),
            "email_address": raw.get("Email ID"),
            "industry_type": raw.get("Industry Classification") or raw.get("Product Category"),
            "activity_or_product_focus": raw.get("APU Category") or raw.get("Products Being Produced"),
            "major_crops": products,
            "commodities": products,
            "other_business_activities": raw.get("Industry Classification"),
            "produce_quantity": raw.get("Annual Production Quantity"),
            "produce_quantity_unit": raw.get("Quantity Unit"),
            "processing_capacity": raw.get("Production Capacity (as given)"),
            "processing_capacity_unit": raw.get("Quantity Unit"),
            "raw_material_requirements": raw.get("Yearly Need of raw material for production (In quintal)"),
            "raw_material_requirements_unit": "quintal",
            "procurement_quantity": raw.get("Raw Material Procurred from C.G. (In Quintal)"),
            "procurement_quantity_unit": "quintal",
            "turnover": raw.get("Total Investment (₹ lakh)"),
            "latitude": lat,
            "longitude": lng,
            "location_source": raw.get("Location precision") if lat is not None else "unavailable",
            "location_verified": str(raw.get("Location precision") or "").casefold() in {"gps verified", "verified"},
            "verified": False,
            "record_source": "synthetic",
            "is_sample": True,
            "remarks": raw.get("Remarks"),
            "source_data": raw,
            "created_by": "top_30_apu_workbook_import",
            "is_active": True,
        }


def main():
    payload = list(rows_from_workbook())
    if len(payload) != 30:
        raise ValueError(f"Expected 30 APU records, found {len(payload)}")

    columns = list(payload[0]) + ["created_at", "updated_at"]
    statements = ["BEGIN;", "ALTER TABLE apus ADD COLUMN IF NOT EXISTS source_data JSON;"]
    for row in payload:
        values = ["NOW()" if key in {"created_at", "updated_at"} else sql(row[key], json_value=(key == "source_data")) for key in columns]
        where = (
            "apu_name=" + sql(row["apu_name"])
            + " AND district=" + sql(row["district"])
            + " AND source_data->>'Serial No.'=" + sql(str(row["source_data"].get("Serial No.")))
        )
        updates = ", ".join(f"{column}=EXCLUDED.{column}" for column in columns if column not in {"id", "created_by", "created_at"})
        statements.append(
            f"INSERT INTO apus ({', '.join(columns)}) SELECT {', '.join(values)} "
            f"WHERE NOT EXISTS (SELECT 1 FROM apus WHERE {where}) "
            f"ON CONFLICT (id) DO UPDATE SET {updates};"
        )
        set_clause = ", ".join((f"{column}=NOW()" if column == "updated_at" else f"{column}={sql(row[column], json_value=(column == 'source_data'))}") for column in columns if column not in {"id", "created_by", "apu_name", "district", "created_at"})
        statements.append(f"UPDATE apus SET {set_clause} WHERE {where};")
    statements.append("COMMIT;")

    result = subprocess.run(
        ["docker", "exec", "-i", DB_CONTAINER, "psql", "-U", "cgfpo", "-d", "cgfpo", "-v", "ON_ERROR_STOP=1", "-q"],
        input=("\n".join(statements) + "\n").encode("utf-8"),
        capture_output=True,
    )
    if result.returncode:
        raise RuntimeError(result.stderr.decode("utf-8", errors="replace"))
    if result.stderr:
        print(result.stderr.decode("utf-8", errors="replace"))
    print(f"Imported or refreshed {len(payload)} APU rows from {WORKBOOK.name}.")


if __name__ == "__main__":
    main()
