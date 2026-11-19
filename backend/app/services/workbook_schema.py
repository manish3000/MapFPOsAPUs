"""Shared Excel-to-model field mapping for previews and imports."""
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

