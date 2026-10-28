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
  id: number
  name: string
  type: "fpo" | "apu"
  /** longitude */
  x: number
  /** latitude */
  y: number
  crops: string[]
  score: number
  division?: CgDivision | string
  district: string
  state: string
  members?: number
  turnover?: string
  /** FPO: seasonal production volume (MT) */
  production?: number
  /** APU: processing capacity (MT/season) */
  capacity?: number
  lifecycle: "New" | "Growing" | "Active" | "Established"
  availability: "Available" | "Seasonal" | "Pre-season" | "At capacity"
  verified: boolean
  border?: boolean
  phone?: string
  officer?: string
  pincode?: string
  address?: string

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

export type ButtonKind = "primary" | "secondary" | "ghost" | "icon"
export type TagTone = "neutral" | "green" | "blue" | "orange" | "red" | "purple"

export interface MatchResult {
  marker: MarkerItem
  score: number
  distanceKm: number
  sharedCrops: string[]
}

export interface AppFilters {
  type: "all" | "fpo" | "apu"
  state: string
  division: string
  district: string
  crops: string[]
  healthMin: number
  healthMax: number
  lifecycle: string
  availability: string
  verifiedOnly: boolean
  maxDistance: number
}
