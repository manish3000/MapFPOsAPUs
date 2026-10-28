// ── CSV/Excel Parser & Validator ─────────────────────────────────────
// Authoritative 38-column bilingual parser, Excel/CSV importer, validator,
// duplicate detector, and bilingual exporter.

import type { BulkUploadRow, ColumnMapping, ValidationError, FPORecord, APURecord } from "./adminTypes"
import * as XLSX from "xlsx"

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
] as const

// ── Parse CSV text ──────────────────────────────────────────────────
export function parseCSV(text: string): { headers: string[]; rows: string[][] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0)
  if (lines.length === 0) return { headers: [], rows: [] }

  const parseLine = (line: string): string[] => {
    const result: string[] = []
    let current = ""
    let inQuotes = false

    for (let i = 0; i < line.length; i++) {
      const char = line[i]
      if (char === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"'
          i++
        } else {
          inQuotes = !inQuotes
        }
      } else if (char === "," && !inQuotes) {
        result.push(current.trim())
        current = ""
      } else {
        current += char
      }
    }
    result.push(current.trim())
    return result
  }

  // Check if Line 0 is a Title Row (e.g. "FPO Details - District Wise ...")
  let startIndex = 0
  const firstParsed = parseLine(lines[0])
  const nonEmpties = firstParsed.filter((c) => c.length > 0)

  if (
    lines.length > 1 &&
    (nonEmpties.length <= 2 || lines[0].toLowerCase().startsWith("fpo details - district wise"))
  ) {
    startIndex = 1
  }

  const headers = parseLine(lines[startIndex])
  const rows = lines.slice(startIndex + 1).map(parseLine).filter((r) => r.some((c) => c.trim().length > 0))
  return { headers, rows }
}

// ── Parse Excel (.xlsx / .xls) or CSV ──────────────────────────────
export async function parseFile(file: File): Promise<{ headers: string[]; rows: string[][] }> {
  const isExcel = file.name.endsWith(".xlsx") || file.name.endsWith(".xls")

  if (isExcel) {
    const arrayBuffer = await file.arrayBuffer()
    const workbook = XLSX.read(arrayBuffer, { type: "array" })
    const sheetName = workbook.SheetNames[0]
    const sheet = workbook.Sheets[sheetName]
    const rawData: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" })

    if (rawData.length === 0) return { headers: [], rows: [] }

    let headerIdx = 0
    // Check if row 0 is a title row
    const nonEmpties = rawData[0].filter((c: any) => String(c).trim().length > 0)
    if (rawData.length > 1 && (nonEmpties.length <= 2 || String(rawData[0][0]).toLowerCase().includes("fpo details"))) {
      headerIdx = 1
    }

    const headers = (rawData[headerIdx] || []).map((c: any) => String(c).trim())
    const rows = rawData
      .slice(headerIdx + 1)
      .map((r: any[]) => r.map((c: any) => String(c !== undefined && c !== null ? c : "").trim()))
      .filter((r: string[]) => r.some((c) => c.length > 0))

    return { headers, rows }
  } else {
    const text = await file.text()
    return parseCSV(text)
  }
}

// ── Comprehensive Aliases for 38 Columns ───────────────────────────
const FPO_FIELD_ALIASES: Record<string, string[]> = {
  sNo: ["s no", "s. no", "s.no", "serial", "sr no", "cr no", "क्र.सं", "क्र सं", "क्रमांक"],
  district: ["district", "जिला", "ज़िला", "dist", "district name"],
  block: ["block", "विकासखंड", "विकासखण्ड", "tehsil", "taluk", "block name"],
  village: ["village", "ग्राम", "गांव", "village name", "gram"],
  fpoName: ["fpo name", "fpo", "कृषक उत्पादक संगठन का नाम", "संगठन का नाम", "fpo_name", "organization", "name of fpo"],
  legalForm: ["legal form", "विधिक स्वरूप", "legal form of fpo", "cooperative society", "registered company", "entity type"],
  registrationNumber: ["registration no", "cin no", "cin", "पंजीयन", "cin क्रमांक", "reg no", "registration number", "cin number"],
  registrationDate: ["registeration date", "registration date", "पंजीयन दिनांक", "reg date", "date of incorporation", "inc date"],
  fpoAddress: ["address of fpo", "address", "पता", "add pin-code", "fpo address", "स्थायी पता"],
  promotingAgency: ["promoting agency", "प्रवर्तक एजेंसी", "ia name", "implementing agency", "agency name"],
  otherPromotingAgency: ["if others promoting agency", "specify name", "अन्य प्रवर्तक एजेंसी", "other agency"],
  fundName: ["name of fund", "fund", "निधि", "फंड", "name of fund"],
  resourceInstitution: ["name of resource institution", "resource institution", "संसाधन संस्थान", "ri"],
  cbboName: ["name of cbbo/popi", "cbbo name", "cbbo", "popi", "cbbo/popi name"],
  cbboContact: ["cbbo/popi contact", "cbbo contact", "cbbo phone", "cbbo mobile", "संपर्क क्रमांक"],
  emailId: ["email id", "email", "ई-मेल", "ईमेल", "email address"],
  ceoName: ["ceo name", "मुख्य कार्यपालन अधिकारी", "ceo", "officer"],
  ceoContact: ["ceo contact", "ceo contact no", "ceo phone", "ceo mobile", "कार्यपालन अधिकारी का संपर्क"],
  alternativeContact: ["alternative contact", "वैकल्पिक संपर्क", "alt contact", "alt phone", "alternate contact no"],
  members: ["no. of members", "total members", "सदस्यों की संख्या", "members", "farmers", "total farmer members"],
  womenMembers: ["women members", "महिला सदस्यों की संख्या", "महिला सदस्य", "female members"],
  licenses: ["licenses", "लाइसेंस", "licence", "certifications", "licenses details"],
  cropName: ["crop name", "crop", "crops", "फसल का नाम", "major crops", "commodities"],
  availableQuantityForSale: ["available quanatity for sale", "available quantity for sale", "विक्रय योग्य उपलब्ध मात्रा", "sale purpose", "quantity for sale"],
  brandName: ["brand name", "ब्रांड का नाम", "brand", "ब्रांड"],
  workingProductName: ["working product name", "products name", "कार्यरत उत्पाद", "working product", "product name"],
  produceQuantity: ["produce quantity", "उत्पादित मात्रा", "production volume", "total produce"],
  latitude: ["gps latitude", "latitude", "अक्षांश", "lat", "y"],
  longitude: ["gps longitude", "longitude", "देशांतर", "lng", "lon", "x"],
  hasProcessingFacility: ["processing facility", "प्रसंस्करण सुविधा", "processing facility (y/n)", "processing"],
  willingForContractFarming: ["willing for pilot", "contract farming", "पायलट परियोजना", "अनुबंध खेती", "pilot farming", "willingness"],
  mainMarkets: ["main markets", "प्रमुख बाज़ार", "markets", "target markets", "mandi"],
  turnoverFY1: ["annual turnover fy1", "turnover fy1", "fy1", "वित्तीय वर्ष 1", "turnover 1"],
  turnoverFY2: ["annual turnover fy2", "turnover fy2", "fy2", "वित्तीय वर्ष 2", "turnover 2"],
  turnoverFY3: ["annual turnover fy3", "turnover fy3", "fy3", "वित्तीय वर्ष 3", "turnover 3", "last year turnover"],
  netProfitLossFY3: ["net profit/loss fy3", "profit/loss fy3", "शुद्ध लाभ", "net profit", "profit loss"],
  turnoverGrowthPercent: ["turnover growth fy2", "turnover growth", "टर्नओवर वृद्धि", "growth (%)", "growth percent"],
  remarks: ["remarks", "टिप्पणी", "remark", "notes", "comments"],
}

const APU_FIELD_ALIASES: Record<string, string[]> = {
  apuName: ["apu name", "apu", "name", "apuname", "apu_name", "organization", "processing unit name"],
  state: ["state", "state name", "statename", "state_name"],
  district: ["district", "district name", "districtname", "dist", "ज़िला"],
  address: ["address", "apu address", "apu_address", "location", "full address"],
  contactDetails: ["contact", "contact details", "contact_details", "contactdetails", "email", "phone"],
  industryType: ["industry", "industry type", "industrytype", "industry_type", "type"],
  majorCrops: ["crops", "major crops", "majorcrops", "major_crops", "crop"],
  rawMaterialRequirements: ["raw material", "raw materials", "raw_material_requirements", "rawmaterial"],
  processingCapacity: ["capacity", "processing capacity", "processing_capacity", "processingcapacity"],
  procurementQuantity: ["procurement", "procurement quantity", "procurement_quantity", "procurementquantity"],
  latitude: ["latitude", "lat", "y", "gps latitude", "अक्षांश"],
  longitude: ["longitude", "lng", "lon", "x", "gps longitude", "देशांतर"],
}

export function autoMapColumns(headers: string[], type: "fpo" | "apu"): ColumnMapping[] {
  const aliases = type === "fpo" ? FPO_FIELD_ALIASES : APU_FIELD_ALIASES

  return headers.map((header) => {
    const raw = header.toLowerCase().trim()
    let matchedField = ""

    // Strip out parenthesis or brackets for normalized matching
    const stripped = raw.replace(/[()\[\]?]/g, " ").replace(/\s+/g, " ").trim()

    for (const [field, fieldAliases] of Object.entries(aliases)) {
      if (
        fieldAliases.some((alias) => {
          const a = alias.toLowerCase().trim()
          return raw === a || raw.includes(a) || stripped === a || stripped.includes(a)
        })
      ) {
        matchedField = field
        break
      }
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

  // GPS coordinates validation
  if (data.latitude) {
    const lat = parseFloat(data.latitude)
    if (isNaN(lat) || lat < -90 || lat > 90) {
      errors.push({ field: "latitude", message: "Latitude must be a valid number between -90 and 90", severity: "error" })
    } else if (lat < 17 || lat > 26) {
      errors.push({ field: "latitude", message: "Latitude appears outside central India (approx 17°N to 26°N)", severity: "warning" })
    }
  } else {
    errors.push({ field: "latitude", message: "GPS Latitude recommended for map plotting", severity: "warning" })
  }

  if (data.longitude) {
    const lng = parseFloat(data.longitude)
    if (isNaN(lng) || lng < -180 || lng > 180) {
      errors.push({ field: "longitude", message: "Longitude must be a valid number between -180 and 180", severity: "error" })
    } else if (lng < 79 || lng > 86) {
      errors.push({ field: "longitude", message: "Longitude appears outside central India (approx 79°E to 86°E)", severity: "warning" })
    }
  } else {
    errors.push({ field: "longitude", message: "GPS Longitude recommended for map plotting", severity: "warning" })
  }

  // Members validation: Women members cannot exceed total members
  const totalMem = data.members ? parseInt(data.members.replace(/[^0-9]/g, ""), 10) : NaN
  const womenMem = data.womenMembers ? parseInt(data.womenMembers.replace(/[^0-9]/g, ""), 10) : NaN

  if (!isNaN(totalMem) && !isNaN(womenMem) && womenMem > totalMem) {
    errors.push({
      field: "womenMembers",
      message: `Women members (${womenMem}) cannot exceed total members (${totalMem})`,
      severity: "error",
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
  if (data.registrationDate && data.registrationDate.trim()) {
    const parsedDate = Date.parse(data.registrationDate)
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

// ── Check duplicates by Registration Number / CIN or FPO Name ──────
export function detectDuplicatesFPO(
  rows: Record<string, string>[],
  existing: FPORecord[]
): { isDuplicate: boolean; duplicateOf?: string; matchedId?: string }[] {
  return rows.map((row) => {
    const regNo = (row.registrationNumber || "").toLowerCase().trim()
    const name = (row.fpoName || "").toLowerCase().trim()

    const existingMatch = existing.find((f) => {
      if (regNo && f.registrationNumber && f.registrationNumber.toLowerCase().trim() === regNo) {
        return true
      }
      if (name && f.fpoName.toLowerCase().trim() === name) {
        return true
      }
      return false
    })

    if (existingMatch) {
      return { isDuplicate: true, duplicateOf: existingMatch.fpoName, matchedId: existingMatch.id }
    }

    return { isDuplicate: false }
  })
}

export function detectDuplicatesAPU(
  rows: Record<string, string>[],
  existing: APURecord[]
): { isDuplicate: boolean; duplicateOf?: string; matchedId?: string }[] {
  return rows.map((row) => {
    const name = (row.apuName || "").toLowerCase().trim()

    const existingMatch = existing.find((a) => {
      if (name && a.apuName.toLowerCase().trim() === name) return true
      return false
    })

    if (existingMatch) {
      return { isDuplicate: true, duplicateOf: existingMatch.apuName, matchedId: existingMatch.id }
    }

    return { isDuplicate: false }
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
  const mappedRows: Record<string, string>[] = rawRows.map((row) => {
    const mapped: Record<string, string> = {}
    columnMappings.forEach((cm, colIdx) => {
      if (cm.targetField && row[colIdx] !== undefined) {
        mapped[cm.targetField] = row[colIdx]
      }
    })
    return mapped
  })

  const duplicates =
    type === "fpo"
      ? detectDuplicatesFPO(mappedRows, existingFPOs)
      : detectDuplicatesAPU(mappedRows, existingAPUs)

  return mappedRows.map((data, i) => {
    const errors = type === "fpo" ? validateFPORow(data) : validateAPURow(data)
    const isDup = duplicates[i].isDuplicate
    const hasError = errors.some((e) => e.severity === "error")

    return {
      rowIndex: i + 2,
      data,
      errors,
      isDuplicate: isDup,
      duplicateOf: duplicates[i].duplicateOf,
      action: isDup ? "update" : "insert",
      selected: !hasError,
    }
  })
}

// ── Convert validated rows to official FPORecord objects ────────────
export function rowsToFPORecords(
  rows: BulkUploadRow[]
): Omit<FPORecord, "id" | "createdAt" | "updatedAt" | "createdBy">[] {
  return rows
    .filter((r) => r.selected)
    .map((r) => {
      const d = r.data
      const rawMem = d.members ? parseInt(d.members.replace(/[^0-9]/g, ""), 10) : undefined
      const rawWomenMem = d.womenMembers ? parseInt(d.womenMembers.replace(/[^0-9]/g, ""), 10) : undefined

      // Parse yes/no
      const isProcYes = d.hasProcessingFacility ? /yes|y|हाँ|true|1/i.test(d.hasProcessingFacility.trim()) : false
      const isPilotYes = d.willingForContractFarming ? /yes|y|हाँ|true|1/i.test(d.willingForContractFarming.trim()) : false

      // Calculate turnover growth if FY2 and FY3 are provided and not given
      let growth: string | number | undefined = d.turnoverGrowthPercent
      if (!growth && d.turnoverFY2 && d.turnoverFY3) {
        const fy2 = parseFloat(d.turnoverFY2.replace(/[^0-9.-]/g, ""))
        const fy3 = parseFloat(d.turnoverFY3.replace(/[^0-9.-]/g, ""))
        if (!isNaN(fy2) && !isNaN(fy3) && fy2 > 0) {
          growth = `${(((fy3 - fy2) / fy2) * 100).toFixed(1)}%`
        }
      }

      const majorCrops = (d.cropName || "")
        .split(/[;,/]/)
        .map((c) => c.trim())
        .filter(Boolean)

      return {
        // 38 Authoritative CSV Fields
        sNo: d.sNo || undefined,
        district: d.district || "",
        block: d.block || "",
        village: d.village || "",
        fpoName: d.fpoName || "",
        legalForm: d.legalForm || "Farmer Producer Company",
        registrationNumber: d.registrationNumber || "",
        registrationDate: d.registrationDate || "",
        fpoAddress: d.fpoAddress || `${d.village ? d.village + ", " : ""}${d.block ? d.block + ", " : ""}${d.district || ""}`,
        promotingAgency: d.promotingAgency || "NABARD",
        otherPromotingAgency: d.otherPromotingAgency || undefined,
        fundName: d.fundName || "CSS 10,000 FPOs",
        resourceInstitution: d.resourceInstitution || "CG Agriculture Dept",
        cbboName: d.cbboName || undefined,
        cbboContact: d.cbboContact || undefined,
        emailId: d.emailId || undefined,
        ceoName: d.ceoName || undefined,
        ceoContact: d.ceoContact || undefined,
        alternativeContact: d.alternativeContact || undefined,
        members: isNaN(rawMem as any) ? undefined : rawMem,
        womenMembers: isNaN(rawWomenMem as any) ? undefined : rawWomenMem,
        licenses: d.licenses || undefined,
        cropName: d.cropName || undefined,
        availableQuantityForSale: d.availableQuantityForSale || undefined,
        brandName: d.brandName || undefined,
        workingProductName: d.workingProductName || undefined,
        produceQuantity: d.produceQuantity || undefined,
        latitude: parseFloat(d.latitude) || 0,
        longitude: parseFloat(d.longitude) || 0,
        hasProcessingFacility: isProcYes ? "Yes" : "No",
        willingForContractFarming: isPilotYes ? "Yes" : "No",
        mainMarkets: d.mainMarkets || undefined,
        turnoverFY1: d.turnoverFY1 || undefined,
        turnoverFY2: d.turnoverFY2 || undefined,
        turnoverFY3: d.turnoverFY3 || undefined,
        netProfitLossFY3: d.netProfitLossFY3 || undefined,
        turnoverGrowthPercent: growth || undefined,
        remarks: d.remarks || undefined,

        // System metadata: Imported source is designated as official/imported, NOT sample!
        isSample: false,
        recordSource: "imported",
        stateName: d.stateName || "Chhattisgarh",
        programmeName: d.fundName || d.promotingAgency || "State Agriculture FPO Programme",
        pincode: (d.fpoAddress || "").match(/\b\d{6}\b/)?.[0] || undefined,
        contactDetails: d.ceoContact || d.cbboContact || d.alternativeContact || d.emailId || "",
        majorCrops: majorCrops.length > 0 ? majorCrops : ["Paddy"],
        verified: false,
        healthScore: 75,
        lifecycle: "Active",
        availability: "Available",
        officer: d.ceoName || undefined,
        phone: d.ceoContact || d.cbboContact || undefined,
      }
    })
}

export function rowsToAPURecords(
  rows: BulkUploadRow[]
): Omit<APURecord, "id" | "createdAt" | "updatedAt" | "createdBy">[] {
  return rows
    .filter((r) => r.selected)
    .map((r) => ({
      apuName: r.data.apuName || "",
      state: r.data.state || "Chhattisgarh",
      district: r.data.district || "",
      address: r.data.address || "",
      contactDetails: r.data.contactDetails || "",
      industryType: r.data.industryType || "Agro Processing",
      majorCrops: (r.data.majorCrops || "").split(/[;,]/).map((c) => c.trim()).filter(Boolean),
      rawMaterialRequirements: r.data.rawMaterialRequirements || "",
      processingCapacity: r.data.processingCapacity || "",
      procurementQuantity: r.data.procurementQuantity || "",
      latitude: parseFloat(r.data.latitude) || 0,
      longitude: parseFloat(r.data.longitude) || 0,
      verified: false,
      turnover: r.data.turnover || undefined,
      healthScore: r.data.healthScore ? parseInt(r.data.healthScore) : 60,
      lifecycle: r.data.lifecycle || "Active",
      availability: r.data.availability || "Available",
      officer: r.data.officer || undefined,
      phone: r.data.phone || undefined,
    }))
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
    "500 MT",
    "Bihan Gold",
    "Organic Rice, Cold-pressed Mustard Oil",
    "1200 MT",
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
    '"Bilaspur Grain Processing Centre",Chhattisgarh,Bilaspur,"Industrial Area Phase-II, Bilaspur",+91-9425200000,"Rice Milling","Paddy; Maize","Paddy, Maize","500 MT/season","400 MT",22.0835,82.1473',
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
