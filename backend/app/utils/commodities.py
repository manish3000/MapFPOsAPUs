"""Canonical commodity master shared by imports, analytics and matching."""
import json
import re
import unicodedata
from pathlib import Path

MASTER_PATH = Path(__file__).resolve().parents[1] / "data" / "commodity_master.json"
with MASTER_PATH.open(encoding="utf-8") as stream:
    COMMODITY_MASTER = json.load(stream)

GROUPS = {item["id"]: item["name"] for item in COMMODITY_MASTER["groups"]}
ITEMS = {item["id"]: item for item in COMMODITY_MASTER["items"]}


def commodity_key(value) -> str:
    value = unicodedata.normalize("NFKD", str(value or "").casefold())
    value = "".join(char for char in value if not unicodedata.category(char).startswith("M"))
    return re.sub(r"\s+", " ", re.sub(r"[^\w]+", " ", value, flags=re.UNICODE)).strip()


GROUP_ALIAS_TO_ID = {commodity_key(name): group_id for group_id, name in GROUPS.items()}
GROUP_ALIAS_TO_ID.update({commodity_key(group_id.replace("_", " ")): group_id for group_id in GROUPS})


ALIAS_TO_ID = {}
for item in COMMODITY_MASTER["items"]:
    for alias in [item["id"].replace("_", " "), item["name"], *item.get("aliases", [])]:
        key = commodity_key(alias)
        if key in ALIAS_TO_ID and ALIAS_TO_ID[key] != item["id"]:
            ALIAS_TO_ID[key] = None
        else:
            ALIAS_TO_ID[key] = item["id"]
for key in COMMODITY_MASTER.get("ambiguous_aliases", {}):
    ALIAS_TO_ID[commodity_key(key)] = None


def _edit_distance_one(a: str, b: str) -> bool:
    if abs(len(a) - len(b)) > 1:
        return False
    previous = list(range(len(b) + 1))
    for row, char in enumerate(a, 1):
        current = [row]
        for col, other in enumerate(b, 1):
            current.append(min(current[-1] + 1, previous[col] + 1, previous[col - 1] + (char != other)))
        previous = current
    return previous[-1] <= 1


def resolve_commodity(value, context: str | None = None) -> dict:
    """Resolve exact aliases; fuzzy and ambiguous labels are queued for review."""
    raw = str(value or "").strip()
    key = commodity_key(raw)
    if not key:
        return {"raw": raw, "id": None, "name": raw, "group": None, "kind": "unknown", "status": "empty", "candidates": []}
    group_id = GROUP_ALIAS_TO_ID.get(key)
    if group_id:
        return {"raw": raw, "id": group_id, "name": GROUPS[group_id], "group": group_id, "kind": "group", "status": "matched", "candidates": []}
    matches = ALIAS_TO_ID.get(key, "missing")
    if matches is None:
        choices = COMMODITY_MASTER.get("ambiguous_aliases", {}).get(key, [])
        return {"raw": raw, "id": None, "name": raw, "group": None, "kind": "ambiguous", "status": "ambiguous", "candidates": choices}
    if matches == "missing":
        aliases = ALIAS_TO_ID.keys()
        candidates = sorted({ALIAS_TO_ID[a] for a in aliases if ALIAS_TO_ID[a] and len(a) >= 5 and _edit_distance_one(key, a)})
        return {"raw": raw, "id": None, "name": raw, "group": None, "kind": "unknown", "status": "ambiguous" if candidates else "unknown", "candidates": candidates}
    item = ITEMS[matches]
    kind = "raw_material" if context == "raw_material" and item["kind"] == "crop" else item["kind"]
    return {"raw": raw, "id": item["id"], "name": item["name"], "group": item["group"], "kind": kind, "status": "matched", "candidates": []}


def canonical_commodity(value, context: str | None = None) -> str:
    result = resolve_commodity(value, context)
    return result["id"] if result["status"] == "matched" and result["kind"] in {"crop", "raw_material"} else ""


def canonical_commodities(values, context: str | None = None) -> list[str]:
    result = []
    for value in values or []:
        for part in re.split(r"[;,/|]+", str(value or "")):
            canonical = canonical_commodity(part, context)
            if canonical and canonical not in result:
                result.append(canonical)
    return result


def commodity_review_items(value, field: str, context: str | None = None) -> list[dict]:
    issues = []
    for part in re.split(r"[;,/|]+", str(value or "")):
        if not part.strip():
            continue
        result = resolve_commodity(part, context)
        if result["status"] in {"ambiguous", "unknown"}:
            issues.append({"field": field, "raw": part.strip(), "status": result["status"], "candidates": result["candidates"]})
        elif result["kind"] in {"processed_product", "non_commodity"} and context in {"crop", "raw_material"}:
            issues.append({"field": field, "raw": part.strip(), "status": "wrong_class", "kind": result["kind"], "canonical": result["name"]})
    return issues


def normalize_commodity_list(value, context: str | None = None) -> str:
    """Canonicalize known crop names while leaving unreviewed source text intact."""
    if value is None:
        return None
    normalized = []
    for part in re.split(r"[;,/|]+", str(value)):
        raw = part.strip()
        if not raw:
            continue
        result = resolve_commodity(raw, context)
        normalized.append(result["name"] if result["status"] == "matched" else raw)
    return "; ".join(dict.fromkeys(normalized))
