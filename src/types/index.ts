export type IconName =
  | "search"
  | "chevron"
  | "layers"
  | "location"
  | "expand"
  | "plus"
  | "minus"
  | "x"
  | "check"
  | "leaf"
  | "factory"
  | "filter"
  | "map"
  | "route"
  | "share"
  | "compare"
  | "help"
  | "globe"
  | "lock"
  | "arrow"
  | "spark"
  | "building"
  | "users"
  | "ruler"
  | "link"
  | "sort"
  | "target"
  | "close"
  | "info"
  | "wheat"
  | "calendar"
  | "phone"
  | "star"
  | "external"
  | "menu"
  | "chevronLeft"
  | "chevronRight"
  | "sidebarClose"
  | "sidebarOpen"

export type CgDivision =
  | "Surguja Division"
  | "Bilaspur Division"
  | "Raipur Division"
  | "Durg Division"
  | "Bastar Division"

export interface MarkerItem {
  cropDetails?: import("../admin/adminTypes").CropProductDetail[]
  externalFpoId?: string
  mergedFpoIds?: string[]
  id: number
  apiId?: string
  name: string
  type: "fpo" | "apu"
  /** longitude */
  x: number | null
  /** latitude */
  y: number | null
  locationVerified?: boolean
  locationSource?: string
  crops: string[]
  score?: number
  division?: CgDivision | string
  district: string
  state: string
  members?: number
  /** APU: number of permanent processing units, when supplied by the registry */
  permanentUnits?: number
  /** Raw registry capacity and procurement fields for APUs */
  processingCapacity?: string
  procurementQuantity?: string
  rawMaterialRequirements?: string
  turnover?: string
  /** FPO: seasonal production volume (KG) */
  production?: number
  /** APU: processing capacity (KG) */
  capacity?: number
  lifecycle?: string
  availability?: string
  verified: boolean
  border?: boolean
  phone?: string
  officer?: string
  pincode?: string
  address?: string
  fpoAddress?: string

  // New 38-column official schema & metadata fields
  sNo?: number | string
  block?: string
  village?: string
  locality?: string
  city?: string
  legalForm?: string
  registrationNumber?: string
  registrationDate?: string
  promotingAgency?: string
  otherPromotingAgency?: string
  fundName?: string
  resourceInstitution?: string
  cbboName?: string
  cbboContact?: string
  emailId?: string
  ceoName?: string
  ceoContact?: string
  alternativeContact?: string
  womenMembers?: number
  licenses?: string
  cropName?: string
  availableQuantityForSale?: string
  brandName?: string
  workingProductName?: string
  produceQuantity?: string
  hasProcessingFacility?: string | boolean
  willingForContractFarming?: string | boolean
  mainMarkets?: string
  turnoverFY1?: string | number
  turnoverFY2?: string | number
  turnoverFY3?: string | number
  netProfitLossFY3?: string | number
  turnoverGrowthPercent?: string | number
  remarks?: string
  isSample?: boolean
  recordSource?: "official" | "sample" | "synthetic" | "imported" | "manual"

  // Official MCA & Registry Fields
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
  stateName?: string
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
  /** Original workbook fields retained for complete source transparency. */
  sourceData?: Record<string, string | number | boolean | null>
}

export type ButtonKind = "primary" | "secondary" | "ghost" | "icon"
export type TagTone = "neutral" | "green" | "blue" | "orange" | "red" | "purple"

export interface CommodityBalance {
  commodity: string
  supplyKg: number | null
  supplyStatus: "confirmed" | "estimated" | "missing"
  demandKg: number | null
  demandStatus: "reported" | "estimated" | "missing"
  gapKg: number | null
}

export interface MatchResult {
  marker: MarkerItem
  score: number
  distanceKm: number
  sharedCrops: string[]
  commodityBalances?: CommodityBalance[]
}

export interface AppFilters {
  type: "all" | "fpo" | "apu"
  state: string
  division: string
  district: string
  block?: string
  tehsil?: string
  crops: string[]
  healthMin: number
  healthMax: number
  lifecycle: string
  availability: string
  verifiedOnly: boolean
  maxDistance: number
  processingFacility?: "all" | "yes" | "no"
  willingContractFarming?: "all" | "yes" | "no"
  promotingAgency?: string
  dataSource?: "all" | "master" | "official" | "sample"
}
