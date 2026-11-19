/** Consistent presentation of optional spreadsheet and registry values. */
export function detailText(value: unknown, fallback = "Not provided"): string {
  if (value == null) return fallback
  if (typeof value === "number" && !Number.isFinite(value)) return fallback
  if (typeof value === "boolean") return value ? "Yes" : "No"
  const text = Array.isArray(value) ? value.map(item => detailText(item, "")).filter(Boolean).join(", ") : String(value).trim()
  return /^(?:|[-–—]|n\/?a|none|null|nan|not available)$/i.test(text) ? fallback : text
}

export function detailFlag(value: unknown): string {
  const text = detailText(value, "").toLowerCase()
  if (["yes", "y", "true", "1"].includes(text)) return "Yes"
  if (["no", "n", "false", "0"].includes(text)) return "No"
  return "Not provided"
}

export function recordSourceLabel(record: { isSample?: boolean; recordSource?: string }): string {
  if (record.isSample || record.recordSource === "sample") return "Sample data"
  return ({ imported: "Imported record", manual: "Manual record", official: "Official record" } as Record<string, string>)[record.recordSource || ""] || "Source not provided"
}

export function contactPhones(...values: unknown[]): string[] {
  for (const value of values) {
    const phones = detailText(value, "").match(/\+?\d[\d ().-]{5,}\d/g) || []
    const valid = [...new Set(phones.map(phone => phone.replace(/[^\d+]/g, "")).filter(phone => /^\+?\d{7,15}$/.test(phone)))]
    if (valid.length) return valid
  }
  return []
}
