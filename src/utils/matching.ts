import { haversineKm } from "./distance"
import type { CommodityBalance, MarkerItem, MatchResult } from "../types"
import { confirmedDetailKg } from "./cropDetails"
import { isMatchableCommodity, normalizeCommodity } from "./commodities"
import { weightKg } from "./weight"

export function sharedCrops(a: MarkerItem, b: MarkerItem): string[] {
  const left = new Set(a.crops.filter(crop => isMatchableCommodity(crop)).map(normalizeCommodity).filter(Boolean))
  const right = new Set(b.crops.filter(crop => isMatchableCommodity(crop, "raw_material")).map(crop => normalizeCommodity(crop, "raw_material")).filter(Boolean))
  return Array.from(left).filter((commodity) => right.has(commodity))
}

function fpoSupply(fpo: MarkerItem, commodity: string): { value: number | null; status: CommodityBalance["supplyStatus"] } {
  const rows = (fpo.cropDetails || []).filter((row) => row.isActive !== false && normalizeCommodity(row.crop) === commodity)
  if (rows.length) {
    const amounts = rows.map((row) => {
      const confirmed = confirmedDetailKg(row, "available")
      if (confirmed !== null) return { value: confirmed, confirmed: true }
      const kg = row.availableQuantityKg == null ? null : Number(row.availableQuantityKg)
      const estimated = kg !== null && Number.isFinite(kg) && kg >= 0 ? kg : weightKg(row.availableQuantityOriginal)
      return estimated === null ? null : { value: estimated, confirmed: false }
    }).filter((item): item is { value: number; confirmed: boolean } => item !== null)
    if (amounts.length) return {
      value: amounts.reduce((sum, amount) => sum + amount.value, 0),
      status: amounts.every((amount) => amount.confirmed) ? "confirmed" : "estimated",
    }
    return { value: null, status: "missing" }
  }

  const listedCrops = new Set(fpo.crops.filter(value => isMatchableCommodity(value)).map(normalizeCommodity))
  if (commodity && listedCrops.size !== 1) return { value: null, status: "missing" }

  const value = weightKg(fpo.availableQuantityForSale, (fpo as any).availableQuantityForSaleUnit)
    ?? weightKg(fpo.produceQuantity, (fpo as any).produceQuantityUnit)
  return value === null ? { value: null, status: "missing" } : { value, status: "estimated" }
}

function apuDemand(apu: MarkerItem): { value: number | null; status: CommodityBalance["demandStatus"] } {
  const direct = weightKg(apu.rawMaterialRequirements, (apu as any).rawMaterialRequirementsUnit)
  if (direct !== null) return { value: direct, status: "reported" }
  const procurement = weightKg(apu.procurementQuantity, (apu as any).procurementQuantityUnit)
  if (procurement !== null) return { value: procurement, status: "estimated" }
  const capacity = weightKg(apu.processingCapacity, (apu as any).processingCapacityUnit)
  return capacity === null ? { value: null, status: "missing" } : { value: capacity, status: "estimated" }
}

export function commodityBalances(fpo: MarkerItem, apu: MarkerItem, commodities = sharedCrops(fpo, apu)): CommodityBalance[] {
  const supply = fpoSupply(fpo, "")
  const demand = apuDemand(apu)
  const fpoCrops = new Set(fpo.crops.filter(crop => isMatchableCommodity(crop)).map(normalizeCommodity))
  const apuCrops = new Set(apu.crops.filter(crop => isMatchableCommodity(crop, "raw_material")).map(crop => normalizeCommodity(crop, "raw_material")))
  const demandAmount = demand.value === null ? null : demand.value / Math.max(apuCrops.size, 1)
  const demandStatus = apuCrops.size > 1 && demand.value !== null ? "estimated" : demand.status
  return commodities.map((commodity) => {
    const perCommoditySupply = fpoSupply(fpo, commodity)
    const hasCommodityDetails = Boolean(fpo.cropDetails?.length || (fpo as any).externalFpoId)
    const supplyValue = perCommoditySupply.value ?? (hasCommodityDetails || fpoCrops.size !== 1 ? null : supply.value)
    const supplyStatus = perCommoditySupply.value === null
      ? hasCommodityDetails || fpoCrops.size !== 1 ? "missing" : supply.status
      : perCommoditySupply.status
    return {
      commodity,
      supplyKg: supplyValue,
      supplyStatus,
      demandKg: demandAmount,
      demandStatus,
      gapKg: supplyValue === null || demandAmount === null ? null : demandAmount - supplyValue,
    }
  })
}

/** Composite match score 0-100 between an FPO and an APU */
export function matchScore(primary: MarkerItem, candidate: MarkerItem): number {
  if (primary.type === candidate.type) return 0

  // 1. Crop compatibility (45%)
  const shared = sharedCrops(primary, candidate)
  const cropScore =
    shared.length > 0
      ? (shared.length / Math.max(primary.crops.length, candidate.crops.length)) * 100
      : 0

  // 2. Proximity (35%) — decays over 300 km
  const hasCoordinates = typeof primary.y === "number" && typeof primary.x === "number" && typeof candidate.y === "number" && typeof candidate.x === "number"
  const dist = hasCoordinates ? haversineKm(primary.y as number, primary.x as number, candidate.y as number, candidate.x as number) : null
  const distScore = dist === null ? 0 : Math.max(0, 100 - (dist / 300) * 100)

  // 3. Supply–demand capacity match (20%)
  const fpo = primary.type === "fpo" ? primary : candidate
  const apu = primary.type === "apu" ? primary : candidate
  const balances = commodityBalances(fpo, apu, shared)
  const measurable = balances.filter((balance) => balance.supplyKg !== null && balance.demandKg !== null)
  const capacityScore = measurable.length
    ? measurable.reduce((sum, balance) => sum + (balance.demandKg! > 0 ? Math.min(100, balance.supplyKg! / balance.demandKg! * 100) : 0), 0) / measurable.length
    : 25

  return Math.round(cropScore * 0.45 + distScore * 0.35 + capacityScore * 0.2)
}

export function findMatches(
  primary: MarkerItem,
  all: MarkerItem[],
  sortBy: "score" | "distance" | "name" = "score",
): MatchResult[] {
  return all
    .filter((m) => m.type !== primary.type && m.id !== primary.id)
    .map((m) => {
      const crops = sharedCrops(primary, m)
      const fpo = primary.type === "fpo" ? primary : m
      const apu = primary.type === "apu" ? primary : m
      return {
        marker: m,
        score: matchScore(primary, m),
        distanceKm: typeof primary.y === "number" && typeof primary.x === "number" && typeof m.y === "number" && typeof m.x === "number"
          ? haversineKm(primary.y, primary.x, m.y, m.x)
          : Number.POSITIVE_INFINITY,
        sharedCrops: crops,
        commodityBalances: commodityBalances(fpo, apu, crops),
      }
    })
    .sort((a, b) => {
      if (sortBy === "distance") return a.distanceKm - b.distanceKm
      if (sortBy === "name") return a.marker.name.localeCompare(b.marker.name)
      return b.score - a.score
    })
}
