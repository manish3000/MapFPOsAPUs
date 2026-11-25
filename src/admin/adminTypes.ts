// ── Admin Dashboard Type Definitions ──────────────────────────────────

export interface CropProductDetail {
  detailRowId: string
  fpoId?: string
  crop: string | null
  workingProductName: string | null
  brandName: string | null
  availableQuantityKg: number | null
  produceQuantityKg: number | null
  availableQuantityOriginal?: string | null
  produceQuantityOriginal?: string | null
  availableStatus: string
  produceStatus: string
  relationshipReview?: string | null
  quantityReview?: string | null
  cropReview?: string | null
  reviewStatus: string
  sourceData?: Record<string, unknown> | null
  isActive: boolean
}

export interface FPORecord {
  mergedFpoIds?: string[]
  externalFpoId?: string
  masterData?: Record<string, unknown>
  cropDetails?: CropProductDetail[]
  importSourceData?: Record<string, string>
  id: string
  // ── 38 Authoritative CSV Fields ──
  sNo?: number | string
  district: string
  block: string
  village: string
  fpoName: string
  legalForm: string
  registrationNumber: string
  registrationDate: string
  fpoAddress: string
  promotingAgency: string
  otherPromotingAgency?: string
  fundName?: string
  resourceInstitution: string
  cbboName?: string
  cbboContact?: string
  emailId?: string
  ceoName?: string
  ceoContact?: string
  alternativeContact?: string
  members?: number
  womenMembers?: number
  licenses?: string
  cropName?: string
  availableQuantityForSale?: string
  brandName?: string
  workingProductName?: string
  produceQuantity?: string
  latitude?: number | null
  longitude?: number | null
  locationVerified?: boolean
  locationSource?: string
  hasProcessingFacility?: string | boolean
  willingForContractFarming?: string | boolean
  mainMarkets?: string
  turnoverFY1?: string | number
  turnoverFY2?: string | number
  turnoverFY3?: string | number
  netProfitLossFY3?: string | number
  turnoverGrowthPercent?: string | number
  remarks?: string

  // ── System Metadata & Sample/Actual Segregation ──
  isSample?: boolean
  recordSource?: "official" | "sample" | "synthetic" | "imported" | "manual"
  stateName: string
  programmeName: string
  pincode?: string
  contactDetails: string
  majorCrops: string[]
  verified: boolean
  turnover?: string
  healthScore?: number
  lifecycle?: string
  availability?: string
  officer?: string
  phone?: string
  createdAt: string
  updatedAt: string
  createdBy: string

  // Detailed MCA & Registry Fields
  activityOrProductFocus?: string
  authorizedCapital?: string
  cin?: string
  companyStatus?: string
  dateOfIncorporation?: string
  emailAddress?: string
  fpoAge?: string
  registeredAddress?: string
  fpoRegisteredAddress?: string
  paidUpCapital?: string
  roc?: string
  lastYearTurnoverLakhs?: string
  ceoPhone?: string
  districtName?: string
  contactNumber?: string
  officeAddress?: string
  fpoOfficeAddress?: string
  involvedInInputs?: string | boolean
  otherBusinessActivities?: string
  supportingAgencies?: string
  totalLandCoverage?: string
  commodities?: string[]
}

export interface APURecord {
  id: string
  isSample?: boolean
  recordSource?: "official" | "sample" | "synthetic" | "imported" | "manual"
  apuName: string
  state: string
  district: string
  legalForm?: string
  registrationNumber?: string
  address: string
  pincode?: string
  contactDetails: string
  industryType: string
  majorCrops: string[]
  rawMaterialRequirements: string
  rawMaterialRequirementsUnit?: string
  produceQuantity?: string
  produceQuantityUnit?: string
  processingCapacity: string
  processingCapacityUnit?: string
  procurementQuantity: string
  procurementQuantityUnit?: string
  latitude?: number | null
  longitude?: number | null
  locationVerified?: boolean
  locationSource?: string
  verified: boolean
  turnover?: string
  remarks?: string
  healthScore?: number
  lifecycle?: string
  availability?: string
  officer?: string
  phone?: string
  createdAt: string
  updatedAt: string
  createdBy: string

  // Detailed MCA & Registry Fields
  activityOrProductFocus?: string
  authorizedCapital?: string
  cin?: string
  companyStatus?: string
  dateOfIncorporation?: string
  emailAddress?: string
  fpoAge?: string
  registeredAddress?: string
  paidUpCapital?: string
  roc?: string
  lastYearTurnoverLakhs?: string
  ceoName?: string
  ceoPhone?: string
  districtName?: string
  contactNumber?: string
  officeAddress?: string
  involvedInInputs?: string | boolean
  sourceData?: Record<string, string | number | boolean | null>
  members?: number
  womenMembers?: number
  otherBusinessActivities?: string
  supportingAgencies?: string
  totalLandCoverage?: string
  commodities?: string[]
}

export interface AdminUser {
  id: string
  username: string
  fullName: string
  email: string
  role: "admin" | "fpo_user" | "apu_user"
  active: boolean
  lastLogin: string
  createdAt: string
}

export interface AuditLogEntry {
  id: string
  timestamp: string
  user: string
  action: "CREATE" | "UPDATE" | "DELETE" | "BULK_IMPORT" | "VERIFY" | "EXPORT" | "LOGIN" | "SETTINGS_CHANGE"
  entityType: "FPO" | "APU" | "User" | "Settings"
  entityId?: string
  entityName?: string
  details: string
  changes?: Record<string, { before: string; after: string }>
}

export interface DashboardSettings {
  dashboardTitle: string
  defaultMapCenter: { lat: number; lng: number }
  defaultZoom: number
  enableBorderDistricts: boolean
  maxUploadRows: number
  requireVerification: boolean
  autoBackup: boolean
  maintenanceMode: boolean
}

export interface BulkUploadRow {
  rowIndex: number
  data: Record<string, string>
  errors: ValidationError[]
  isDuplicate: boolean
  duplicateOf?: string
  isMultiCropVariation?: boolean
  action?: "insert" | "update" | "skip"
  selected: boolean
}

export interface ExtractionAudit {
  row: number
  original: Record<string, string>
  mobile_numbers: string[]
  pin_codes: string[]
  warnings: string[]
}

export interface ValidationError {
  field: string
  message: string
  severity: "error" | "warning"
}

export interface ColumnMapping {
  sourceColumn: string
  targetField: string
  matched: boolean
}

export type AdminTab = "analytics" | "reports" | "fpos" | "apus" | "users" | "bulk-upload" | "settings" | "audit-logs" | "registrations" | "alerts"

export type SortDirection = "asc" | "desc"

export interface TableSort {
  column: string
  direction: SortDirection
}

export interface TablePagination {
  page: number
  pageSize: number
  total: number
}
