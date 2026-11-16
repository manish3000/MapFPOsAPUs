"""Lossless, conservative normalization of the supplied FPO workbook.

Run: python scripts/normalize_fpo.py --input DOC-20261110-WA0065.xlsx
"""
from __future__ import annotations
import argparse
import hashlib
import json
import math
import re
from datetime import date, datetime
from pathlib import Path
import pandas as pd
import openpyxl
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.app.utils.weights import parse_weight


MISSING = {"", "-", "_", "&", "n/a", "na", "none", "null", "not available", "not avilable", "data note available"}


def text(value):
    if value is None:
        return None
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    value = re.sub(r"\s+", " ", str(value)).strip()
    return None if value.lstrip("'").casefold() in MISSING else value


def key(value):
    return (text(value) or "").casefold()


def uid(kind, *parts):
    return kind + "_" + hashlib.sha256(json.dumps(parts, ensure_ascii=False, default=str).encode()).hexdigest()[:24]


def header(value):
    return re.sub(r"[^\w]+", "_", str(value).strip().casefold()).strip("_")


def numeric(value):
    value = text(value)
    if value is None:
        return None
    # Accept numbers and conventional thousands separators only; never strip units.
    if not re.fullmatch(r"[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?", value):
        return None
    number = float(value.replace(",", ""))
    return number if math.isfinite(number) else None


def quantity(value):
    raw = text(value)
    if raw is None:
        return None, None
    match = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*(kg|kgs|kilograms?|qntl\.?|quintals?|tonnes?|tons?|tonn)\s*", raw, re.I)
    if match:
        unit = match[2].lower().rstrip(".")
        return float(match[1]), "kg" if unit.startswith("k") else "quintal" if unit.startswith("q") else "tonne"
    return numeric(raw), None


def normalize(path, sheet="All Districts"):
    path = Path(path)
    workbook = openpyxl.load_workbook(path, data_only=False)
    if sheet not in workbook.sheetnames:
        raise ValueError(f"Sheet {sheet!r} not found; available: {workbook.sheetnames}")
    ws = workbook[sheet]
    original_headers = [c.value for c in ws[1]]
    headers = [header(c) for c in original_headers]
    if len(headers) != len(set(headers)) or any(not c for c in headers):
        raise ValueError("Blank or colliding normalized headers require manual review")
    required = ["District", "Block", "FPO Name", "Crop", "Working Product Name", "Produce Quantity", "Available Quantity for sale purpose"]
    if any(c not in original_headers for c in required):
        raise ValueError(f"Unexpected workbook schema. Actual headers: {original_headers}")
    col = {str(v).strip(): i + 1 for i, v in enumerate(original_headers)}
    merged = {}
    for area in ws.merged_cells.ranges:
        for row in range(area.min_row, area.max_row + 1):
            for column in range(area.min_col, area.max_col + 1):
                merged[row, column] = (area.min_row, area.min_col)

    def value(row, name, expand=False):
        column = col[name]
        if expand:
            row, column = merged.get((row, column), (row, column))
        return ws.cell(row, column).value

    issues, source, districts, blocks, fpos, crops, links, production = [], [], {}, {}, [], {}, {}, []
    weight_report = []
    weight_columns = [str(h).strip() for h in original_headers if re.search(r"quantity|capacity|demand|supply|weight", str(h), re.I)]
    for row in range(2, ws.max_row + 1):
        if not any(ws.cell(row, c).value is not None for c in range(1, ws.max_column + 1)):
            continue
        for name in weight_columns:
            # Separate units are used only when explicitly paired by header.
            unit_column = next((candidate for candidate in (name + " Unit", name + " Units") if candidate in col), None)
            result = parse_weight(value(row, name), value(row, unit_column, True) if unit_column else None)
            weight_report.append(dict(source_row=row, field=name, **result))
    anchors = {}
    def issue(row, field, reason, raw=None):
        issues.append(dict(source_row=row, field=field, issue=reason, raw_value=text(raw)))

    for row in range(2, ws.max_row + 1):
        raw = {headers[i]: ws.cell(row, i + 1).value for i in range(len(headers))}
        if not any(v is not None for v in raw.values()):
            continue
        anchor = merged.get((row, col["FPO Name"]), (row, col["FPO Name"]))[0]
        name = text(value(anchor, "FPO Name"))
        fpo_id = uid("fpo", sheet, anchor) if name else None
        source.append(dict(source_row=row, fpo_id=fpo_id, **{k: text(v) for k, v in raw.items()}, raw_json=json.dumps(raw, default=str, ensure_ascii=False)))
        for k, v in raw.items():
            if isinstance(v, str) and v.startswith("="):
                issue(row, k, "Formula preserved; not evaluated", v)
        if not name:
            issue(row, "fpo_name", "Nonempty row outside an explicit named FPO span; quarantined")
            continue
        if anchor not in anchors:
            anchors[anchor] = fpo_id
            district, block = text(value(anchor, "District", True)), text(value(anchor, "Block", True))
            district_id = uid("district", key(district)) if district else None
            block_id = uid("block", key(district), key(block)) if district and block else None
            if district_id:
                districts.setdefault(district_id, dict(district_id=district_id, district_name=district))
            if block_id:
                blocks.setdefault(block_id, dict(block_id=block_id, district_id=district_id, block_name=block))
            if not block_id:
                issue(anchor, "block", "Missing district/block; nullable relationship retained", block)
            record = dict(fpo_id=fpo_id, district_id=district_id, block_id=block_id, fpo_name=name, source_row=anchor)
            child_names = set(required) - {"District", "Block", "FPO Name"}
            for original, normalized in zip(original_headers, headers):
                original = str(original).strip()
                if original not in child_names | {"District", "Block", "FPO Name"}:
                    record[normalized] = text(value(anchor, original, True))
            for original, target in [("No. of Members", "members_numeric"), ("Women Members", "women_members_numeric"), ("GPS Lat", "latitude"), ("GPS Long", "longitude")]:
                raw_value = value(anchor, original, True)
                parsed = numeric(raw_value)
                invalid = parsed is not None and ((target == "latitude" and abs(parsed) > 90) or (target == "longitude" and abs(parsed) > 180) or (target.endswith("numeric") and (parsed < 0 or not parsed.is_integer())))
                record[target] = None if invalid else parsed
                if text(raw_value) is not None and (parsed is None or invalid):
                    issue(anchor, original, "Invalid or ambiguous numeric value; raw retained", raw_value)
            raw_date = value(anchor, "Registeration Date", True)
            parsed_date = None
            if isinstance(raw_date, (datetime, date)):
                parsed_date = raw_date.date().isoformat() if isinstance(raw_date, datetime) else raw_date.isoformat()
            elif text(raw_date):
                compact = re.sub(r"\s+", "", str(raw_date))
                for fmt in ("%d/%m/%Y", "%d.%m.%Y", "%d-%m-%Y", "%Y-%m-%d"):
                    try:
                        parsed_date = datetime.strptime(compact, fmt).date().isoformat()
                        break
                    except ValueError:
                        pass
                if not parsed_date:
                    issue(anchor, "registration_date", "Unrecognized date; numeric dates are not assumed to be Excel serials", raw_date)
            record["registration_date_iso"] = parsed_date
            fpos.append(record)
        crop_value = text(value(row, "Crop", True))
        crop_id = None
        if crop_value:
            # A source cell is one label; do not guess delimiters or crop synonyms.
            crop_id = uid("crop", key(crop_value))
            crops.setdefault(crop_id, dict(crop_id=crop_id, crop_name=crop_value))
            links.setdefault((fpo_id, crop_id), dict(fpo_id=fpo_id, crop_id=crop_id))
            if re.search(r"[,;/\n]", crop_value):
                issue(row, "crop", "Potential composite crop label; retained intact for review", crop_value)
        # Only direct cells create production observations. Merged quantities must not be replicated.
        direct = [text(value(row, c)) for c in ("Working Product Name", "Produce Quantity", "Available Quantity for sale purpose")]
        if any(v is not None for v in direct):
            prod, sale = quantity(value(row, "Produce Quantity")), quantity(value(row, "Available Quantity for sale purpose"))
            weights = {"produce_quantity": next(x for x in weight_report if x["source_row"] == row and x["field"] == "Produce Quantity"), "sale_quantity": next(x for x in weight_report if x["source_row"] == row and x["field"] == "Available Quantity for sale purpose")}
            quantity_spans = [merged.get((row, col[c])) for c in ("Produce Quantity", "Available Quantity for sale purpose")]
            ambiguous = any(a and sum(1 for position, origin in merged.items() if origin == a and position[1] == a[1]) > 1 for a in quantity_spans)
            production.append(dict(production_id=uid("production", sheet, row), fpo_id=fpo_id, crop_id=None if ambiguous else crop_id, source_row=row,
                product_name=direct[0], produce_quantity_raw=direct[1], sale_quantity_raw=direct[2], produce_quantity=prod[0], produce_unit=prod[1], sale_quantity=sale[0], sale_unit=sale[1], requires_review=ambiguous or any(x["status"] not in ("converted", "missing") for x in weights.values()),
                **{field + "_kg": float(result["kg"]) if result["kg"] is not None else None for field, result in weights.items()},
                **{field + "_status": result["status"] for field, result in weights.items()}))
            if ambiguous:
                issue(row, "quantity", "Merged quantity span: not assigned to an individual crop")
            for field, raw_value, parsed in [("produce_quantity", direct[1], prod), ("sale_quantity", direct[2], sale)]:
                if raw_value is not None and parsed[0] is None:
                    issue(row, field, "Compound or unrecognized quantity; raw retained", raw_value)

    tables = {"districts": pd.DataFrame(districts.values(), columns=["district_id", "district_name"]),
        "blocks": pd.DataFrame(blocks.values(), columns=["block_id", "district_id", "block_name"]),
        "fpos": pd.DataFrame(fpos), "crops": pd.DataFrame(crops.values(), columns=["crop_id", "crop_name"]),
        "fpo_crops": pd.DataFrame(links.values(), columns=["fpo_id", "crop_id"]),
        "production_records": pd.DataFrame(production), "source_rows": pd.DataFrame(source)}
    candidates = tables["fpos"].copy()
    candidates["name_key"] = candidates.fpo_name.map(key)
    tables["duplicate_candidates"] = candidates[candidates.duplicated(["district_id", "block_id", "name_key"], keep=False)]
    tables["weight_conversion_report"] = pd.DataFrame(weight_report)
    tables["weight_conversion_summary"] = tables["weight_conversion_report"].groupby(["field", "status"], dropna=False).size().reset_index(name="records")
    for item in weight_report:
        if item["status"] not in ("converted", "missing"):
            issue(item["source_row"], item["field"], item["reason"], item["raw_value"])
    tables["issues"] = pd.DataFrame(issues, columns=["source_row", "field", "issue", "raw_value"])
    tables["column_mapping"] = pd.DataFrame({"original_header": original_headers, "normalized_header": headers})
    tables["merged_ranges"] = pd.DataFrame({"range": sorted(map(str, ws.merged_cells.ranges))})
    validate(tables)
    return tables


def validate(tables):
    for table, primary in [("districts", "district_id"), ("blocks", "block_id"), ("fpos", "fpo_id"), ("crops", "crop_id"), ("production_records", "production_id")]:
        frame = tables[table]
        if frame[primary].isna().any() or frame[primary].duplicated().any():
            raise ValueError(f"Invalid primary keys in {table}")
    for child, fk, parent, pk in [("blocks", "district_id", "districts", "district_id"), ("fpos", "district_id", "districts", "district_id"), ("fpos", "block_id", "blocks", "block_id"), ("fpo_crops", "fpo_id", "fpos", "fpo_id"), ("fpo_crops", "crop_id", "crops", "crop_id"), ("production_records", "fpo_id", "fpos", "fpo_id"), ("production_records", "crop_id", "crops", "crop_id")]:
        joined = tables[child].dropna(subset=[fk]).merge(tables[parent][[pk]], left_on=fk, right_on=pk, how="left", validate="many_to_one", indicator=True)
        if joined._merge.ne("both").any():
            raise ValueError(f"Orphan foreign key: {child}.{fk}")
    f = tables["fpos"].dropna(subset=["block_id"])
    joined = f.merge(tables["blocks"], on="block_id", validate="many_to_one", suffixes=("_fpo", "_block"))
    if joined.district_id_fpo.ne(joined.district_id_block).any():
        raise ValueError("FPO district disagrees with block district")
    if tables["fpo_crops"].duplicated(["fpo_id", "crop_id"]).any():
        raise ValueError("Duplicate FPO/crop relationship")
    return True


def export(tables, output):
    output = Path(output)
    output.mkdir(parents=True, exist_ok=True)
    with pd.ExcelWriter(output / "normalized_fpo.xlsx", engine="openpyxl") as writer:
        for name, frame in tables.items():
            frame.to_csv(output / f"{name}.csv", index=False, encoding="utf-8-sig")
            frame.to_excel(writer, sheet_name=name, index=False)
        # Source strings are data, including strings beginning with '='.
        for sheet in writer.book:
            for row in sheet:
                for cell in row:
                    if cell.data_type == "f":
                        cell.data_type = "s"
    report = {name: len(frame) for name, frame in tables.items()}
    (output / "summary.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", default="DOC-20261110-WA0065.xlsx")
    parser.add_argument("--output", default="normalized_fpo_output")
    args = parser.parse_args()
    print(json.dumps(export(normalize(args.input), args.output), indent=2))
