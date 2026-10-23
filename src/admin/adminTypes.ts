// ── Admin Dashboard Type Definitions ──────────────────────────────────

export interface FPORecord {
  id: string
  stateName: string
  district: string
  programmeName: string
  resourceInstitution: string
  fpoName: string
  legalForm: string
  registrationNumber: string
  registrationDate: string
  fpoAddress: string
  pincode?: string
  contactDetails: string
  majorCrops: string[]
  latitude: number
  longitude: number
  verified: boolean
  members?: number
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
  ceoName?: string
  ceoPhone?: string
  districtName?: string
  contactNumber?: string
  officeAddress?: string
  fpoOfficeAddress?: string
  involvedInInputs?: string | boolean
  womenMembers?: number
  otherBusinessActivities?: string
  supportingAgencies?: string
  totalLandCoverage?: string
  commodities?: string[]
}

export interface APURecord {
  id: string
  apuName: string
  state: string
  district: string
  address: string
  pincode?: string
  contactDetails: string
  industryType: string
  majorCrops: string[]
  rawMaterialRequirements: string
  processingCapacity: string
  procurementQuantity: string
  latitude: number
  longitude: number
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
  paidUpCapital?: string
  roc?: string
  lastYearTurnoverLakhs?: string
  ceoName?: string
  ceoPhone?: string
  districtName?: string
  contactNumber?: string
  officeAddress?: string
  involvedInInputs?: string | boolean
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
  role: "super_admin" | "admin" | "editor" | "viewer"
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
  selected: boolean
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

export type AdminTab = "fpos" | "apus" | "users" | "bulk-upload" | "settings" | "audit-logs"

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
