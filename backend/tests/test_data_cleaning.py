import pandas as pd

from app.utils.data_cleaning import (
    apply_contact_extraction,
    extract_mobile_numbers,
    extract_pin_codes,
)


def test_extracts_multiple_mobile_formats_and_deduplicates():
    assert extract_mobile_numbers(
        "SHIVENDRA SINGH - 7999301016; Contact: +91 7999301016; 79993-01016 / 8825391488"
    ) == ["7999301016", "8825391488"]


def test_rejects_invalid_mobile_numbers():
    assert extract_mobile_numbers("1234567890, 5123456789, 799930101") == []


def test_extracts_pin_from_address_and_label():
    assert extract_pin_codes("Village Road, Bilaspur, Chhattisgarh - 495001") == ["495001"]
    assert extract_pin_codes("PIN: 497331") == ["497331"]
    assert extract_pin_codes("497331, India") == ["497331"]


def test_does_not_extract_registration_or_unrelated_ids_as_pin():
    assert extract_pin_codes("Registration No: 497331") == []
    assert extract_pin_codes("Record ID 497331") == []
    assert extract_pin_codes("Registration No: 497331, Bilaspur district") == []


def test_scans_unstructured_relevant_text_and_missing_values():
    result = pd.DataFrame([{
        "officer_details": "SHIVENDRA SINGH - 7999301016",
        "remarks": "Call 8825391488",
        "registration_number": "7999301016",
        "address": None,
    }])
    cleaned, audit = apply_contact_extraction(result)
    assert cleaned.loc[0, "phone"] == "7999301016"
    assert "8825391488" in cleaned.loc[0, "contact_details"]
    assert audit[0]["mobile_numbers"] == ["7999301016", "8825391488"]


def test_contact_number_column_is_not_mistaken_for_an_identifier():
    cleaned, audit = apply_contact_extraction(pd.DataFrame([{"contact_number": "Contact: +91 7999301016"}]))
    assert cleaned.loc[0, "phone"] == "7999301016"
    assert audit[0]["mobile_numbers"] == ["7999301016"]


def test_keeps_existing_valid_phone_and_pin_and_warns_on_invalid_values():
    cleaned, audit = apply_contact_extraction(pd.DataFrame([{
        "phone": "8825391488",
        "contact_details": "Contact: 1234567890",
        "pincode": "497331",
        "remarks": "PIN: 12345",
    }]))
    assert cleaned.loc[0, "phone"] == "8825391488"
    assert cleaned.loc[0, "pincode"] == "497331"
    assert any("PIN code is missing or invalid" in warning for warning in audit[0]["warnings"])


def test_pin_in_address_is_found_without_treating_registration_as_pin():
    result = pd.Series({
        "address": "Village Road, Bilaspur, Chhattisgarh - 495001",
        "registration_number": "123456",
    })
    assert extract_pin_codes(result["address"]) == ["495001"]
    assert apply_contact_extraction(pd.DataFrame([result]))[1][0]["pin_codes"] == ["495001"]


def test_apply_preserves_source_and_maps_values():
    source = "Village Road, Bilaspur, Chhattisgarh - 495001"
    cleaned, audit = apply_contact_extraction(pd.DataFrame([{
        "address": source,
        "contact_details": "Officer: 79993-01016 / 8825391488",
        "phone": "",
        "pincode": "",
    }]))
    assert cleaned.loc[0, "address"] == source
    assert cleaned.loc[0, "phone"] == "7999301016"
    assert "8825391488" in cleaned.loc[0, "contact_details"]
    assert cleaned.loc[0, "pincode"] == "495001"
    assert audit[0]["mobile_numbers"] == ["7999301016", "8825391488"]
