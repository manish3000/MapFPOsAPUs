export * from "./types/index"

export type OrganizationType = "FPO" | "APU"

export interface Organization {
  id: string
  type: OrganizationType
  name: string
  district: string
  block: string
  lat: number
  lng: number
  locationAccuracy: "GPS verified" | "Village-level" | "Approximate"
  crops: string[]
  members: number
  healthScore: number
  lifecycleStage: "Infant" | "Struggling" | "Stable" | "Scaling"
  verified: boolean
}
