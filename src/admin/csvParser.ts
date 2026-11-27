// ── CSV/Excel Parser & Validator ─────────────────────────────────────
// Authoritative 38-column bilingual parser, Excel/CSV importer, validator,
// duplicate detector, and bilingual exporter.

import type { BulkUploadRow, ColumnMapping, ValidationError, FPORecord, APURecord } from "./adminTypes"
import * as XLSX from "xlsx"
import { resolveMarkerCoordinates, extractPincode } from "../utils/geolocation"
import { matchDistrictName } from "../data/districtNames"
import { ALL_DISTRICTS } from "../data/markers"
import { fpoIdentityKey } from "../utils/fpoIdentity"
import { APU_SOURCE_COLUMNS } from "./apuImportColumns"
import { normalizeCommodity } from "../utils/commodities"

// ── 38 Authoritative CSV Headers (Bilingual English + Hindi) ────────
export const BILINGUAL_FPO_HEADERS = [
  "S No. (क्र.सं.)",
  "District (ज़िला)",
  "Block (विकासखंड)",
  "Village (ग्राम)",
  "FPO Name (कृषक उत्पादक संगठन का नाम)",
  "Legal Form of FPO (Cooperative Society/Registered Company) (एफपीओ का विधिक स्वरूप (सहकारी समिति/पंजीकृत कंपनी))",
  "Registration No. (CIN No.) (पंजीयन/CIN क्रमांक)",
  "Registeration Date (पंजीयन दिनांक)",
  "Address of FPO (add pin-code) (एफपीओ का स्थायी पता (पिन कोड सहित))",
  "Promoting Agency (प्रवर्तक एजेंसी)",
  "If Others Promoting Agency, Specify Name (यदि अन्य प्रवर्तक एजेंसी हो, तो एजेंसी का नाम निर्दिष्ट करें)",
  "Name of Fund (निधि/फंड का नाम)",
  "Name of Resource Institution (संसाधन संस्थान का नाम)",
  "Name of CBBO/POPI (का नाम)",
  "CBBO/POPI Contact No. / (संपर्क क्रमांक)",
  "Email ID (ई-मेल आईडी)",
  "CEO Name (मुख्य कार्यपालन अधिकारी का नाम)",
  "CEO Contact No. (मुख्य कार्यपालन अधिकारी का संपर्क क्रमांक)",
  "Alternative Contact No. (वैकल्पिक संपर्क क्रमांक)",
  "No. of Members (कुल सदस्यों की संख्या)",
  "Women Members (महिला सदस्यों की संख्या)",
  "Licenses (लाइसेंस विवरण/प्रमाणपत्र)",
  "Crop Name (फसल का नाम)",
  "Available Quanatity for sale purpose (विक्रय योग्य उपलब्ध मात्रा)",
  "Brand  Name (ब्रांड का नाम)",
  "Working Product Name (कार्यरत उत्पाद/वस्तु का नाम)",
  "Produce Quantity (उत्पादित मात्रा)",
  "GPS Latitude (अक्षांश)",
  "GPS Longitude (देशांतर)",
  "Processing Facility (Y/N) (प्रसंस्करण सुविधा उपलब्ध है (हाँ/नहीं))",
  "Willing for Pilot / Contract Farming (Y/N) (पायलट परियोजना/अनुबंध खेती हेतु इच्छुक (हाँ/नहीं))",
  "Main Markets (प्रमुख बाज़ार)",
  "Annual Turnover FY1 (₹) (वार्षिक टर्नओवर - वित्तीय वर्ष 1 (₹))",
  "Annual Turnover FY2 (₹) (वार्षिक टर्नओवर - वित्तीय वर्ष 2 (₹))",
  "Annual Turnover FY3 (₹) (वार्षिक टर्नओवर - वित्तीय वर्ष 3 (₹))",
  "Net Profit/Loss FY3 (₹) (शुद्ध लाभ/हानि - वित्तीय वर्ष 3 (₹))",
  "Turnover Growth FY2–FY3 (%) (वित्तीय वर्ष 2 से वित्तीय वर्ष 3 की टर्नओवर वृद्धि (%))",
  "Remarks (टिप्पणी)",
]

export const FPO_FIELD_KEYS = [
  "sNo",
  "district",
  "block",
  "village",
  "fpoName",
  "legalForm",
  "registrationNumber",
  "registrationDate",
  "fpoAddress",
  "promotingAgency",
  "otherPromotingAgency",
  "fundName",
  "resourceInstitution",
  "cbboName",
  "cbboContact",
  "emailId",
  "ceoName",
  "ceoContact",
  "alternativeContact",
  "members",
  "womenMembers",
  "licenses",
  "cropName",
  "availableQuantityForSale",
  "brandName",
  "workingProductName",
  "produceQuantity",
  "latitude",
  "longitude",
  "hasProcessingFacility",
  "willingForContractFarming",
  "mainMarkets",
  "turnoverFY1",
  "turnoverFY2",
  "turnoverFY3",
  "netProfitLossFY3",
  "turnoverGrowthPercent",
  "remarks",
  "activityOrProductFocus",
  "companyStatus",
] as const

// ── RFC 4180 Compliant CSV Parser ──────────────────────────────────
// Correctly handles multi-line fields within quotes, escaped double quotes,
// BOM headers, and trailing empty columns.
export function parseCSV(text: string): { headers: string[]; rows: string[][] } {
  const allRows: string[][] = []
  let currentRow: string[] = []
  let currentCell = ""
  let inQuotes = false

  let cleanText = text
  if (cleanText.charCodeAt(0) === 0xfeff) {
    cleanText = cleanText.slice(1)
  }

  for (let i = 0; i < cleanText.length; i++) {
    const char = cleanText[i]

    if (char === '"') {
      if (inQuotes && cleanText[i + 1] === '"') {
        currentCell += '"'
        i++ // Skip escaped quote
      } else {
        inQuotes = !inQuotes
      }
    } else if (char === "," && !inQuotes) {
      currentRow.push(currentCell.trim())
      currentCell = ""
    } else if ((char === "\r" || char === "\n") && !inQuotes) {
      if (char === "\r" && cleanText[i + 1] === "\n") {
        i++
      }
      currentRow.push(currentCell.trim())
      currentCell = ""
      if (currentRow.some((c) => c.length > 0)) {
        allRows.push(currentRow)
      }
      currentRow = []
    } else {
      currentCell += char
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim())
    if (currentRow.some((c) => c.length > 0)) {
      allRows.push(currentRow)
    }
  }

  if (allRows.length === 0) return { headers: [], rows: [] }

  // Check if Row 0 is a Title Row (e.g. "FPO Details - District Wise ...")
  let headerIdx = 0
  const firstRowNonEmpties = allRows[0].filter((c) => c.length > 0)
  if (
    allRows.length > 1 &&
    (firstRowNonEmpties.length === 1 || allRows[0][0].toLowerCase().startsWith("fpo details - district wise"))
  ) {
    headerIdx = 1
  }

  // Trim trailing empty headers/columns
  const rawHeaders = allRows[headerIdx].map((c) => c.trim())
  while (rawHeaders.length > 0 && rawHeaders[rawHeaders.length - 1] === "") {
    rawHeaders.pop()
  }
  const headers = rawHeaders

  const rows = allRows
    .slice(headerIdx + 1)
    .filter((r) => r.some((c) => c.trim().length > 0))
    .map((r) => {
      const filled = [...r]
      while (filled.length < headers.length) filled.push("")
      return filled.slice(0, headers.length)
    })

  return { headers, rows }
}

// ── Parse Excel (.xlsx / .xls) or CSV ──────────────────────────────
export async function parseFile(file: File): Promise<{ headers: string[]; rows: string[][]; sheetNames?: string[] }> {
  const isExcel = /\.(xlsx|xls)$/i.test(file.name)

  if (isExcel) {
    const arrayBuffer = await file.arrayBuffer()
    const workbook = XLSX.read(arrayBuffer, { type: "array" })
    const sheetName = workbook.SheetNames.includes("FPO Crop Records") ? "FPO Crop Records"
      : workbook.SheetNames.includes("FPO Master") ? "FPO Master"
      : workbook.SheetNames.find(name => Boolean(workbook.Sheets[name]["!ref"])) || workbook.SheetNames[0]
    const sheet = workbook.Sheets[sheetName]
    const rawData: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" })

    if (rawData.length === 0) return { headers: [], rows: [] }

    let headerIdx = 0
    const nonEmpties = rawData[0].filter((c: any) => String(c).trim().length > 0)
    if (rawData.length > 1 && (nonEmpties.length === 1 || String(rawData[0][0]).toLowerCase().includes("fpo details"))) {
      headerIdx = 1
    }

    const rawHeaders = (rawData[headerIdx] || []).map((c: any) => String(c).trim())
    while (rawHeaders.length > 0 && rawHeaders[rawHeaders.length - 1] === "") {
      rawHeaders.pop()
    }
    const headers = rawHeaders

    // Expand only explicit merged FPO spans. Never forward-fill unrelated rows.
    const nameColumn = headers.findIndex(h => /^fpo name$/i.test(h))
    const sourceColumn = headers.length
    headers.push("Source FPO Row")
    if (nameColumn >= 0) {
      for (const area of sheet["!merges"] || []) {
        if (area.s.c <= nameColumn && area.e.c >= nameColumn && rawData[area.s.r]?.[nameColumn]) {
          for (let r = area.s.r; r <= area.e.r; r++) {
            rawData[r] ||= []
            rawData[r][sourceColumn] = String(area.s.r + 1)
            for (let c = 0; c < sourceColumn; c++) {
              // Parent attributes only; crop/product/quantity cells remain child data.
              if (c === nameColumn || (c < nameColumn && !rawData[r][c])) rawData[r][c] = rawData[area.s.r][c]
            }
          }
        }
      }
    }
    const rows = rawData.slice(headerIdx + 1).map((r: any[], index) => {
      const filled = Array.from({ length: headers.length }, (_, c) => String(r[c] ?? "").trim())
      if (nameColumn >= 0 && filled[nameColumn] && !filled[sourceColumn]) filled[sourceColumn] = String(headerIdx + index + 2)
      return filled
    }).filter(r => r.some(c => c.length > 0))

    return { headers, rows, sheetNames: workbook.SheetNames }
  } else {
    const text = await file.text()
    return parseCSV(text)
  }
}

// ── Robust Prioritized Regex Patterns for 38 Columns ────────────────
const FPO_FIELD_PATTERNS: { field: string; pattern: RegExp }[] = [
  { field: "sourceFpoRow", pattern: /^source fpo row$/i },
  { field: "sNo", pattern: /^serial no/i },
  { field: "activityOrProductFocus", pattern: /^name of work$/i },
  { field: "companyStatus", pattern: /^status$/i },
  { field: "cropName", pattern: /^crop$/i },
  { field: "latitude", pattern: /^gps\s*lat$/i },
  { field: "longitude", pattern: /^gps\s*long$/i },
  { field: "activityOrProductFocus", pattern: /^name\s*of\s*work$/i },
  { field: "companyStatus", pattern: /^status(?:\s|$)/i },
  { field: "sNo", pattern: /^\s*(s\.?\s*no|serial|क्रमांक|क्र\.?\s*सं)/i },
  { field: "otherPromotingAgency", pattern: /if\s*others?|other\s*agency|अन्य\s*प्रवर्तक|specify\s*name/i },
  { field: "promotingAgency", pattern: /promoting\s*agency|प्रवर्तक\s*(संस्था|एजेंसी)|^implementing\s*agency/i },
  { field: "turnoverGrowthPercent", pattern: /growth|वृद्धि/i },
  { field: "netProfitLossFY3", pattern: /net\s*profit|शुद्ध\s*लाभ|profit.*loss/i },
  { field: "turnoverFY1", pattern: /turnover.*fy1|कारोबार.*1/i },
  { field: "turnoverFY2", pattern: /turnover.*fy2|कारोबार.*2/i },
  { field: "turnoverFY3", pattern: /turnover.*fy3|कारोबार.*3/i },
  { field: "hasProcessingFacility", pattern: /processing\s*facility|प्रसंस्करण\s*सुविधा/i },
  { field: "willingForContractFarming", pattern: /willing\s*for\s*pilot|contract\s*farming|पायलट\s*परियोजना|अनुबंध\s*खेती/i },
  { field: "womenMembers", pattern: /women\s*members|महिला\s*सदस्यों/i },
  { field: "members", pattern: /no\.?\s*of\s*members|total\s*members|कुल\s*सदस्यों/i },
  { field: "fpoAddress", pattern: /address\s*of\s*fpo|पूर्ण\s*पता|स्थायी\s*पता|fpo\s*address|add\s*pin/i },
  { field: "legalForm", pattern: /legal\s*form|विधिक\s*स्वरूप|cooperative\s*society/i },
  { field: "fpoName", pattern: /fpo\s*name|कृषक\s*उत्पादक\s*संगठन\s*का\s*नाम|name\s*of\s*fpo|^organization/i },
  { field: "district", pattern: /^\s*(district|ज़िला|जिला)/i },
  { field: "block", pattern: /^\s*(block|विकासखंड|विकासखण्ड|तहसील|tehsil)/i },
  { field: "village", pattern: /^\s*(village|ग्राम|गांव)/i },
  { field: "registrationNumber", pattern: /registration\s*no|cin\s*no|cin\s*क्रमांक|पंजीयन\s*क्रमांक|^cin$/i },
  { field: "registrationDate", pattern: /registration\s*date|registeration\s*date|पंजीयन\s*दिनांक|date\s*of\s*incorporation/i },
  { field: "fundName", pattern: /name\s*of\s*fund|निधि|फंड\s*का\s*नाम/i },
  { field: "resourceInstitution", pattern: /resource\s*institution|संसाधन\s*संस्था/i },
  { field: "cbboName", pattern: /name\s*of\s*cbbo|cbbo.*popi\s*\(?का|cbbo\s*name/i },
  { field: "cbboContact", pattern: /cbbo.*contact|cbbo.*mobile|cbbo.*phone/i },
  { field: "emailId", pattern: /email|ई-?मेल/i },
  { field: "ceoName", pattern: /ceo\s*name|मुख्य\s*कार्यपालन\s*अधिकारी\s*का\s*नाम/i },
  { field: "ceoContact", pattern: /ceo\s*contact|मुख्य\s*कार्यपालन.*संपर्क/i },
  { field: "alternativeContact", pattern: /alternative\s*contact|alternate\s*contact|वैकल्पिक\s*संपर्क/i },
  { field: "licenses", pattern: /licenses|लाइसेंस|अनुज्ञप्तियाँ/i },
  { field: "cropName", pattern: /^crop$|crop\s*name|फसल\s*का\s*नाम/i },
  { field: "availableQuantityForSale", pattern: /available\s*quana?tity|विक्रय\s*हेतु\s*उपलब्ध|quantity\s*for\s*sale/i },
  { field: "brandName", pattern: /brand\s*name|ब्रांड\s*का\s*नाम/i },
  { field: "workingProductName", pattern: /working\s*product|कार्यरत\s*उत्पाद/i },
  { field: "produceQuantity", pattern: /produce\s*quantity|उत्पादित\s*मात्रा|production\s*volume/i },
  { field: "latitude", pattern: /gps\s*lat$|gps\s*latitude|जीपीएस\s*अक्षांश|^latitude$/i },
  { field: "longitude", pattern: /gps\s*long$|gps\s*longitude|जीपीएस\s*देशांतर|^longitude$/i },
  { field: "mainMarkets", pattern: /main\s*markets|प्रमुख\s*बाजार|प्रमुख\s*बाज़ार/i },
  { field: "remarks", pattern: /remarks|टिप्पणी/i },
]

const APU_FIELD_PATTERNS: { field: string; pattern: RegExp }[] = [
  { field: "sourceSerialNo", pattern: /^serial\s*(?:no\.?|number)$/i },
  { field: "sourceBlock", pattern: /^block(?:\s*\/\s*tehsil)?$/i },
  { field: "sourceVillage", pattern: /^village(?:\s*\/\s*locality)?$/i },
  { field: "sourceRegistrationDate", pattern: /^reg(?:istration|isteration)\s*date$/i },
  { field: "sourceAlternativeContact", pattern: /^alternative\s*contact\s*(?:person|no\.?|number)?$/i },
  { field: "produceQuantityUnit", pattern: /annual[\s_]*production[\s_]*quantity[\s_]*unit/i },
  { field: "processingCapacityUnit", pattern: /processing[\s_]*capacity[\s_]*unit/i },
  { field: "procurementQuantityUnit", pattern: /procurement[\s_]*quantity[\s_]*unit/i },
  { field: "rawMaterialRequirementsUnit", pattern: /raw[\s_]*material[\s_]*requirements?[\s_]*unit/i },
  { field: "apuName", pattern: /agro\s*processing\s*unit\s*name|\bapu\s*name\b|\bname\s*of\s*(?:the\s*)?(?:apu|agro\s*processing\s*unit)\b|\bunit\s*name\b|\borganization\b/i },
  { field: "state", pattern: /^state/i },
  { field: "district", pattern: /district|ज़िला|जिला/i },
  { field: "legalForm", pattern: /ownership\s*type|legal\s*form/i },
  { field: "registrationNumber", pattern: /registration\s*(?:no|number)|cin\s*no/i },
  { field: "address", pattern: /address|location/i },
  { field: "pincode", pattern: /pin\s*code|pincode|postal\s*code/i },
  { field: "ceoName", pattern: /contact\s*person(?:'s)?\s*name|ceo\s*name/i },
  { field: "officer", pattern: /^position\b|^officer\b/i },
  { field: "contactNumber", pattern: /^(?!.*alternative).*contact\s*no\.?$|^contact\s*number$/i },
  { field: "emailAddress", pattern: /^email(?:\s*id|\s*address)?$/i },
  { field: "members", pattern: /no\.?\s*of\s*members|number\s*of\s*members/i },
  { field: "womenMembers", pattern: /women\s*members|female\s*members/i },
  { field: "commodities", pattern: /products?\s*being\s*produced|products?\s*produced/i },
  { field: "majorCrops", pattern: /^raw\s*material\s*\(\s*mou\s*\)$/i },
  // Industry lifecycle and project status are source classifications, not the
  // Active/Inactive company status accepted by the API; keep them in sourceData.
  { field: "companyStatus", pattern: /^company\s*status$/i },
  { field: "industryType", pattern: /^product\s*category$|^industry\s*classification$/i },
  { field: "majorCrops", pattern: /^major\s*crops?$|^crops?$/i },
  { field: "produceQuantity", pattern: /annual\s*production\s*quantity|produce\s*quantity/i },
  { field: "rawMaterialRequirements", pattern: /yearly\s*need.*raw\s*material|raw\s*material\s*requirements?/i },
  { field: "cgProcurementQuantity", pattern: /raw\s*material\s*procur+ed\s*from\s*c\.?g\.?/i },
  { field: "outsideProcurementQuantity", pattern: /raw\s*material\s*procur+ed\s*from\s*outside(?!.*name)/i },
  { field: "processingCapacity", pattern: /production\s*capacity|processing\s*capacity/i },
  { field: "activityOrProductFocus", pattern: /^apu\s*category$|activity\s*or\s*product\s*focus/i },
  { field: "otherBusinessActivities", pattern: /raw\s*material\s*procur+ed\s*from\s*outside.*state\s*\(?name/i },
  { field: "turnover", pattern: /^turnover$/i },
  { field: "authorizedCapital", pattern: /^authorized\s*capital$/i },
  { field: "paidUpCapital", pattern: /^paid.?up\s*capital$/i },
  { field: "totalLandCoverage", pattern: /^total\s*land\s*coverage$/i },
  { field: "contactDetails", pattern: /^contact\s*details$/i },
  { field: "lifecycle", pattern: /^(status|lifecycle|company[\s_]*status)$/i },
  { field: "procurementQuantity", pattern: /^procurement\s*quantity$/i },
  { field: "latitude", pattern: /latitude|अक्षांश/i },
  { field: "longitude", pattern: /longitude|देशांतर/i },
  { field: "officer", pattern: /officer/i },
  { field: "phone", pattern: /phone|mobile/i },
  { field: "remarks", pattern: /^remarks$/i },
]

export function autoMapColumns(headers: string[], type: "fpo" | "apu"): ColumnMapping[] {
  const patterns = type === "fpo" ? FPO_FIELD_PATTERNS : APU_FIELD_PATTERNS
  const usedFields = new Set<string>()

  return headers.map((header, idx) => {
    const raw = header.trim().replace(/_/g, " ")
    let matchedField = ""

    const sourceColumn = type === "apu"
      ? APU_SOURCE_COLUMNS.find((column) => column.trim().replace(/\s+/g, " ").toLocaleLowerCase() === raw.replace(/\s+/g, " ").toLocaleLowerCase())
      : undefined
    if (sourceColumn) matchedField = `source:${sourceColumn}`

    // 1. Try matching with specific regex patterns
    if (!matchedField) {
      for (const { field, pattern } of patterns) {
        if (!usedFields.has(field) && pattern.test(raw)) {
          matchedField = field
          break
        }
      }
    }

    // APUs retain extra workbook fields as source data so their values remain
    // available on the detail page even when there is no dedicated DB column.
    if (!matchedField && type === "apu") matchedField = "sourceData"

    if (matchedField && matchedField !== "sourceData" && !matchedField.startsWith("source:")) {
      usedFields.add(matchedField)
    }

    return {
      sourceColumn: header,
      targetField: matchedField,
      matched: matchedField !== "",
    }
  })
}

// ── Validate an FPO Row against the 38-column specification ─────────
export function validateFPORow(data: Record<string, string>): ValidationError[] {
  const errors: ValidationError[] = []

  // Mandatory fields
  if (!data.fpoName?.trim()) {
    errors.push({ field: "fpoName", message: "FPO Name is required", severity: "error" })
  }
  if (!data.district?.trim()) {
    errors.push({ field: "district", message: "District is required", severity: "error" })
  }
  if (!data.block?.trim()) {
    errors.push({ field: "block", message: "Block is missing; retained for review", severity: "warning" })
  }

  // GPS coordinates validation
  if (data.latitude) {
    const lat = parseFloat(data.latitude)
    if (isNaN(lat) || lat < -90 || lat > 90) {
      errors.push({ field: "latitude", message: "Latitude must be a valid number between -90 and 90", severity: "warning" })
    } else if (lat < 17 || lat > 26) {
      errors.push({ field: "latitude", message: "Latitude appears outside central India (approx 17°N to 26°N)", severity: "warning" })
    }
  } else {
    errors.push({ field: "latitude", message: "GPS Latitude recommended for map plotting", severity: "warning" })
  }

  if (data.longitude) {
    const lng = parseFloat(data.longitude)
    if (isNaN(lng) || lng < -180 || lng > 180) {
      errors.push({ field: "longitude", message: "Longitude must be a valid number between -180 and 180", severity: "warning" })
    } else if (lng < 79 || lng > 86) {
      errors.push({ field: "longitude", message: "Longitude appears outside central India (approx 79°E to 86°E)", severity: "warning" })
    }
  } else {
    errors.push({ field: "longitude", message: "GPS Longitude recommended for map plotting", severity: "warning" })
  }

  // Members validation: Women members cannot exceed total members
  const totalMem = parseOptionalCount(data.members)
  const womenMem = parseOptionalCount(data.womenMembers)

  if (Number.isNaN(totalMem)) errors.push({ field: "members", message: "Member count must be a whole non-negative number", severity: "warning" })
  if (Number.isNaN(womenMem)) errors.push({ field: "womenMembers", message: "Women member count must be a whole non-negative number", severity: "warning" })

  if (totalMem !== undefined && womenMem !== undefined && !Number.isNaN(totalMem) && !Number.isNaN(womenMem) && womenMem > totalMem) {
    errors.push({
      field: "womenMembers",
      message: `Women members (${womenMem}) cannot exceed total members (${totalMem})`,
      severity: "warning",
    })
  }

  // Email format check
  if (data.emailId && data.emailId.trim()) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!emailRegex.test(data.emailId.trim())) {
      errors.push({ field: "emailId", message: "Invalid email format", severity: "warning" })
    }
  }

  // Registration Date
  if (data.registrationDate && !/^(n\/a|na|-)$/i.test(data.registrationDate.trim())) {
    const parsedDate = Date.parse(data.registrationDate.trim())
    if (isNaN(parsedDate)) {
      errors.push({ field: "registrationDate", message: "Invalid date format. Use YYYY-MM-DD or DD/MM/YYYY", severity: "warning" })
    }
  }

  return errors
}

export function validateAPURow(data: Record<string, string>): ValidationError[] {
  const errors: ValidationError[] = []

  if (!data.apuName?.trim()) {
    errors.push({ field: "apuName", message: "APU Name is required", severity: "error" })
  }
  if (!data.district?.trim()) {
    errors.push({ field: "district", message: "District is required", severity: "error" })
  }
  if (data.latitude) {
    const lat = parseFloat(data.latitude)
    if (isNaN(lat) || lat < -90 || lat > 90) {
      errors.push({ field: "latitude", message: "Latitude must be between -90 and 90", severity: "error" })
    }
  }
  if (data.longitude) {
    const lng = parseFloat(data.longitude)
    if (isNaN(lng) || lng < -180 || lng > 180) {
      errors.push({ field: "longitude", message: "Longitude must be between -180 and 180", severity: "error" })
    }
  }

  return errors
}

// ── Data Cleaning Helpers ──────────────────────────────────────────
export function cleanPhoneNumber(raw?: string | null): string | undefined {
  if (!raw) return undefined
  let s = String(raw).trim()
  if (!s || s.toLowerCase() === "n/a" || s.toLowerCase() === "na" || s === "-") return undefined
  // Strip trailing .00 from Excel float exports
  s = s.replace(/\.00+$/, "")
  // Handle scientific notation e.g. 9.926165e+09
  if (/^\d+\.?\d*e\+\d+$/i.test(s)) {
    s = String(Math.round(Number(s)))
  }
  // If multiline cell like "Rajesh Gupta\n9406125101"
  if (s.includes("\n")) {
    const lines = s.split("\n").map((l) => l.trim()).filter(Boolean)
    const phone = lines.find((l) => /\d{10}/.test(l))
    const name = lines.find((l) => !/\d{10}/.test(l))
    return name && phone ? `${name} (${phone})` : (phone || s.replace(/\n/g, ", "))
  }
  return s.trim() || undefined
}

function normalizeYesNo(raw?: string): string | undefined {
  const value = raw?.trim()
  if (!value) return "N/A"
  if (/^(yes|y|true|1)$/i.test(value)) return "Yes"
  if (/^(no|n|false|0)$/i.test(value)) return "No"
  return value
}

function parseOptionalCount(raw?: string): number | undefined {
  const value = raw?.trim() || ""
  if (!value || /^(n\/a|na|-)$/i.test(value)) return undefined
  const count = Number(value.replace(/,/g, ""))
  return Number.isSafeInteger(count) && count >= 0 && count <= 2147483647 ? count : NaN
}

export function cleanDate(raw?: string | null): string {
  if (!raw) return ""
  const s = String(raw).trim()
  if (!s || s.toLowerCase() === "n/a" || s.toLowerCase() === "na" || s === "-") return ""
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const parsed = Date.parse(s)
  if (!isNaN(parsed)) {
    const d = new Date(parsed)
    return d.toISOString().slice(0, 10)
  }
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/)
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`
  }
  return s
}

export function cleanDistrictAndBlock(district?: string, block?: string): { district: string; block: string } {
  let d = (district || "").trim()
  let b = (block || "").trim()
  // Check if district contains "(...)" e.g. "Magarload (Dhamtari)"
  const match = d.match(/^([^(]+)\(([^)]+)\)$/)
  if (match) {
    d = match[2].trim()
    if (!b) b = match[1].trim()
  }
  return { district: d, block: b }
}

// ── Check duplicates by Registration Number / CIN or FPO Name ──────
export function fpoImportKey(row: Record<string, unknown>, fallback = ""): string {
  return fpoIdentityKey(row, fallback)
}

export function detectDuplicatesFPO(
  rows: Record<string, string>[],
  existing: FPORecord[]
): { isDuplicate: boolean; duplicateOf?: string; matchedId?: string; isMultiCropVariation?: boolean }[] {
  const seenInBatch = new Map<string, string>()

  return rows.map((row) => {
    const batchKey = fpoImportKey(row)
    const existingMatch = existing.find((f) => fpoImportKey(f as unknown as Record<string, unknown>) === batchKey)

    if (existingMatch) {
      return {
        isDuplicate: true,
        duplicateOf: existingMatch.fpoName,
        matchedId: existingMatch.id,
        isMultiCropVariation: false,
      }
    }

    // 2. Check if already seen earlier in this upload batch (multi-crop row)
    if (batchKey && seenInBatch.has(batchKey)) {
      const priorName = seenInBatch.get(batchKey)!
      return {
        isDuplicate: true,
        duplicateOf: priorName,
        isMultiCropVariation: true,
      }
    }

    if (batchKey) {
      seenInBatch.set(batchKey, row.fpoName || "FPO")
    }

    return { isDuplicate: false, isMultiCropVariation: false }
  })
}

export function detectDuplicatesAPU(
  rows: Record<string, string>[],
  existing: APURecord[]
): { isDuplicate: boolean; duplicateOf?: string; matchedId?: string; isMultiCropVariation?: boolean }[] {
  return rows.map((row) => {
    const name = (row.apuName || "").toLowerCase().trim()
    const registration = String(row.registrationNumber || row.cin || "").trim().toLocaleLowerCase()
    const sourceData = (() => { try { return JSON.parse(String(row.sourceData || "{}")) as Record<string, unknown> } catch { return {} } })()
    const sourceFile = String(sourceData["Source File"] || "").trim().toLocaleLowerCase()
    const sourceRow = String(sourceData["Source Row No."] || "").trim().toLocaleLowerCase()

    const existingMatch = existing.find((a) => {
      const existingSource = typeof a.sourceData === "string" ? (() => { try { return JSON.parse(a.sourceData) as Record<string, unknown> } catch { return {} } })() : a.sourceData || {}
      if (registration && String(a.registrationNumber || a.cin || "").trim().toLocaleLowerCase() === registration) return true
      if (sourceFile && sourceRow && String(existingSource["Source File"] || "").trim().toLocaleLowerCase() === sourceFile && String(existingSource["Source Row No."] || "").trim().toLocaleLowerCase() === sourceRow) return true
      if (name && a.apuName.toLowerCase().trim() === name && a.district.toLowerCase().trim() === (row.district || "").toLowerCase().trim()) return true
      return false
    })

    if (existingMatch) {
      return { isDuplicate: true, duplicateOf: existingMatch.apuName, matchedId: existingMatch.id, isMultiCropVariation: false }
    }

    return { isDuplicate: false, isMultiCropVariation: false }
  })
}

// ── Process upload data into validated rows ─────────────────────────
export function processUploadData(
  rawRows: string[][],
  columnMappings: ColumnMapping[],
  type: "fpo" | "apu",
  existingFPOs: FPORecord[],
  existingAPUs: APURecord[]
): BulkUploadRow[] {
  const mappingIssues = type === "fpo" ? validateFPOColumnMappings(columnMappings) : []
  const apuWarnings: ValidationError[][] = rawRows.map(() => [])
  const massUnitFromHeader = (header: string) => {
    const match = header.match(/\((?:in\s+)?(kg|kgs|g|gm|gms|grams?|tonnes?|tons?|mt|quintals?|qtls?|qntls?)\)\s*$/i)
    if (!match) return ""
    const unit = match[1].toLowerCase()
    return /^qntls?$/.test(unit) || /^qtl?s?$/.test(unit) ? "quintal" : unit
  }
  const simpleMass = (value: string, unit = "") => {
    const match = value.trim().match(/^((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)\s*([a-z]+)?$/i)
    if (!match) return null
    const embeddedUnit = (match[2] || "").toLowerCase()
    const resolvedUnit = embeddedUnit || unit.toLowerCase()
    const factors: Record<string, number> = { kg: 1, kgs: 1, g: 0.001, gm: 0.001, gms: 0.001, gram: 0.001, grams: 0.001, quintal: 100, quintals: 100, qtl: 100, qtls: 100, qntl: 100, qnt: 100, tonne: 1000, tonnes: 1000, ton: 1000, tons: 1000, mt: 1000 }
    if (embeddedUnit && unit && factors[embeddedUnit] !== factors[unit.toLowerCase()]) return null
    if (resolvedUnit && factors[resolvedUnit] === undefined) return null
    return { value: Number(match[1].replace(/,/g, "")), unit: resolvedUnit, kg: resolvedUnit ? Number(match[1].replace(/,/g, "")) * factors[resolvedUnit] : null }
  }
  const isWorkbookMissing = (value: string) => /^(?:n\/?a|na|not available|none|null|[-—–_]*)$/i.test(value.trim())
  const mappedRows: Record<string, string>[] = rawRows.map((row, rowIndex) => {
    const mapped: Record<string, string> = {}
    const sourceData: Record<string, string> = {}
    columnMappings.forEach((cm, colIdx) => {
      if (type === "apu" && row[colIdx] !== undefined) sourceData[cm.sourceColumn] = row[colIdx]
      if (cm.targetField && row[colIdx] !== undefined) {
        if (type === "apu" && (cm.targetField === "sourceData" || cm.targetField.startsWith("source"))) {
          const relevantField = APU_FIELD_PATTERNS.find(({ field, pattern }) => !field.startsWith("source") && pattern.test(cm.sourceColumn.trim()))?.field
          const isRawMaterialMou = /^raw\s*material\s*\(\s*mou\s*\)$/i.test(cm.sourceColumn.trim())
          if (relevantField && (mapped[relevantField] === undefined || (relevantField === "majorCrops" && isRawMaterialMou))) {
            mapped[relevantField] = row[colIdx]
            const sourceUnit = massUnitFromHeader(cm.sourceColumn)
            if (sourceUnit) mapped[`${relevantField}Unit`] = sourceUnit
          }
          if (/^quantity\s*unit$/i.test(cm.sourceColumn.trim())) {
            mapped.produceQuantityUnit = row[colIdx]
            mapped.processingCapacityUnit = row[colIdx]
          }
        } else {
          mapped[cm.targetField] = row[colIdx]
        }
        if (["processingCapacity", "procurementQuantity", "rawMaterialRequirements", "produceQuantity", "cgProcurementQuantity", "outsideProcurementQuantity"].includes(cm.targetField)) {
          const unit = massUnitFromHeader(cm.sourceColumn)
          if (unit) mapped[`${cm.targetField}Unit`] = unit
        }
      }
    })
    if (Object.keys(sourceData).length) mapped.sourceData = JSON.stringify(sourceData)
    Object.keys(mapped).forEach((field) => {
      if (isWorkbookMissing(mapped[field])) mapped[field] = ""
    })
    if (type === "apu") {
      const preserved: string[] = []
      const preserve = (label: string, value: string) => {
        if (value && !isWorkbookMissing(value)) preserved.push(`${label}: ${JSON.stringify(value)}`)
      }
      columnMappings.forEach((mapping, columnIndex) => {
        const value = String(row[columnIndex] ?? "").trim()
        if (!mapping.targetField) preserve(mapping.sourceColumn, value)
      })

      const cg = simpleMass(mapped.cgProcurementQuantity || "", mapped.cgProcurementQuantityUnit || "")
      const outside = simpleMass(mapped.outsideProcurementQuantity || "", mapped.outsideProcurementQuantityUnit || "")
      if (cg || outside) {
        if (cg && outside) {
          const totalKg = cg.kg !== null && outside.kg !== null ? cg.kg + outside.kg : null
          if (totalKg !== null) mapped.procurementQuantity = `${Number(totalKg.toFixed(6))} KG`
          else if (cg.unit === outside.unit) mapped.procurementQuantity = `${cg.value + outside.value} ${cg.unit}`
          else {
            apuWarnings[rowIndex].push({ field: "procurementQuantity", message: "Domestic and outside procurement quantities use incompatible or missing units; both original values were retained in Remarks.", severity: "warning" })
          }
        } else {
          const only = cg || outside!
          mapped.procurementQuantity = only.unit ? `${only.value} ${only.unit}` : String(only.value)
        }
      }
      if (mapped.cgProcurementQuantity || mapped.outsideProcurementQuantity) {
        preserve("Raw Material Procured from C.G.", mapped.cgProcurementQuantity || "")
        preserve("Raw Material Procured from outside C.G.", mapped.outsideProcurementQuantity || "")
      }

      for (const field of ["produceQuantity", "processingCapacity", "procurementQuantity", "rawMaterialRequirements"]) {
        const value = mapped[field]
        if (!value?.trim()) continue
        const unit = mapped[`${field}Unit`] || ""
        if (simpleMass(value, unit)) continue
        const sourceLabels = columnMappings.filter((mapping) => mapping.targetField === field).map((mapping) => mapping.sourceColumn)
        sourceLabels.forEach((label) => preserve(label, value))
        delete mapped[field]
        delete mapped[`${field}Unit`]
        apuWarnings[rowIndex].push({ field, message: "This source value is descriptive, compound, or uses a non-mass unit. It was retained in Remarks and not imported as a KG quantity.", severity: "warning" })
      }

      const currentRemarks = mapped.remarks?.trim()
      if (preserved.length > 0) {
        apuWarnings[rowIndex].push({ field: "remarks", message: `${preserved.length} source detail(s) that do not have a dedicated APU database field were retained in Remarks.`, severity: "warning" })
      }
      mapped.remarks = [...(currentRemarks ? [currentRemarks] : []), ...preserved].filter(Boolean).join("\n")
      // These are workbook-only helper fields; the originals are kept in Remarks.
      delete mapped.cgProcurementQuantity
      delete mapped.cgProcurementQuantityUnit
      delete mapped.outsideProcurementQuantity
      delete mapped.outsideProcurementQuantityUnit
      if (!mapped.latitude || !mapped.longitude) {
        apuWarnings[rowIndex].push({ field: "latitude/longitude", message: "No GPS coordinates were supplied. The best available locality or administrative reference may be shown; road routing requires verified organization GPS.", severity: "warning" })
      }
    }
    return mapped
  })

  const duplicates =
    type === "fpo"
      ? detectDuplicatesFPO(mappedRows, existingFPOs)
      : detectDuplicatesAPU(mappedRows, existingAPUs)

  return mappedRows.map((data, i) => {
    const errors = [
      ...(type === "fpo" ? validateFPORow(data) : validateAPURow(data)),
      ...mappingIssues,
      ...(type === "apu" ? apuWarnings[i] : []),
    ]
    const dup = duplicates[i]
    if (type === "fpo" && dup.matchedId) {
      const existing = existingFPOs.find((record) => record.id === dup.matchedId)
      if (existing) {
        const fields: Array<[keyof FPORecord, string]> = [
          ["cropName", "Crop Name"],
          ["workingProductName", "Working Product Name"],
          ["licenses", "Licenses"],
          ["members", "No. of Members"],
          ["registrationNumber", "Registration Number"],
          ["registrationDate", "Registration Date"],
        ]
        for (const [field, label] of fields) {
          const incoming = String(data[field] ?? "").trim().toLocaleLowerCase()
          const stored = String(existing[field] ?? "").trim().toLocaleLowerCase()
          if (incoming && stored && incoming !== stored) {
            errors.push({
              field,
              message: `${label} differs from the existing record (${existing.fpoName}); verify the source column/value before updating.`,
              severity: "warning",
            })
          }
        }
      }
    }
    const hasError = errors.some((e) => e.severity === "error")

    return {
      rowIndex: i + 2,
      data,
      errors,
      isDuplicate: dup.isDuplicate,
      duplicateOf: dup.duplicateOf,
      isMultiCropVariation: dup.isMultiCropVariation,
      action: dup.isDuplicate ? "update" : "insert",
      selected: !hasError,
    }
  })
}

function validateFPOColumnMappings(mappings: ColumnMapping[]): ValidationError[] {
  const sourceFieldRules: Array<{ field: string; pattern: RegExp; label: string }> = [
    { field: "fpoName", pattern: /fpo\s*name|name\s*of\s*fpo/i, label: "FPO Name" },
    { field: "registrationNumber", pattern: /registration\s*(no|number)|cin\s*no/i, label: "Registration Number" },
    { field: "registrationDate", pattern: /registeration\s*date|registration\s*date/i, label: "Registration Date" },
    { field: "members", pattern: /no\.?\s*of\s*members|total\s*members/i, label: "No. of Members" },
    { field: "womenMembers", pattern: /women\s*members/i, label: "Women Members" },
    { field: "licenses", pattern: /licen[cs]es/i, label: "Licenses" },
    { field: "cropName", pattern: /crop\s*name/i, label: "Crop Name" },
    { field: "availableQuantityForSale", pattern: /available\s*quan[a]?tity/i, label: "Available Quantity for Sale" },
    { field: "brandName", pattern: /brand\s*name/i, label: "Brand Name" },
    { field: "workingProductName", pattern: /working\s*product\s*name/i, label: "Working Product Name" },
    { field: "produceQuantity", pattern: /produce\s*quantity/i, label: "Produce Quantity" },
  ]
  const issues: ValidationError[] = []

  for (const mapping of mappings) {
    const rule = sourceFieldRules.find(({ pattern }) => pattern.test(mapping.sourceColumn))
    if (rule && mapping.targetField !== rule.field) {
      issues.push({
        field: mapping.sourceColumn,
        message: `Source column “${mapping.sourceColumn}” must map to ${rule.field} (${rule.label}).`,
        severity: "error",
      })
    }
  }

  for (const rule of sourceFieldRules) {
    const matches = mappings.filter(({ sourceColumn }) => rule.pattern.test(sourceColumn))
    if (matches.length > 1) {
      issues.push({
        field: rule.field,
        message: `Multiple source columns look like ${rule.label}; review the mapping before import.`,
        severity: "error",
      })
    }
  }

  return issues
}

// ── Convert validated rows to consolidated official FPORecord objects ──
export function rowsToFPORecords(
  rows: BulkUploadRow[]
): Omit<FPORecord, "id" | "createdAt" | "updatedAt" | "createdBy">[] {
  // Consolidate multi-crop rows by unique FPO identifier (registration number or normalized name)
  const fpoGroups = new Map<
    string,
    {
      primaryRow: BulkUploadRow
      crops: string[]
      workingProducts: string[]
      brands: string[]
      allRows: BulkUploadRow[]
    }
  >()

  rows
    .filter((r) => r.selected && !r.errors.some((error) => error.severity === "error"))
    .forEach((r) => {
      const d = r.data
      const key = fpoImportKey(d, `row_${r.rowIndex}`)

      const rawCrop = (d.cropName || "").trim()
      const cropsInRow = rawCrop
        ? rawCrop.split(/[;,/|]/).map((c) => c.trim()).filter(Boolean)
        : []

      const prod = (d.workingProductName || "").trim()
      const brand = (d.brandName || "").trim()

      if (!fpoGroups.has(key)) {
        fpoGroups.set(key, {
          primaryRow: { ...r, data: { ...r.data } },
          crops: [...cropsInRow],
          workingProducts: prod && prod !== "N/A" ? [prod] : [],
          brands: brand && brand !== "N/A" ? [brand] : [],
          allRows: [r],
        })
      } else {
        const group = fpoGroups.get(key)!
        group.allRows.push(r)

        // Merge crops
        cropsInRow.forEach((c) => {
          if (!group.crops.includes(c)) group.crops.push(c)
        })

        // Merge working products
        if (prod && prod !== "N/A" && !group.workingProducts.includes(prod)) {
          group.workingProducts.push(prod)
        }

        // Merge brands
        if (brand && brand !== "N/A" && !group.brands.includes(brand)) {
          group.brands.push(brand)
        }

        // Backfill missing fields from secondary rows
        for (const [k, v] of Object.entries(d)) {
          const curVal = group.primaryRow.data[k]
          if (
            (!curVal || curVal === "N/A" || curVal === "0" || curVal === "-") &&
            v &&
            v !== "N/A" &&
            v !== "0" &&
            v !== "-"
          ) {
            group.primaryRow.data[k] = v
          }
        }
      }
    })

  return Array.from(fpoGroups.values()).map(({ primaryRow, crops, workingProducts, brands, allRows }) => {
    const d = primaryRow.data
    const rawMem = parseOptionalCount(d.members)
    const rawWomenMem = parseOptionalCount(d.womenMembers)

    // Parse yes/no

    // Calculate turnover growth if FY2 and FY3 are provided and not given
    let growth: string | number | undefined = d.turnoverGrowthPercent
    if (!growth && d.turnoverFY2 && d.turnoverFY3) {
      const fy2 = parseFloat(d.turnoverFY2.replace(/[^0-9.-]/g, ""))
      const fy3 = parseFloat(d.turnoverFY3.replace(/[^0-9.-]/g, ""))
      if (!isNaN(fy2) && !isNaN(fy3) && fy2 > 0) {
        growth = `${(((fy3 - fy2) / fy2) * 100).toFixed(1)}%`
      }
    }

    // Clean dates and district/block
    const cleanedDate = cleanDate(d.registrationDate)
    const { district: cleanDist, block: cleanBlk } = cleanDistrictAndBlock(d.district, d.block)

    // Clean contact numbers
    const cleanCeoPhone = cleanPhoneNumber(d.ceoContact)
    const cleanCbboPhone = cleanPhoneNumber(d.cbboContact)
    const cleanAltPhone = cleanPhoneNumber(d.alternativeContact)

    const finalCrops = crops.length > 0
      ? crops
      : (d.cropName || "").split(/[;,/|]/).map((crop) => crop.trim()).filter(Boolean)

    const extractedPin = extractPincode(d.pincode) || extractPincode(d.fpoAddress) || undefined
    let lat: number | null = Number(d.latitude) || null
    let lng: number | null = Number(d.longitude) || null
    let locationSource = "coordinates"
    let locationVerified = false

    // Auto-resolve GPS coordinates via address/PIN/district if missing or 0
    if (!lat || !lng || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      const resolved = resolveMarkerCoordinates({
        x: lng,
        y: lat,
        pincode: extractedPin,
        address: d.fpoAddress,
        village: d.village,
        block: cleanBlk,
        district: cleanDist,
        state: d.stateName || "Chhattisgarh",
      })
      lat = resolved.lat
      lng = resolved.lng
      locationSource = resolved.source
      locationVerified = resolved.verified
    }

    return {
      // 38 Authoritative CSV Fields
      importSourceData: { ...d, sourceRowsJson: JSON.stringify(allRows.map(row => row.data)) },
      sNo: d.sNo || undefined,
      district: cleanDist,
      block: cleanBlk,
      village: d.village || "",
      fpoName: d.fpoName?.trim() || "",
      legalForm: d.legalForm || "",
      registrationNumber: d.registrationNumber || "",
      registrationDate: cleanedDate || d.registrationDate || "",
      fpoAddress: d.fpoAddress || "",
      promotingAgency: d.promotingAgency || "",
      otherPromotingAgency: d.otherPromotingAgency || undefined,
      fundName: d.fundName || "",
      resourceInstitution: d.resourceInstitution || "",
      cbboName: d.cbboName || undefined,
      cbboContact: cleanCbboPhone || undefined,
      emailId: d.emailId || undefined,
      ceoName: d.ceoName || undefined,
      ceoContact: cleanCeoPhone || undefined,
      alternativeContact: cleanAltPhone || undefined,
      members: Number.isNaN(rawMem) ? undefined : rawMem,
      womenMembers: Number.isNaN(rawWomenMem) ? undefined : rawWomenMem,
      licenses: d.licenses || undefined,
      cropName: crops.length > 0 ? crops.join(", ") : d.cropName?.trim() || "",
      availableQuantityForSale: d.availableQuantityForSale || undefined,
      brandName: brands.length > 0 ? brands.join(", ") : d.brandName || undefined,
      workingProductName: workingProducts.length > 0 ? workingProducts.join(", ") : d.workingProductName || undefined,
      produceQuantity: d.produceQuantity || undefined,
      latitude: lat,
      longitude: lng,
      locationSource,
      locationVerified,
      hasProcessingFacility: normalizeYesNo(d.hasProcessingFacility),
      willingForContractFarming: normalizeYesNo(d.willingForContractFarming),
      mainMarkets: d.mainMarkets || undefined,
      turnoverFY1: d.turnoverFY1 || undefined,
      turnoverFY2: d.turnoverFY2 || undefined,
      turnoverFY3: d.turnoverFY3 || undefined,
      netProfitLossFY3: d.netProfitLossFY3 || undefined,
      turnoverGrowthPercent: growth || undefined,
      remarks: d.remarks || undefined,
      activityOrProductFocus: d.activityOrProductFocus || undefined,
      companyStatus: d.companyStatus || undefined,

      // System metadata: Imported source is designated as official/imported, NOT sample!
      isSample: false,
      recordSource: "imported",
      stateName: d.stateName || "Chhattisgarh",
      programmeName: d.fundName || "",
      pincode: extractedPin,
      contactDetails: cleanCeoPhone || cleanCbboPhone || cleanAltPhone || d.emailId || "",
      majorCrops: finalCrops,
      verified: false,
      healthScore: undefined,
      lifecycle: undefined,
      availability: undefined,
      officer: d.ceoName || undefined,
      phone: cleanCeoPhone || cleanCbboPhone || undefined,
    }
  })
}

export function rowsToAPURecords(
  rows: BulkUploadRow[]
): Omit<APURecord, "id" | "createdAt" | "updatedAt" | "createdBy">[] {
  return rows
    .filter((r) => r.selected && !r.errors.some((error) => error.severity === "error"))
    .map((r) => {
      const extractedPin = extractPincode(r.data.pincode) || extractPincode(r.data.address) || undefined
      let lat: number | null = parseFloat(r.data.latitude) || null
      let lng: number | null = parseFloat(r.data.longitude) || null
      let locationSource = "coordinates"
      let locationVerified = false

      if (!lat || !lng || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        const resolved = resolveMarkerCoordinates({
          x: lng,
          y: lat,
          pincode: extractedPin,
          address: r.data.address,
          locality: r.data.address?.split(",")[0]?.trim(),
          district: r.data.district,
          state: r.data.state || "Chhattisgarh",
        })
        lat = resolved.lat
        lng = resolved.lng
        locationSource = resolved.source
        locationVerified = resolved.verified
      }

      return {
        apuName: r.data.apuName || "",
        state: r.data.state || "Chhattisgarh",
        district: r.data.district || "",
        address: r.data.address || "",
        contactDetails: r.data.contactDetails || "",
        industryType: r.data.industryType || "Agro Processing",
        majorCrops: (() => {
          try {
            const source = JSON.parse(String(r.data.sourceData || "{}")) as Record<string, string>
            const commodity = source["Raw Material (MoU)"] || r.data.majorCrops || ""
            return [...new Map(String(commodity).split(/[;,/|]/).map((c) => c.trim()).filter(Boolean).map((c) => [normalizeCommodity(c), c] as const)).values()]
          } catch {
          return [...new Map((r.data.majorCrops || "").split(/[;,/|]/).map((c) => c.trim()).filter(Boolean).map((c) => [normalizeCommodity(c), c] as const)).values()]
          }
        })(),
        commodities: [...new Set(String(r.data.commodities || "").split(/[;,/|]/).map((value) => value.trim()).filter(Boolean).map(normalizeCommodity))],
        rawMaterialRequirements: r.data.rawMaterialRequirements || "",
        processingCapacity: r.data.processingCapacity || "",
        procurementQuantity: r.data.procurementQuantity || "",
        latitude: lat,
        longitude: lng,
        locationSource,
        locationVerified,
        pincode: extractedPin,
        verified: false,
        turnover: r.data.turnover || undefined,
        healthScore: r.data.healthScore ? parseInt(r.data.healthScore) : 60,
        lifecycle: r.data.lifecycle || "Active",
        availability: r.data.availability || "Available",
        sourceData: (() => { try { return JSON.parse(String(r.data.sourceData || "{}")) as Record<string, string> } catch { return {} } })(),
        officer: r.data.officer || undefined,
        phone: r.data.phone || undefined,
      }
    })
}

// ── Download helper ─────────────────────────────────────────────────
export function downloadCSV(content: string, filename: string): void {
  // Use UTF-8 BOM so Excel opens Hindi characters properly without garbling
  const blob = new Blob(["\uFEFF" + content], { type: "text/csv;charset=utf-8;" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

// ── Generate 38-column Bilingual Sample Template ────────────────────
export function getBilingualFPOTemplate(): string {
  const titleRow = "FPO Details - District Wise (जिलावार कृषक उत्पादक संगठन (FPO) का विवरण)" + ",".repeat(37)
  const headers = BILINGUAL_FPO_HEADERS.join(",")
  const sampleRow1 = [
    "1",
    "Raipur",
    "Arang",
    "Rasni",
    "Bihan Pragatisheel Mahila FPO",
    "Farmer Producer Company",
    "U01100CT2021PTC011234",
    "2021-06-15",
    '"Main Road Rasni, Arang, Raipur - 493441"',
    "NCDC",
    "",
    "CSS 10,000 FPOs",
    "Madhya Bharat Consortium",
    "MBCFPCL",
    "9425211223",
    "bihan.arang@cgfpo.org",
    "Smt. Sunita Sahu",
    "9826199881",
    "9406088771",
    "1050",
    "780",
    "Seed, Fertilizer & FSSAI",
    "Paddy; Vegetables; Pulses",
    "500000 KG",
    "Bihan Gold",
    "Organic Rice, Cold-pressed Mustard Oil",
    "1200000 KG",
    "21.1952",
    "81.9682",
    "Yes",
    "Yes",
    "Raipur Krishi Mandi, e-NAM",
    "₹45.00 Lakh",
    "₹78.50 Lakh",
    "₹112.00 Lakh",
    "₹14.20 Lakh",
    "42.6%",
    "Active women collective with primary cleaning and sorting line",
  ].map((c) => (c.includes(",") || c.includes('"') ? `"${c.replace(/"/g, '""')}"` : c)).join(",")

  return [titleRow, headers, sampleRow1].join("\n")
}

export function getAPUTemplate(): string {
  return [
    "APU Name,State,District,Address,Contact Details,Industry Type,Major Crops,Raw Material Requirements,Processing Capacity,Procurement Quantity,Latitude,Longitude",
    '"Bilaspur Grain Processing Centre",Chhattisgarh,Bilaspur,"Industrial Area Phase-II, Bilaspur",+91-9425200000,"Rice Milling","Paddy; Maize","Paddy, Maize","500000 KG","400000 KG",22.0835,82.1473',
  ].join("\n")
}

// ── Export Error Report ─────────────────────────────────────────────
export function exportErrorReport(rows: BulkUploadRow[]): string {
  const invalidRows = rows.filter((r) => r.errors.length > 0)
  const headers = ["Row Number", "FPO Name", "District", "Error Field", "Severity", "Error Message"]
  const dataLines = invalidRows.flatMap((r) =>
    r.errors.map((err) => [
      String(r.rowIndex),
      `"${(r.data.fpoName || "").replace(/"/g, '""')}"`,
      `"${(r.data.district || "").replace(/"/g, '""')}"`,
      `"${err.field}"`,
      `"${err.severity.toUpperCase()}"`,
      `"${err.message.replace(/"/g, '""')}"`,
    ].join(","))
  )

  return [headers.join(","), ...dataLines].join("\n")
}
