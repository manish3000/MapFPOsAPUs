import commodityMaster from "../../backend/app/data/commodity_master.json"

export type CommodityKind = "crop" | "raw_material" | "processed_product" | "non_commodity" | "group" | "unknown" | "ambiguous"
export type CommodityResolution = {
  raw: string
  id: string | null
  name: string
  group: string | null
  kind: CommodityKind
  status: "matched" | "ambiguous" | "unknown" | "empty"
  candidates: string[]
}

export const commodityGroups = commodityMaster.groups
export const commodityItems = commodityMaster.items
const ambiguousAliases = commodityMaster.ambiguous_aliases as Record<string, string[]>
const itemById = new Map(commodityItems.map(item => [item.id, item]))

function commodityKey(value: string): string {
  return value.normalize("NFKD").toLocaleLowerCase().replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ")
}

const groupAliasToId = new Map<string, string>()
for (const group of commodityGroups) {
  groupAliasToId.set(commodityKey(group.id.replace(/_/g, " ")), group.id)
  groupAliasToId.set(commodityKey(group.name), group.id)
}

const aliasToId = new Map<string, string | null>()
for (const item of commodityItems) {
  for (const alias of [item.id.replace(/_/g, " "), item.name, ...item.aliases]) {
    const key = commodityKey(alias)
    if (aliasToId.has(key) && aliasToId.get(key) !== item.id) aliasToId.set(key, null)
    else aliasToId.set(key, item.id)
  }
}
for (const alias of Object.keys(commodityMaster.ambiguous_aliases)) aliasToId.set(commodityKey(alias), null)

function distanceOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let row = 1; row <= a.length; row += 1) {
    const current = [row]
    for (let col = 1; col <= b.length; col += 1) current.push(Math.min(current[col - 1] + 1, previous[col] + 1, previous[col - 1] + (a[row - 1] === b[col - 1] ? 0 : 1)))
    previous = current
  }
  return previous[b.length] <= 1
}

export function resolveCommodity(value: unknown, context?: "crop" | "raw_material"): CommodityResolution {
  const raw = String(value ?? "").trim()
  const key = commodityKey(raw)
  if (!key) return { raw, id: null, name: raw, group: null, kind: "unknown", status: "empty", candidates: [] }
  const groupId = groupAliasToId.get(key)
  if (groupId) return { raw, id: groupId, name: commodityGroups.find(group => group.id === groupId)!.name, group: groupId, kind: "group", status: "matched", candidates: [] }
  const id = aliasToId.get(key)
  if (id === null) return { raw, id: null, name: raw, group: null, kind: "ambiguous", status: "ambiguous", candidates: ambiguousAliases[key] || [] }
  if (id === undefined) {
    const candidates = [...new Set([...aliasToId.entries()].filter(([alias, value]) => value && alias.length >= 5 && distanceOne(key, alias)).map(([, value]) => value!))].sort()
    return { raw, id: null, name: raw, group: null, kind: "unknown", status: candidates.length ? "ambiguous" : "unknown", candidates }
  }
  const item = itemById.get(id)!
  const kind = (context === "raw_material" && item.kind === "crop" ? "raw_material" : item.kind) as CommodityKind
  return { raw, id, name: item.name, group: item.group, kind, status: "matched", candidates: [] }
}

export function normalizeCommodity(value: unknown, context?: "crop" | "raw_material"): string {
  const result = resolveCommodity(value, context)
  if (result.status === "matched") return result.kind === "crop" || result.kind === "raw_material" ? result.id! : `${result.kind}:${result.id}`
  return commodityKey(String(value ?? "")).replace(/ /g, "_")
}

export function commodityLabel(value: string): string {
  const id = value.includes(":") ? value.split(":").at(-1)! : normalizeCommodity(value)
  const item = itemById.get(id)
  return item?.name || value.replace(/_/g, " ").replace(/\b\w/g, letter => letter.toLocaleUpperCase())
}

export function commodityGroup(value: string): string | null {
  const key = commodityKey(value)
  return groupAliasToId.get(key) ?? itemById.get(normalizeCommodity(value))?.group ?? null
}

export function commodityGroupLabel(groupId: string): string {
  return commodityGroups.find(group => group.id === groupId)?.name || groupId
}

export function isMatchableCommodity(value: unknown, context: "crop" | "raw_material" = "crop"): boolean {
  const result = resolveCommodity(value, context)
  return result.status === "matched" && (result.kind === "crop" || result.kind === "raw_material")
}
