// ── CSV/Excel Parser & Validator ─────────────────────────────────────
import type { BulkUploadRow, ColumnMapping, ValidationError, FPORecord, APURecord } from "./adminTypes"

// ── Parse CSV text ──────────────────────────────────────────────────
export function parseCSV(text: string): { headers: string[]; rows: string[][] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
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

  const headers = parseLine(lines[0])
  const rows = lines.slice(1).map(parseLine)
  return { headers, rows }
}

// ── Auto-detect column mappings ─────────────────────────────────────
const FPO_FIELD_ALIASES: Record<string, string[]> = {
  stateName: ["state", "state name", "statename", "state_name"],
  district: ["district", "district name", "districtname", "dist"],
  programmeName: ["programme", "programme name", "program", "programmename", "programme_name"],
  resourceInstitution: ["resource institution", "ri", "resource_institution", "resourceinstitution"],
  fpoName: ["fpo name", "fpo", "name", "fponame", "fpo_name", "organization"],
  legalForm: ["legal form", "legal_form", "legalform", "entity type"],
  registrationNumber: ["registration number", "reg no", "reg number", "registration_number", "regnumber"],
  registrationDate: ["registration date", "reg date", "registration_date", "regdate"],
  fpoAddress: ["address", "fpo address", "fpo_address", "fpoaddress", "location"],
  contactDetails: ["contact", "contact details", "contact_details", "contactdetails", "email", "phone"],
  majorCrops: ["crops", "major crops", "majorcrops", "major_crops", "crop"],
  latitude: ["latitude", "lat", "y"],
  longitude: ["longitude", "lng", "lon", "x"],
}

const APU_FIELD_ALIASES: Record<string, string[]> = {
  apuName: ["apu name", "apu", "name", "apuname", "apu_name", "organization"],
  state: ["state", "state name", "statename", "state_name"],
  district: ["district", "district name", "districtname", "dist"],
  address: ["address", "apu address", "apu_address", "location"],
  contactDetails: ["contact", "contact details", "contact_details", "contactdetails", "email", "phone"],
  industryType: ["industry", "industry type", "industrytype", "industry_type", "type"],
  majorCrops: ["crops", "major crops", "majorcrops", "major_crops", "crop"],
  rawMaterialRequirements: ["raw material", "raw materials", "raw_material_requirements", "rawmaterial"],
  processingCapacity: ["capacity", "processing capacity", "processing_capacity", "processingcapacity"],
  procurementQuantity: ["procurement", "procurement quantity", "procurement_quantity", "procurementquantity"],
  latitude: ["latitude", "lat", "y"],
  longitude: ["longitude", "lng", "lon", "x"],
}

export function autoMapColumns(
  headers: string[],
  type: "fpo" | "apu"
): ColumnMapping[] {
  const aliases = type === "fpo" ? FPO_FIELD_ALIASES : APU_FIELD_ALIASES

  return headers.map((header) => {
    const normalized = header.toLowerCase().trim()
    let matchedField = ""

    for (const [field, fieldAliases] of Object.entries(aliases)) {
      if (fieldAliases.some((a) => a === normalized || normalized.includes(a))) {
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

// ── Validate a row ──────────────────────────────────────────────────
export function validateFPORow(data: Record<string, string>): ValidationError[] {
  const errors: ValidationError[] = []

  if (!data.fpoName?.trim()) {
    errors.push({ field: "fpoName", message: "FPO Name is required", severity: "error" })
  }
  if (!data.stateName?.trim()) {
    errors.push({ field: "stateName", message: "State Name is required", severity: "error" })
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
  if (!data.latitude?.trim()) {
    errors.push({ field: "latitude", message: "Latitude is recommended for map display", severity: "warning" })
  }
  if (!data.longitude?.trim()) {
    errors.push({ field: "longitude", message: "Longitude is recommended for map display", severity: "warning" })
  }
  if (data.registrationDate && isNaN(Date.parse(data.registrationDate))) {
    errors.push({ field: "registrationDate", message: "Invalid date format", severity: "warning" })
  }

  return errors
}

export function validateAPURow(data: Record<string, string>): ValidationError[] {
  const errors: ValidationError[] = []

  if (!data.apuName?.trim()) {
    errors.push({ field: "apuName", message: "APU Name is required", severity: "error" })
  }
  if (!data.state?.trim()) {
    errors.push({ field: "state", message: "State is required", severity: "error" })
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
  if (!data.latitude?.trim()) {
    errors.push({ field: "latitude", message: "Latitude is recommended for map display", severity: "warning" })
  }
  if (!data.longitude?.trim()) {
    errors.push({ field: "longitude", message: "Longitude is recommended for map display", severity: "warning" })
  }

  return errors
}

// ── Check duplicates ────────────────────────────────────────────────
export function detectDuplicatesFPO(
  rows: Record<string, string>[],
  existing: FPORecord[]
): { isDuplicate: boolean; duplicateOf?: string }[] {
  return rows.map((row) => {
    const name = (row.fpoName || "").toLowerCase().trim()
    const regNo = (row.registrationNumber || "").toLowerCase().trim()

    // Check against existing records
    const existingMatch = existing.find((f) => {
      if (regNo && f.registrationNumber.toLowerCase().trim() === regNo) return true
      if (name && f.fpoName.toLowerCase().trim() === name) return true
      return false
    })

    if (existingMatch) {
      return { isDuplicate: true, duplicateOf: existingMatch.fpoName }
    }

    return { isDuplicate: false }
  })
}

export function detectDuplicatesAPU(
  rows: Record<string, string>[],
  existing: APURecord[]
): { isDuplicate: boolean; duplicateOf?: string }[] {
  return rows.map((row) => {
    const name = (row.apuName || "").toLowerCase().trim()

    const existingMatch = existing.find((a) => {
      if (name && a.apuName.toLowerCase().trim() === name) return true
      return false
    })

    if (existingMatch) {
      return { isDuplicate: true, duplicateOf: existingMatch.apuName }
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
    return {
      rowIndex: i + 2, // 1-indexed + header row
      data,
      errors,
      isDuplicate: duplicates[i].isDuplicate,
      duplicateOf: duplicates[i].duplicateOf,
      selected: !duplicates[i].isDuplicate && !errors.some((e) => e.severity === "error"),
    }
  })
}

// ── Convert validated rows to records ───────────────────────────────
export function rowsToFPORecords(
  rows: BulkUploadRow[]
): Omit<FPORecord, "id" | "createdAt" | "updatedAt" | "createdBy">[] {
  return rows
    .filter((r) => r.selected)
    .map((r) => ({
      stateName: r.data.stateName || "",
      district: r.data.district || "",
      programmeName: r.data.programmeName || "",
      resourceInstitution: r.data.resourceInstitution || "",
      fpoName: r.data.fpoName || "",
      legalForm: r.data.legalForm || "Farmer Producer Company",
      registrationNumber: r.data.registrationNumber || "",
      registrationDate: r.data.registrationDate || "",
      fpoAddress: r.data.fpoAddress || "",
      contactDetails: r.data.contactDetails || "",
      majorCrops: (r.data.majorCrops || "").split(/[;,]/).map((c) => c.trim()).filter(Boolean),
      latitude: parseFloat(r.data.latitude) || 0,
      longitude: parseFloat(r.data.longitude) || 0,
      verified: false,
      members: r.data.members ? parseInt(r.data.members) : undefined,
      turnover: r.data.turnover || undefined,
      healthScore: r.data.healthScore ? parseInt(r.data.healthScore) : 60,
      lifecycle: r.data.lifecycle || "Active",
      availability: r.data.availability || "Available",
      officer: r.data.officer || undefined,
      phone: r.data.phone || undefined,
    }))
}

export function rowsToAPURecords(
  rows: BulkUploadRow[]
): Omit<APURecord, "id" | "createdAt" | "updatedAt" | "createdBy">[] {
  return rows
    .filter((r) => r.selected)
    .map((r) => ({
      apuName: r.data.apuName || "",
      state: r.data.state || "",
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
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

// ── Generate sample CSV template ────────────────────────────────────
export function getFPOTemplate(): string {
  return [
    "State Name,District,Programme Name,Resource Institution,FPO Name,Legal Form,Registration Number,Registration Date,FPO Address,Contact Details,Major Crops,Latitude,Longitude",
    "Chhattisgarh,Raipur,SFAC Programme,NABARD,Sample FPO Ltd,Farmer Producer Company,CG/FPO/0099,2024-01-15,\"Raipur, Chhattisgarh\",+91-9999999999,\"Paddy; Wheat; Vegetables\",21.2514,81.6296",
  ].join("\n")
}

export function getAPUTemplate(): string {
  return [
    "APU Name,State,District,Address,Contact Details,Industry Type,Major Crops,Raw Material Requirements,Processing Capacity,Procurement Quantity,Latitude,Longitude",
    "Sample Processing Unit,Chhattisgarh,Bilaspur,\"Bilaspur, CG\",+91-8888888888,Rice Milling,\"Paddy; Rice\",Paddy,500 MT/season,400 MT,22.0796,82.1391",
  ].join("\n")
}
