import type { APURecord, FPORecord } from "../admin/adminTypes"
import { haversineKm } from "./distance"
import { isMatchableCommodity, normalizeCommodity } from "./commodities"
import { confirmedDetailKg } from "./cropDetails"

/** Source quantities follow the workbook's stated KG/quintal convention. */
export const KG_PER_QUINTAL = 100

type RawRecord = (APURecord | FPORecord) & Record<string, unknown>
export type GapStatus = "high" | "balanced" | "partial" | "matched" | "surplus" | "no-buyer" | "unknown"
export type QuantityDataStatus = "confirmed" | "estimated" | "missing"

export interface SupplyDemandAllocation {
  fpoId: string
  fpoName: string
  crop: string
  distanceKm: number
  matchedQtl: number
  fpoSurplusLeftQtl: number
  pilotWilling: boolean
  quantityData: QuantityDataStatus
}

export interface ApuDemandMatch {
  apuId: string
  apuName: string
  district: string
  lat: number | null
  lng: number | null
  crops: string[]
  needQtl: number
  localQtl: number
  importedQtl: number
  importedState: string
  shortfallQtl: number
  unmetQtl: number
  matchedQtl: number
  stillUnmetQtl: number
  matchedPercent: number
  flag: "high" | "balanced" | "unknown"
  status: GapStatus
  allocations: SupplyDemandAllocation[]
  nearbyFpoCount: number
  quantityData: QuantityDataStatus
}

export interface FpoSurplusMatch {
  fpoId: string
  fpoName: string
  district: string
  lat: number | null
  lng: number | null
  crops: string[]
  surplusQtl: number
  surplusByCrop: Record<string, number>
  surplusLeftQtl: number
  quantityData: QuantityDataStatus
  pilotWilling: boolean
  status: GapStatus
  buyerCount: number
}

export interface SupplyDemandResult {
  apus: ApuDemandMatch[]
  fpos: FpoSurplusMatch[]
  cropSummary: { crop: string; demandQtl: number; supplyQtl: number; importedQtl: number; unmetQtl: number; matchedQtl: number }[]
  kpis: {
    demandQtl: number
    surplusQtl: number
    importedQtl: number
    importedPercent: number
    shortfallQtl: number
    matchedPercent: number
    averageDistanceKm: number | null
    noBuyerFpos: number
    noNearbyApus: number
    topGaps: { crop: string; qtl: number }[]
  }
}

export interface SupplyDemandFilters {
  crop?: string
  district?: string
  maxDistanceKm: number
  pilotOnly: boolean
}

function sourceEntries(record: RawRecord): [string, unknown][] {
  const parseSource = (value: unknown): Record<string, unknown> => {
    if (typeof value === "string") {
      try {
        const parsed = JSON.parse(value)
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
      } catch {
        return {}
      }
    }
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}
  }
  return [parseSource((record as any).sourceData), parseSource((record as any).importSourceData), parseSource((record as any).masterData)]
    .flatMap((source) => Object.entries(source))
}

function sourceValue(record: RawRecord, pattern: RegExp): unknown {
  const match = sourceEntries(record).find(([label, value]) => pattern.test(label) && value !== null && value !== undefined && String(value).trim() !== "")
  return match?.[1]
}

function numberValue(value: unknown): number | null {
  const text = String(value ?? "").replace(/,/g, "").trim()
  if (!text || /^(n\/?a|na|none|null|—|-|not recorded)$/i.test(text)) return null
  const match = text.match(/-?\d+(?:\.\d+)?/)
  if (!match) return null
  const amount = Number(match[0])
  return Number.isFinite(amount) && amount >= 0 ? amount : null
}

function valueOrFallback(record: RawRecord, pattern: RegExp, fallback: unknown): unknown {
  return sourceValue(record, pattern) ?? fallback
}

function splitCommodities(value: unknown): string[] {
  const parts = Array.isArray(value) ? value.flatMap((item) => String(item).split(/[;,/|]+/)) : String(value ?? "").split(/[;,/|]+/)
  const cleaned = parts.map(item => item.trim()).filter(Boolean)
  if (cleaned.some(item => !isMatchableCommodity(item))) return []
  return [...new Set(cleaned.map((item) => normalizeSupplyCrop(item)).filter(Boolean))]
}

function normalizeSupplyCrop(value: unknown): string {
  return isMatchableCommodity(value) ? normalizeCommodity(value) : ""
}

function cropMatches(left: string, right: string): boolean {
  const a = normalizeSupplyCrop(left)
  const b = normalizeSupplyCrop(right)
  return Boolean(a && b && a === b)
}

function sourceCropValue(record: RawRecord, pattern: RegExp, fallback: unknown): unknown {
  return valueOrFallback(record, pattern, fallback)
}

function location(record: RawRecord): { lat: number | null; lng: number | null } {
  const lat = numberValue(valueOrFallback(record, /^(?:gps\s*)?lat(?:itude)?$/i, (record as any).latitude))
  const lng = numberValue(valueOrFallback(record, /^(?:gps\s*)?(?:long|lng|longitude)$/i, (record as any).longitude))
  return { lat, lng }
}

function districtOf(record: RawRecord): string {
  return String((record as any).district || (record as any).districtName || sourceValue(record, /^district$/i) || "").trim()
}

function isActiveFpo(record: RawRecord): boolean {
  const status = String(valueOrFallback(record, /^status$/i, (record as any).availability ?? "active")).trim().toLowerCase()
  return (record as any).isActive !== false && !status.includes("inactive") && status !== "closed" && status !== "deleted"
}

function isPilotWilling(record: RawRecord): boolean {
  const value = valueOrFallback(record, /willing.*(?:pilot|contract farming)|pilot.*willing/i, (record as any).willingForContractFarming)
  return value === true || /^(yes|y|true|1|willing)$/i.test(String(value ?? "").trim())
}

function apuCrops(record: RawRecord): string[] {
  return splitCommodities(sourceCropValue(record, /^raw\s*material\s*\(\s*mou\s*\)$/i, (record as any).majorCrops ?? (record as any).commodities))
}

function apuQuantities(record: RawRecord) {
  const rawNeed = sourceValue(record, /yearly\s*need.*raw\s*material.*quintal/i) ?? (record as any).rawMaterialRequirements
  const rawLocal = sourceValue(record, /procurr?ed.*from\s*c\.?g\.?\s*\(\s*in\s*quintal/i) ?? sourceValue(record, /local.*procurement.*quintal/i) ?? sourceValue(record, /procurr?ed.*from\s*c\.?g\.?/i) ?? (record as any).cgProcurementQuantity
  const rawImported = sourceValue(record, /procurr?ed.*outside\s*c\.?g\.?\s*\(\s*in\s*quintal/i) ?? sourceValue(record, /imported.*quintal/i) ?? sourceValue(record, /procurr?ed.*outside\s*c\.?g\.?.*(?:quantity|quintal|qtl)/i) ?? (record as any).outsideProcurementQuantity
  const needValue = numberValue(rawNeed)
  const localValue = numberValue(rawLocal)
  const importedValue = numberValue(rawImported)
  const need = needValue ?? 0
  const local = localValue ?? 0
  const imported = importedValue ?? 0
  const importedState = String(sourceValue(record, /procurr?ed.*outside\s*c\.?g\.?\s*\(.*state|name\s*of\s*other\s*state/i) ?? "").trim()
  const needMissing = needValue === null
  const quantitiesMissing = needMissing || localValue === null || importedValue === null
  const shortfall = needMissing ? 0 : Math.max(0, need - local - imported)
  return { need, local, imported, importedState, shortfall, unmet: needMissing ? 0 : Math.min(need, shortfall + imported), quantitiesMissing, needMissing }
}

interface MutablePool {
  fpo: RawRecord
  fpoId: string
  fpoName: string
  district: string
  lat: number | null
  lng: number | null
  crop: string
  totalQtl: number
  leftQtl: number
  pilotWilling: boolean
  estimated: boolean
}

function fpoPools(record: RawRecord): MutablePool[] {
  if (!isActiveFpo(record)) return []
  const id = String(record.id)
  const fpoName = String((record as any).fpoName || (record as any).name || "FPO")
  const district = districtOf(record)
  const { lat, lng } = location(record)
  const pilotWilling = isPilotWilling(record)
  const rawDetails = Array.isArray((record as any).cropDetails) ? (record as any).cropDetails.filter((row: any) => row.isActive !== false) : []
  const details = rawDetails.flatMap((row: any) => {
    if (row.reviewStatus !== "confirmed" || row.cropReview) return []
    const crop = normalizeSupplyCrop(row.crop)
    const amountKg = confirmedDetailKg(row, "available")
    return crop && amountKg !== null ? [{ crop, kg: amountKg, estimated: false }] : []
  })
  if (rawDetails.length) return details.map((item) => ({ fpo: record, fpoId: id, fpoName, district, lat, lng, crop: item.crop, totalQtl: item.kg / KG_PER_QUINTAL, leftQtl: item.kg / KG_PER_QUINTAL, pilotWilling, estimated: item.estimated }))

  const crops = splitCommodities(sourceCropValue(record, /^crop$/i, (record as any).cropName ?? (record as any).majorCrops ?? (record as any).commodities))
  const saleKg = numberValue(sourceValue(record, /available\s*quantity\s*for\s*sale\s*purpose/i) ?? (record as any).availableQuantityForSale)
  if (!crops.length || saleKg === null) return []
  const shareKg = saleKg / crops.length
  return crops.map((crop) => ({ fpo: record, fpoId: id, fpoName, district, lat, lng, crop, totalQtl: shareKg / KG_PER_QUINTAL, leftQtl: shareKg / KG_PER_QUINTAL, pilotWilling, estimated: crops.length > 1 }))
}

function apuFlag(need: number, imported: number, shortfall: number, needMissing: boolean): "high" | "balanced" | "unknown" {
  if (needMissing) return "unknown"
  return (need > 0 && imported / need > 0.3) || shortfall > 0 ? "high" : "balanced"
}

function uniqueFpoRecords(records: FPORecord[]): FPORecord[] {
  const aliases = new Set(records.flatMap(record => record.mergedFpoIds || []))
  const seen = new Set<string>()
  return records.filter(record => {
    if (aliases.has(record.id)) return false
    const key = record.externalFpoId ? `master:${record.externalFpoId.toLocaleLowerCase()}` : `id:${record.id}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function uniqueApuRecords(records: APURecord[]): APURecord[] {
  const seen = new Set<string>()
  return records.filter(record => {
    const source = sourceEntries(record as RawRecord)
    const registration = String(record.cin || record.registrationNumber || "").trim().toLocaleLowerCase()
    const file = String(source.find(([label]) => /^source file$/i.test(label))?.[1] || "").trim().toLocaleLowerCase()
    const row = String(source.find(([label]) => /^source row no\.?$/i.test(label))?.[1] || "").trim().toLocaleLowerCase()
    const key = registration ? `registration:${registration}` : file && row ? `source:${file}:${row}` : `id:${record.id}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function buildSupplyDemandMatches(
  fpoRecords: FPORecord[],
  apuRecords: APURecord[],
  filters: SupplyDemandFilters,
): SupplyDemandResult {
  const cropFilter = filters.crop && filters.crop !== "all" ? normalizeSupplyCrop(filters.crop) : ""
  const districtFilter = filters.district && filters.district !== "all" ? filters.district.toLocaleLowerCase() : ""
  const filteredFpos = uniqueFpoRecords(fpoRecords).filter((record) => isActiveFpo(record as RawRecord) && (!districtFilter || districtOf(record as RawRecord).toLocaleLowerCase() === districtFilter))
  const filteredApus = uniqueApuRecords(apuRecords).filter((record) => !districtFilter || districtOf(record as RawRecord).toLocaleLowerCase() === districtFilter)
  const pools = filteredFpos.flatMap((record) => fpoPools(record as RawRecord)).filter((pool) => (!cropFilter || cropMatches(pool.crop, cropFilter)) && (!filters.pilotOnly || pool.pilotWilling))
  const sourceApus = filteredApus.map((record) => {
    const raw = record as RawRecord
    const allCrops = apuCrops(raw)
    const crops = allCrops.filter((crop) => !cropFilter || cropMatches(crop, cropFilter))
    const fullQuantities = apuQuantities(raw)
    const share = allCrops.length ? crops.length / allCrops.length : 0
    const quantities = { ...fullQuantities, need: fullQuantities.need * share, local: fullQuantities.local * share, imported: fullQuantities.imported * share, shortfall: fullQuantities.shortfall * share, unmet: fullQuantities.unmet * share }
    const { lat, lng } = location(raw)
    const flag = apuFlag(fullQuantities.need, fullQuantities.imported, fullQuantities.shortfall, fullQuantities.needMissing)
    return { raw, id: String(record.id), name: record.apuName, district: districtOf(raw), lat, lng, crops, multiCrop: allCrops.length > 1, ...quantities, flag }
  }).filter((apu) => apu.crops.length > 0)
  const orderedApus = [...sourceApus].sort((a, b) => Number(b.flag === "high") - Number(a.flag === "high") || b.imported - a.imported || b.shortfall - a.shortfall || a.name.localeCompare(b.name))
  const allocationsByApu = new Map<string, SupplyDemandAllocation[]>()
  const nearbyCountByApu = new Map<string, number>()

  for (const apu of orderedApus) {
    if (apu.flag === "unknown") continue
    const commodityNeed = apu.unmet / Math.max(apu.crops.length, 1)
    const nearbyCandidates = pools.filter((pool) => apu.crops.some((crop) => cropMatches(crop, pool.crop)) && apu.lat !== null && apu.lng !== null && pool.lat !== null && pool.lng !== null)
      .map((pool) => ({ pool, distanceKm: haversineKm(apu.lat!, apu.lng!, pool.lat!, pool.lng!) }))
      .filter((candidate) => candidate.distanceKm <= filters.maxDistanceKm)
    nearbyCountByApu.set(apu.id, new Set(nearbyCandidates.map(({ pool }) => pool.fpoId)).size)
    const allCandidates = nearbyCandidates.filter(({ pool }) => pool.leftQtl > 0)
    const chosen = allCandidates.sort((a, b) => a.distanceKm - b.distanceKm || b.pool.leftQtl - a.pool.leftQtl || Number(b.pool.pilotWilling) - Number(a.pool.pilotWilling))
    let remaining = commodityNeed
    const allocations = allocationsByApu.get(apu.id) || []
    for (const candidate of chosen) {
      if (remaining <= 0) break
      const matchedQtl = Math.min(remaining, candidate.pool.leftQtl)
      if (matchedQtl <= 0) continue
      candidate.pool.leftQtl -= matchedQtl
      remaining -= matchedQtl
      allocations.push({ fpoId: candidate.pool.fpoId, fpoName: candidate.pool.fpoName, crop: candidate.pool.crop, distanceKm: candidate.distanceKm, matchedQtl, fpoSurplusLeftQtl: candidate.pool.leftQtl, pilotWilling: candidate.pool.pilotWilling, quantityData: apu.quantitiesMissing ? "missing" : candidate.pool.estimated || apu.multiCrop ? "estimated" : "confirmed" })
    }
    allocationsByApu.set(apu.id, allocations)
  }

  const buyerIdsByFpo = new Map<string, Set<string>>()
  const apus = sourceApus.map((apu): ApuDemandMatch => {
    const allocations = allocationsByApu.get(apu.id) || []
    const matchedQtl = allocations.reduce((sum, allocation) => sum + allocation.matchedQtl, 0)
    const stillUnmetQtl = Math.max(0, apu.unmet - matchedQtl)
    allocations.forEach((allocation) => {
      const buyers = buyerIdsByFpo.get(allocation.fpoId) || new Set<string>()
      buyers.add(apu.id)
      buyerIdsByFpo.set(allocation.fpoId, buyers)
    })
    const status: GapStatus = apu.flag === "unknown" ? "unknown" : stillUnmetQtl > 0 ? (matchedQtl > 0 ? "partial" : apu.flag === "high" ? "high" : "balanced") : (matchedQtl > 0 ? "matched" : apu.flag === "high" ? "high" : "balanced")
    return {
      apuId: apu.id, apuName: apu.name, district: apu.district, lat: apu.lat, lng: apu.lng,
      crops: apu.crops, needQtl: apu.need, localQtl: apu.local, importedQtl: apu.imported,
      importedState: apu.importedState, shortfallQtl: apu.shortfall, unmetQtl: apu.unmet,
      matchedQtl, stillUnmetQtl, matchedPercent: apu.need > 0 ? Math.min(100, matchedQtl / apu.need * 100) : 100,
      flag: apu.flag, status, allocations, nearbyFpoCount: nearbyCountByApu.get(apu.id) || 0,
      quantityData: apu.quantitiesMissing ? "missing" : apu.multiCrop ? "estimated" : "confirmed",
    }
  })
  const fpos = filteredFpos.map((record): FpoSurplusMatch => {
    const raw = record as RawRecord
    const recordPools = pools.filter((pool) => pool.fpoId === String(record.id))
    const surplusQtl = recordPools.reduce((sum, pool) => sum + pool.totalQtl, 0)
    const surplusByCrop = recordPools.reduce<Record<string, number>>((totals, pool) => {
      totals[pool.crop] = (totals[pool.crop] || 0) + pool.totalQtl
      return totals
    }, {})
    const quantityData: QuantityDataStatus = recordPools.length === 0 ? "missing" : recordPools.some((pool) => pool.estimated) ? "estimated" : "confirmed"
    const surplusLeftQtl = recordPools.reduce((sum, pool) => sum + pool.leftQtl, 0)
    const buyerCount = buyerIdsByFpo.get(String(record.id))?.size || 0
    const { lat, lng } = location(raw)
    const status: GapStatus = buyerCount === 0 ? "no-buyer" : surplusLeftQtl > 0.000001 ? "surplus" : "matched"
    return { fpoId: String(record.id), fpoName: record.fpoName, district: districtOf(raw), lat, lng, crops: recordPools.map((pool) => pool.crop), surplusQtl, surplusByCrop, surplusLeftQtl, quantityData, pilotWilling: isPilotWilling(raw), status, buyerCount }
  })

  const cropMap = new Map<string, SupplyDemandResult["cropSummary"][number]>()
  for (const apu of apus) {
    for (const crop of apu.crops) {
      const record = cropMap.get(crop) || { crop, demandQtl: 0, supplyQtl: 0, importedQtl: 0, unmetQtl: 0, matchedQtl: 0 }
      const share = Math.max(apu.crops.length, 1)
      record.demandQtl += apu.needQtl / share
      record.importedQtl += apu.importedQtl / share
      record.unmetQtl += apu.stillUnmetQtl / share
      record.matchedQtl += apu.matchedQtl / share
      cropMap.set(crop, record)
    }
  }
  for (const pool of pools) {
    const record = cropMap.get(pool.crop) || { crop: pool.crop, demandQtl: 0, supplyQtl: 0, importedQtl: 0, unmetQtl: 0, matchedQtl: 0 }
    record.supplyQtl += pool.totalQtl
    cropMap.set(pool.crop, record)
  }
  const cropSummary = [...cropMap.values()].sort((a, b) => (b.unmetQtl - a.unmetQtl) || a.crop.localeCompare(b.crop))
  const demandQtl = apus.reduce((sum, apu) => sum + apu.needQtl, 0)
  const importedQtl = apus.reduce((sum, apu) => sum + apu.importedQtl, 0)
  const shortfallQtl = apus.reduce((sum, apu) => sum + apu.shortfallQtl, 0)
  const unmetTotal = apus.reduce((sum, apu) => sum + apu.unmetQtl, 0)
  const matchedTotal = apus.reduce((sum, apu) => sum + apu.matchedQtl, 0)
  const distanceRows = apus.flatMap((apu) => apu.allocations.map((allocation) => ({ distance: allocation.distanceKm, amount: allocation.matchedQtl })))
  const totalDistanceAmount = distanceRows.reduce((sum, row) => sum + row.amount, 0)
  return {
    apus, fpos, cropSummary,
    kpis: {
      demandQtl, surplusQtl: pools.reduce((sum, pool) => sum + pool.totalQtl, 0), importedQtl,
      importedPercent: demandQtl ? importedQtl / demandQtl * 100 : 0,
      shortfallQtl, matchedPercent: unmetTotal ? Math.min(100, matchedTotal / unmetTotal * 100) : 100,
      averageDistanceKm: totalDistanceAmount ? distanceRows.reduce((sum, row) => sum + row.distance * row.amount, 0) / totalDistanceAmount : null,
      noBuyerFpos: fpos.filter((fpo) => fpo.surplusQtl > 0 && fpo.buyerCount === 0).length,
      noNearbyApus: apus.filter((apu) => apu.nearbyFpoCount === 0).length,
      topGaps: cropSummary.slice(0, 3).map((crop) => ({ crop: crop.crop, qtl: crop.unmetQtl })),
    },
  }
}
