"""Canonical labels for categorical FPO and APU fields.

Raw imported rows remain in import_source_data/source_data. When an existing
record is normalized, its previous typed value is also retained in that JSON.
"""
import re
import unicodedata


def category_key(value):
    value = unicodedata.normalize("NFKD", str(value or "")).encode("ascii", "ignore").decode().casefold()
    return re.sub(r"[^a-z0-9]+", " ", value).strip()


AGENCY_ALIASES = {
    "sfac": "SFAC", "small farmers agribusiness consortium": "SFAC",
    "small farmers agribusiness consortium sfac": "SFAC", "s f a c": "SFAC",
    "nabard": "NABARD", "national bank for agriculture and rural development": "NABARD",
    "national bank of agriculture and rural development": "NABARD",
    "nafed": "NAFED", "national agricultural cooperative marketing federation of india": "NAFED",
    "national agricultural cooperative marketing federation of india limited": "NAFED",
    "fdrvc": "FDRVC", "foundation for development of rural value chains": "FDRVC",
    "ncdc": "NCDC", "national cooperative development corporation": "NCDC",
    "nrlm": "NRLM", "deendayal antyodaya yojana national rural livelihoods mission": "NRLM",
    "state government": "State Government", "state govt": "State Government",
    "government of chhattisgarh": "State Government", "govt of chhattisgarh": "State Government",
}

LEGAL_FORMS = {
    "farmer producer company": "Farmer Producer Company", "farmer producer organisation": "Farmer Producer Organization",
    "farmer producer organization": "Farmer Producer Organization", "fpo": "Farmer Producer Organization",
    "cooperative society": "Cooperative Society", "co operative society": "Cooperative Society",
    "producer company": "Farmer Producer Company", "section 8 company": "Section 8 Company",
    "private limited company": "Private Limited Company", "partnership": "Partnership",
    "society": "Society", "trust": "Trust",
}
COMPANY_STATUS = {"active": "Active", "inactive": "Inactive", "strike off": "Struck Off", "struck off": "Struck Off", "under process of striking off": "Under Process", "dormant": "Dormant"}
BOOL_LABELS = {"yes": "Yes", "y": "Yes", "true": "Yes", "1": "Yes", "no": "No", "n": "No", "false": "No", "0": "No"}
FIELDS = {
    "fpo": {"promoting_agency": "agency", "other_promoting_agency": "agency", "resource_institution": "agency_list", "supporting_agencies": "agency_list", "legal_form": "legal_form", "company_status": "company_status", "has_processing_facility": "bool", "willing_for_contract_farming": "bool", "involved_in_inputs": "bool", "state_name": "state", "district": "district", "block": "title", "village": "title", "lifecycle": "title", "availability": "title", "record_source": "title", "programme_name": "title", "fund_name": "title", "major_crops": "commodity_list", "commodities": "commodity_list", "crop_name": "commodity_list"},
    "apu": {"legal_form": "legal_form", "company_status": "company_status", "industry_type": "industry", "activity_or_product_focus": "title", "involved_in_inputs": "bool", "state": "state", "district": "district", "lifecycle": "title", "availability": "title", "record_source": "title", "supporting_agencies": "agency_list", "major_crops": "raw_material_list", "commodities": "commodity_list"},
}

INDUSTRIES = {"food processing": "Food Processing", "food processing unit": "Food Processing", "rice mill": "Rice Milling", "rice milling": "Rice Milling", "dal mill": "Pulse Milling", "pulses processing": "Pulse Milling", "oil mill": "Oil Processing", "oil processing": "Oil Processing", "dairy": "Dairy Processing", "dairy processing": "Dairy Processing"}


def normalize_agency(value):
    raw = str(value or "").strip()
    key = category_key(raw)
    if not key or key in {"other", "others", "unknown", "unverified", "na", "n a", "not available", "none", "null", "-"}:
        return "Other/Unverified"
    candidate = re.sub(r"^(?:promoted|supported|sponsored|funded|implemented|facilitated) by |^(?:under|through|via) ", "", key)
    if candidate in AGENCY_ALIASES:
        return AGENCY_ALIASES[candidate]
    # Source sheets often attach the abbreviation or full name in brackets,
    # or prepend a short relationship label. Resolve the longest known master
    # phrase to avoid splitting the same agency into punctuation variants.
    for alias in sorted(AGENCY_ALIASES, key=len, reverse=True):
        if re.search(rf"(?:^| ){re.escape(alias)}(?:$| )", candidate):
            return AGENCY_ALIASES[alias]
    # A supplied value after "Other" is accepted only when it contains a
    # meaningful name, then retained as a normalized custom agency label.
    if len(key) < 2 or key.isdigit():
        return "Other/Unverified"
    return " ".join(word.capitalize() for word in raw.split())


def _canonical(value, kind, entity):
    if value is None:
        return None
    raw = str(value).strip()
    if not raw:
        return None
    key = category_key(raw)
    if kind == "agency":
        return normalize_agency(raw)
    if kind == "agency_list":
        return "; ".join(dict.fromkeys(normalize_agency(x) for x in re.split(r"[;,/|]+", raw) if x.strip()))
    if kind in {"commodity_list", "raw_material_list"}:
        from app.utils.commodities import normalize_commodity_list
        context = "raw_material" if kind == "raw_material_list" else ("crop" if entity == "fpo" else None)
        return normalize_commodity_list(raw, context)
    if kind == "legal_form":
        return LEGAL_FORMS.get(key, " ".join(word.capitalize() for word in raw.split()))
    if kind == "company_status":
        return COMPANY_STATUS.get(key, " ".join(word.capitalize() for word in raw.split()))
    if kind == "industry":
        return INDUSTRIES.get(key, " ".join(word.capitalize() for word in raw.split()))
    if kind == "bool":
        if key in BOOL_LABELS:
            return BOOL_LABELS[key]
        match = re.match(r"^(yes|no)\s*[.(]", raw, re.I)
        return match.group(1).capitalize() if match else raw
    if kind == "state":
        return {"chhattisgarh": "Chhattisgarh", "cg": "Chhattisgarh"}.get(key, " ".join(word.capitalize() for word in raw.split()))
    if kind == "district":
        return " ".join(word.capitalize() for word in raw.split())
    if kind == "title":
        return " ".join(raw.split())
    return raw


def normalize_record_categories(entity, values, preserve=True):
    """Normalize known categorical fields in a model/import dictionary."""
    originals = {}
    commodity_issues = []
    for field, kind in FIELDS[entity].items():
        if field not in values or values[field] is None:
            continue
        value = values[field]
        if kind == "agency" and field == "promoting_agency" and category_key(value) in {"other", "others"}:
            value = values.get("other_promoting_agency")
        normalized = _canonical(value, kind, entity)
        if normalized is not None and normalized != values[field]:
            originals[field] = values[field]
            values[field] = normalized
        if kind in {"commodity_list", "raw_material_list"}:
            from app.utils.commodities import commodity_review_items
            context = "raw_material" if kind == "raw_material_list" else ("crop" if entity == "fpo" else None)
            commodity_issues.extend(commodity_review_items(values[field], field, context))
    if preserve and originals:
        source_key = "import_source_data" if entity == "fpo" else "source_data"
        source = values.get(source_key)
        if isinstance(source, str):
            import json
            try: source = json.loads(source)
            except (ValueError, TypeError): source = {}
        source = dict(source) if isinstance(source, dict) else {}
        prior = source.get("__normalization_originals__", {})
        prior = dict(prior) if isinstance(prior, dict) else {}
        for field, original in originals.items():
            prior.setdefault(field, original)
        source["__normalization_originals__"] = prior
        values[source_key] = source
    if preserve and (commodity_issues or originals):
        source_key = "import_source_data" if entity == "fpo" else "source_data"
        source = values.get(source_key)
        if isinstance(source, str):
            import json
            try: source = json.loads(source)
            except (ValueError, TypeError): source = {}
        source = dict(source) if isinstance(source, dict) else {}
        source["__commodity_review__"] = commodity_issues
        values[source_key] = source
    return values
