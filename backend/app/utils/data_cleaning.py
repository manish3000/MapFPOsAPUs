"""Reusable extraction and cleaning helpers for registry imports."""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

import pandas as pd


_MOBILE_PATTERN = re.compile(r"(?<!\d)(?:\+?\s*91[\s-]*)?([6-9]\d{4}[\s-]?\d{5})(?!\d)")
_PIN_PATTERN = re.compile(r"(?<!\d)([1-9]\d{5})(?!\d)")
_PIN_CONTEXT_PATTERN = re.compile(r"\b(?:pin(?:\s*code)?|postal(?:\s*code)?|pincode)\b", re.I)
_ADDRESS_CONTEXT_PATTERN = re.compile(r"\b(?:road|village|block|tehsil|district|india|chhattisgarh|address)\b", re.I)
_NON_PIN_CONTEXT_PATTERN = re.compile(r"\b(?:registration|reg(?:istration)?\s*(?:no|number)|cin|serial|record\s*id|\bid)\b", re.I)
_IDENTIFIER_COLUMN_PATTERN = re.compile(
    r"(?:registration|cin|serial|s[\s._-]*no|(?:^|[\s._-])id(?:$|[\s._-])|record[\s._-]*(?:no|number)|(?:^|[\s._-])code(?:$|[\s._-]))",
    re.I,
)
_PIN_COLUMN_PATTERN = re.compile(r"(?:pin|postal|address|village|locality|block|tehsil|district|remarks)", re.I)


@dataclass(frozen=True)
class ExtractionResult:
    """Validated values extracted from one source row."""

    mobiles: list[str]
    pincodes: list[str]
    warnings: list[str]


def _text(value: Any) -> str:
    if value is None or pd.isna(value):
        return ""
    return str(value).strip()


def extract_mobile_numbers(value: Any) -> list[str]:
    """Extract unique Indian mobile numbers, normalized to ten digits."""
    numbers: list[str] = []
    seen: set[str] = set()
    for match in _MOBILE_PATTERN.finditer(_text(value)):
        number = re.sub(r"\D", "", match.group(1))
        if number not in seen:
            seen.add(number)
            numbers.append(number)
    return numbers


def extract_pin_codes(value: Any, *, allow_unlabelled: bool = False) -> list[str]:
    """Extract unique six-digit Indian PIN codes from text."""
    text = _text(value)
    numbers: list[str] = []
    seen: set[str] = set()
    for match in _PIN_PATTERN.finditer(text):
        pin = match.group(1)
        start, end = match.span(1)
        context = text[max(0, start - 45):min(len(text), end + 45)]
        if _NON_PIN_CONTEXT_PATTERN.search(context):
            continue
        if not allow_unlabelled and not (
            _PIN_CONTEXT_PATTERN.search(context) or _ADDRESS_CONTEXT_PATTERN.search(context)
        ):
            continue
        if pin not in seen:
            seen.add(pin)
            numbers.append(pin)
    return numbers


def extract_row_contact_data(row: pd.Series | dict[str, Any]) -> ExtractionResult:
    """Scan relevant source columns without changing their original values."""
    mobiles: list[str] = []
    pincodes: list[str] = []
    warnings: list[str] = []

    def add_unique(target: list[str], values: list[str]) -> None:
        for value in values:
            if value not in target:
                target.append(value)

    for column, value in row.items():
        name = str(column)
        text = _text(value)
        if not text or _IDENTIFIER_COLUMN_PATTERN.search(name):
            continue
        # Search every non-identifier text field. Contact numbers often appear
        # in free-form remarks and address/officer columns in source workbooks.
        add_unique(mobiles, extract_mobile_numbers(text))
        if _PIN_COLUMN_PATTERN.search(name) and not _IDENTIFIER_COLUMN_PATTERN.search(name):
            add_unique(pincodes, extract_pin_codes(text, allow_unlabelled=name.casefold() in {"pincode", "pin_code"}))

    if not pincodes:
        for column, value in row.items():
            name = str(column)
            if _IDENTIFIER_COLUMN_PATTERN.search(name):
                continue
            add_unique(pincodes, extract_pin_codes(value))

    for column, value in row.items():
        text = _text(value)
        if re.search(r"(?:mobile|phone|contact)", str(column), re.I) and text and not extract_mobile_numbers(text):
            if re.search(r"\d", text):
                warnings.append(f"{column}: no valid Indian mobile number found")
        if _PIN_CONTEXT_PATTERN.search(text) and not extract_pin_codes(text, allow_unlabelled=True):
            warnings.append(f"{column}: PIN code is missing or invalid")

    supplied_pins = [
        (str(column), _text(value))
        for column, value in row.items()
        if _text(value) and re.search(r"(?:pin|postal)", str(column), re.I)
    ]
    for column, value in supplied_pins:
        if not extract_pin_codes(value, allow_unlabelled=True):
            warnings.append(f"{column}: invalid PIN code value")
    if len(pincodes) > 1:
        warnings.append("Multiple PIN codes found; verify which one is the primary location")

    return ExtractionResult(mobiles=mobiles, pincodes=pincodes, warnings=list(dict.fromkeys(warnings)))


def _merge_valid(existing: Any, extracted: list[str], extractor) -> list[str]:
    values = extractor(existing)
    for value in extracted:
        if value not in values:
            values.append(value)
    return values


def apply_contact_extraction(df: pd.DataFrame) -> tuple[pd.DataFrame, list[dict[str, Any]]]:
    """Populate import fields while retaining original source text and audit data."""
    cleaned = df.copy()
    for column in ("phone", "contact_number", "contact_details", "pincode"):
        if column not in cleaned.columns:
            cleaned[column] = None
    audit: list[dict[str, Any]] = []
    for index, row in cleaned.iterrows():
        result = extract_row_contact_data(row)
        mobiles = _merge_valid(row.get("phone"), result.mobiles, extract_mobile_numbers)
        existing_pin = extract_pin_codes(row.get("pincode"), allow_unlabelled=True)
        pincodes = existing_pin or result.pincodes
        if existing_pin and result.pincodes and result.pincodes[0] not in existing_pin:
            result_warnings = [*result.warnings, "Existing valid PIN retained; extracted PIN differs"]
        else:
            result_warnings = result.warnings

        if mobiles:
            joined = ", ".join(mobiles)
            # Keep a valid existing phone as the primary value; add other
            # unique extracted values without silently replacing it.
            primary = mobiles[0]
            existing_phones = extract_mobile_numbers(row.get("phone"))
            if existing_phones:
                primary = existing_phones[0]
            if "phone" in cleaned.columns:
                cleaned.at[index, "phone"] = primary
            if "contact_number" in cleaned.columns:
                existing_contact = extract_mobile_numbers(row.get("contact_number"))
                cleaned.at[index, "contact_number"] = existing_contact[0] if existing_contact else primary
            if "contact_details" in cleaned.columns:
                existing_details = _text(row.get("contact_details"))
                if not existing_details:
                    cleaned.at[index, "contact_details"] = joined
                elif any(number not in existing_details for number in mobiles):
                    cleaned.at[index, "contact_details"] = f"{existing_details} | Extracted: {joined}"
            # Populate dedicated contact fields when they are present, while
            # preserving a valid value already stored there.
            for contact_column in ("ceo_contact", "ceo_phone", "alternative_contact", "cbbo_contact"):
                if contact_column not in cleaned.columns:
                    continue
                present = extract_mobile_numbers(row.get(contact_column))
                candidates = [number for number in mobiles if number not in present]
                if not present and candidates:
                    cleaned.at[index, contact_column] = candidates[0]
        if pincodes and "pincode" in cleaned.columns:
            cleaned.at[index, "pincode"] = pincodes[0]

        audit.append({
            "row": int(index) + 2,
            "original": {str(key): _text(value) for key, value in row.items() if _text(value)},
            "mobile_numbers": mobiles,
            "pin_codes": pincodes,
            "warnings": list(dict.fromkeys(result_warnings)),
        })
    return cleaned, audit
