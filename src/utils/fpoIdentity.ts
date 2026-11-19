/** Crop rows share an organization when both its registration and name match. */
export function fpoIdentityKey(row: Record<string, unknown>, fallback = ""): string {
  const normalize = (value: unknown) => String(value ?? "").toLowerCase().replace(/[^\p{L}\p{N}_]/gu, "")
  const name = normalize(row.fpoName)
  const registration = normalize(row.registrationNumber)
  if (name && registration && !["na", "nil", "none", "notavailable", "notprovided", "notapplicable", "0"].includes(registration)) return JSON.stringify(["registered", registration, name])
  return name ? JSON.stringify(["location", name, normalize(row.district), normalize(row.block)]) : fallback
}
