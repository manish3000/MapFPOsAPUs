"""Conservative mass conversion. Raw input is immutable; KG is always derived."""
import re
from decimal import Decimal, InvalidOperation

FACTORS = {"kg": Decimal(1), "g": Decimal("0.001"), "quintal": Decimal(100), "tonne": Decimal(1000)}
ALIASES = {
    "kg": "kg", "kgs": "kg", "kilogram": "kg", "kilograms": "kg", "kilo": "kg",
    "g": "g", "gm": "g", "gms": "g", "gram": "g", "grams": "g",
    "quintal": "quintal", "quintals": "quintal", "qtl": "quintal", "qtls": "quintal", "qntl": "quintal", "qnt": "quintal", "qun": "quintal",
    "ton": "tonne", "tons": "tonne", "tonne": "tonne", "tonnes": "tonne", "tonn": "tonne", "mt": "tonne", "metric ton": "tonne", "metric tons": "tonne", "metric tonne": "tonne", "metric tonnes": "tonne",
}
MISSING = {"", "-", "_", "&", "—", "n/a", "na", "none", "null", "not available", "not avilable", "data note available"}
NUMBER = r"(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+"
PATTERN = re.compile(rf"^\s*(?P<number>{NUMBER})\s*(?P<unit>[A-Za-z]+(?:\s+[A-Za-z]+)*\.?)?\s*$")
WEIGHT_FIELDS = ("produce_quantity", "available_quantity_for_sale", "procurement_quantity", "processing_capacity", "raw_material_requirements")


def parse_weight(value, separate_unit=None):
    raw = None if value is None else str(value)
    result = {"raw_value": raw, "raw_unit": None if separate_unit is None else str(separate_unit), "original_quantity": None, "original_unit": None, "kg": None, "status": "missing", "reason": None}
    text = (raw or "").strip()
    if text.casefold() in MISSING:
        return result
    match = PATTERN.fullmatch(text)
    if not match:
        return dict(result, status="invalid", reason="Compound, negative, non-finite, range, rate, or malformed value")
    embedded = re.sub(r"\s+", " ", (match["unit"] or "").strip().rstrip(".").casefold())
    separate = re.sub(r"\s+", " ", str(separate_unit or "").strip().rstrip(".").casefold())
    result.update(original_quantity=match["number"].replace(",", ""), original_unit=embedded or separate or None)
    if not embedded and not separate:
        return dict(result, status="missing_unit", reason="No explicit mass unit; KG not assumed")
    if (embedded and embedded not in ALIASES) or (separate and separate not in ALIASES):
        return dict(result, status="unknown_unit", reason="Unknown or non-mass unit")
    if embedded and separate and ALIASES[embedded] != ALIASES[separate]:
        return dict(result, status="unit_conflict", reason="Embedded and separate units disagree")
    try:
        kg = Decimal(result["original_quantity"]) * FACTORS[ALIASES[embedded or separate]]
        if kg >= Decimal("1e18") or kg.normalize().as_tuple().exponent < -6:
            return dict(result, status="invalid", reason="Outside supported KG precision (18 digits, 6 decimals)")
        return dict(result, kg=float(kg), status="converted")
    except InvalidOperation:
        return dict(result, status="invalid", reason="Invalid numeric quantity")


def weight_columns(values):
    """Produce numeric columns plus an audit object from original fields only."""
    audit = {field: parse_weight(values.get(field), values.get(field + "_unit")) for field in WEIGHT_FIELDS}
    return {**{field + "_kg": item["kg"] for field, item in audit.items()}, "weight_audit": audit}


def weight_columns_for_model(mapper, connection, target):
    values = weight_columns({name: getattr(target, name, None) for field in WEIGHT_FIELDS for name in (field, field + "_unit")})
    for field, value in values.items():
        setattr(target, field, value)
