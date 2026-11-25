/** Convert original mass strings only. Bare numbers never imply KG. */
const units: Record<string, number> = {
  kg: 1, kgs: 1, kilogram: 1, kilograms: 1, kilo: 1,
  g: .001, gm: .001, gms: .001, gram: .001, grams: .001,
  quintal: 100, quintals: 100, qtl: 100, qtls: 100, qntl: 100, qnt: 100, qun: 100,
  ton: 1000, tons: 1000, tonne: 1000, tonnes: 1000, tonn: 1000, mt: 1000,
  "metric ton": 1000, "metric tons": 1000, "metric tonne": 1000, "metric tonnes": 1000,
}
export const weightFields = ["produceQuantity", "availableQuantityForSale", "procurementQuantity", "processingCapacity", "rawMaterialRequirements"]

export function sourceWeightUnit(sourceData: unknown, field: string): string | undefined {
  if (!sourceData || typeof sourceData !== "object") return undefined
  const fieldPatterns: Record<string, RegExp> = {
    rawMaterialRequirements: /yearly\s*need.*raw\s*material|raw\s*material\s*requirements?/i,
    procurementQuantity: /raw\s*material\s*procur?red\s*from\s*c\.?g\.?|procurement\s*quantity/i,
    processingCapacity: /production\s*capacity|processing\s*capacity/i,
    produceQuantity: /annual\s*production\s*quantity|produce\s*quantity/i,
    availableQuantityForSale: /available\s*quantity\s*for\s*sale/i,
  }
  const pattern = fieldPatterns[field]
  if (!pattern) return undefined
  for (const key of Object.keys(sourceData)) {
    const match = key.match(/\(\s*(?:in\s+)?(kg|kgs|grams?|g|quintals?|qtls?|qntls?|tonnes?|tons?|mts?)\s*\)/i)
    if (pattern.test(key) && match) return match[1]
  }
  return undefined
}

export function recordWeightKg(record: Record<string, unknown>, field: string): number | null {
  const explicitUnit = record[`${field}Unit`] as string | undefined
  if (explicitUnit) return weightKg(record[field], explicitUnit)
  return weightKg(record[field]) ?? weightKg(record[field], sourceWeightUnit(record.sourceData, field))
}
export function weightKg(value: unknown, separateUnit?: string): number | null {
  const match = String(value ?? "").trim().match(/^((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)\s*([a-z]+(?:\s+[a-z]+)*\.?)?$/i)
  if (!match) return null
  const embedded = (match[2] || "").toLowerCase().replace(/\.$/, "").replace(/\s+/g, " ")
  const separate = (separateUnit || "").trim().toLowerCase().replace(/\.$/, "").replace(/\s+/g, " ")
  if (embedded && separate && units[embedded] !== units[separate]) return null
  const factor = units[embedded || separate]
  if (factor === undefined) return null
  const decimals = (match[1].split(".")[1] || "").replace(/0+$/, "").length
  if (decimals - Math.log10(factor) > 6) return null
  const kg = Number(match[1].replace(/,/g, "")) * factor
  return Number.isFinite(kg) && kg < 1e18 ? kg : null
}
export function formatWeight(value: unknown, separateUnit?: string): string {
  const kg = weightKg(value, separateUnit)
  if (kg !== null) return `${kg.toLocaleString("en-IN", { maximumFractionDigits: 6 })} KG`
  return value === null || value === undefined || String(value).trim() === "" ? "—" : "Unit/value needs review"
}
export function weightRecordKg(record: Record<string, unknown>, field: string): number | null {
  // Raw source is deliberately used to keep unsaved edits and persisted values consistent.
  return weightKg(record[field])
}

export function kgView<T>(record: T): T {
  const result = { ...record } as Record<string, unknown>
  for (const field of weightFields) {
    const kg = recordWeightKg(result, field)
    result[field] = kg === null ? "Unit/value needs review" : `${kg} KG`
  }
  return result as T
}
