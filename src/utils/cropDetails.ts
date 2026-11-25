import type { CropProductDetail, FPORecord } from "../admin/adminTypes"
import { weightKg } from "./weight"
import { normalizeCommodity } from "./commodities"

const confirmedStatuses = new Set(["Converted", "Converted from explicit unit", "Zero", "Confirmed"])
export function confirmedDetailKg(row: CropProductDetail, field: "available" | "produce"): number | null {
  if (row.isActive === false || row.reviewStatus !== "confirmed" || row.relationshipReview || row.cropReview) return null
  const status = field === "available" ? row.availableStatus : row.produceStatus
  const value = field === "available" ? row.availableQuantityKg : row.produceQuantityKg
  return confirmedStatuses.has(status) && value !== null && value !== undefined && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null
}
export function fpoQuantity(fpo: Partial<FPORecord>, field: "available" | "produce", crop?: string): number {
  if (fpo.cropDetails?.length || fpo.externalFpoId) return (fpo.cropDetails || []).reduce((sum, row) => sum + (!crop || normalizeCommodity(row.crop) === normalizeCommodity(crop) ? confirmedDetailKg(row, field) ?? 0 : 0), 0)
  const crops = fpo.majorCrops || []
  if (crop && (crops.length !== 1 || normalizeCommodity(crops[0]) !== normalizeCommodity(crop))) return 0
  return weightKg(field === "available" ? fpo.availableQuantityForSale : fpo.produceQuantity) ?? 0
}
export function projectFpoDetails<T extends Partial<FPORecord>>(fpo: T): T {
  if (!fpo.cropDetails?.length && !fpo.externalFpoId) return fpo
  const active = (fpo.cropDetails || []).filter(row => row.isActive !== false)
  return { ...fpo, majorCrops: [...new Set(active.map(row => row.crop).filter((value): value is string => Boolean(value)))],
    cropName: [...new Set(active.map(row => row.crop).filter(Boolean))].join("; "),
    workingProductName: [...new Set(active.map(row => row.workingProductName).filter(Boolean))].join("; "),
    brandName: [...new Set(active.map(row => row.brandName).filter(Boolean))].join("; "),
    availableQuantityForSale: `${fpoQuantity(fpo, "available")} KG`, produceQuantity: `${fpoQuantity(fpo, "produce")} KG` }
}
