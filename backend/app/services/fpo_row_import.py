"""Preserve crop/quantity pairings from legacy Excel rows and grouped CSV uploads."""
from collections import Counter
import hashlib
import json
import re
from sqlalchemy import select
from app.models.crop_detail import CropProductDetail, DataQualityIssue
from app.services.crop_details import save_crop_details
from app.services.fpo_identity import normalize_identity
from app.utils.weights import parse_weight
from app.utils.commodities import resolve_commodity, commodity_review_items
from app.services.commodity_review import record_commodity_issues


def value(row, snake, camel):
    result = row.get(camel, row.get(snake))
    return None if result is None or str(result).strip().casefold() in ("", "n/a", "nan", "none", "-") else str(result).strip()


async def import_crop_rows(db, fpo, source, actor):
    sources = source.get("sourceRowsJson") if isinstance(source, dict) else None
    try:
        rows = json.loads(sources) if isinstance(sources, str) else sources
    except (ValueError, TypeError):
        rows = None
    rows = rows if isinstance(rows, list) and rows else [source]
    occurrences = Counter()
    counts = {"inserted": 0, "unchanged": 0}
    for row in rows:
        if not isinstance(row, dict):
            continue
        crop = value(row, "crop_name", "cropName") or value(row, "major_crops", "majorCrops")
        product = value(row, "working_product_name", "workingProductName")
        brand = value(row, "brand_name", "brandName")
        if not crop and not product:
            continue
        names = [name.strip() for name in re.split(r"[;,/|]", crop or "") if name.strip()] or [None]
        available = value(row, "available_quantity_for_sale", "availableQuantityForSale")
        production = value(row, "produce_quantity", "produceQuantity")
        weights = {"available": parse_weight(available, value(row, "available_quantity_for_sale_unit", "availableQuantityForSaleUnit")),
            "produce": parse_weight(production, value(row, "produce_quantity_unit", "produceQuantityUnit"))}
        for name in names:
            resolution = resolve_commodity(name, "crop")
            canonical_name = resolution["name"] if resolution["status"] == "matched" else name
            review_items = commodity_review_items(name, "crop", "crop")
            wrong_kind = resolution["status"] == "matched" and resolution["kind"] not in {"crop", "raw_material"}
            crop_review = None
            if review_items:
                crop_review = "Commodity name is ambiguous or absent from the commodity master; admin mapping required"
            elif wrong_kind:
                crop_review = f"{resolution['kind']} belongs in a product/activity field, not crop"
                review_items = [{"field": "crop", "raw": name, "status": "wrong_class", "kind": resolution["kind"], "canonical": resolution["name"]}]
            data = {"crop": canonical_name, "working_product_name": product, "brand_name": brand,
                "available_quantity_original": available, "produce_quantity_original": production,
                "review_status": "pending" if crop_review else "confirmed", "crop_review": crop_review,
                "source_data": row, "is_active": True}
            for field, original in (("available", available), ("produce", production)):
                kg = weights[field]["kg"]
                data[field + "_quantity_kg"] = kg if len(names) == 1 else None
                data[field + "_status"] = "Missing" if not original else "Unallocated multi-crop total; review" if len(names) > 1 else "Zero" if kg == 0 else "Converted from explicit unit" if kg is not None else weights[field]["reason"] or "Unit/value needs review"
            signature = {"fpo_id": fpo.id, "crop": normalize_identity(name), "product": normalize_identity(product), "brand": normalize_identity(brand),
                "available": weights["available"]["kg"] if weights["available"]["kg"] is not None else available,
                "produce": weights["produce"]["kg"] if weights["produce"]["kg"] is not None else production}
            key = json.dumps(signature, sort_keys=True, default=str)
            occurrences[key] += 1
            detail_id = "IMPORT-" + hashlib.sha256((key + ":" + str(occurrences[key])).encode()).hexdigest()[:48]
            data["detail_row_id"] = detail_id
            if await db.get(CropProductDetail, detail_id):
                counts["unchanged"] += 1
                continue
            # A legacy re-upload can refer to an already imported master child.
            equivalent = next((detail for detail in fpo.crop_details if detail.is_active
                and normalize_identity(detail.crop) == normalize_identity(name)
                and normalize_identity(detail.working_product_name) == normalize_identity(product)
                and normalize_identity(detail.brand_name) == normalize_identity(brand)
                and all((float(getattr(detail, field + "_quantity_kg")) if getattr(detail, field + "_quantity_kg") is not None else None) == data[field + "_quantity_kg"] for field in ("available", "produce"))
                and all(data[field + "_quantity_kg"] is not None or getattr(detail, field + "_quantity_original") == data[field + "_quantity_original"] for field in ("available", "produce"))), None)
            if equivalent:
                counts["unchanged"] += 1
                continue
            if any(detail.is_active and normalize_identity(detail.crop) == normalize_identity(name)
                and normalize_identity(detail.working_product_name) == normalize_identity(product)
                and normalize_identity(detail.brand_name) == normalize_identity(brand) for detail in fpo.crop_details):
                data["review_status"] = "pending"
                data["quantity_review"] = "A crop/product row already exists with different quantities; confirm whether this is a correction or an additional lot"
            if len(names) > 1:
                data["relationship_review"] = "One source quantity covers multiple crops; allocation requires admin review"
            await save_crop_details(db, fpo, [data], actor, admin=True)
            await db.flush()
            if review_items:
                await record_commodity_issues(db, fpo_id=fpo.id, detail_row_id=detail_id, issues=review_items, source=row)
            if any(original and weights[field]["kg"] is None for field, original in (("available", available), ("produce", production))) or len(names) > 1:
                issue_id = hashlib.sha256((detail_id + ":quantity-review").encode()).hexdigest()
                if not await db.get(DataQualityIssue, issue_id):
                    db.add(DataQualityIssue(id=issue_id, category="legacy_quantity_review", fpo_id=fpo.id, detail_row_id=detail_id,
                        message="Source quantity/unit or crop allocation needs review; only confirmed per-crop KG contributes", payload={"source": row, "weights": weights}))
            counts["inserted"] += 1
    return counts
