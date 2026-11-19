import { BLOCK_COORDINATES, PINCODE_DIRECTORY, DISTRICT_COORDINATES, getBlocksForDistrict } from "../admin/components/geoData"

export interface CoordinateResult {
  lat: number | null
  lng: number | null
  source: "verified_coordinates" | "coordinates" | "village_pin_district" | "village_district" | "pincode" | "block" | "district" | "state" | "unavailable"
  accuracy: "verified" | "high" | "medium" | "approximate" | "unavailable"
  verified: boolean
  routeable: boolean
  label: string
}

export type RoutableOrganization = Parameters<typeof resolveMarkerCoordinates>[0] & {
  name?: string
  registrationNumber?: string
  type?: string
  registeredAddress?: string
}

const GEOCODE_CACHE_KEY = "fpo-apu-geocode-cache-v1"
const geocodeCache = new Map<string, CoordinateResult>()
let lastGeocodeRequestAt = 0
let geocodeQueue: Promise<void> = Promise.resolve()

function coordinateCacheKey(item: RoutableOrganization): string {
  const addressParts = (item.address || item.fpoAddress || item.registeredAddress || "").split(",").map((part) => part.trim()).filter(Boolean)
  return [
    item.registrationNumber || item.name || "",
    item.village || item.locality || addressParts[0] || "",
    item.pincode || extractPincode(item.address || item.fpoAddress || item.registeredAddress),
    item.block || "",
    item.tehsil || "",
    item.district || "",
    item.state || "",
  ].map((part) => normalize(String(part || ""))).join("|")
}

function readCachedCoordinates(item: RoutableOrganization): CoordinateResult | null {
  const key = coordinateCacheKey(item)
  const memoryValue = geocodeCache.get(key)
  if (memoryValue) return memoryValue
  try {
    const storage = JSON.parse(localStorage.getItem(GEOCODE_CACHE_KEY) || "{}") as Record<string, CoordinateResult>
    const storedValue = storage[key]
    if (storedValue && Number.isFinite(storedValue.lat) && Number.isFinite(storedValue.lng)) {
      geocodeCache.set(key, storedValue)
      return storedValue
    }
  } catch {
    // Storage may be unavailable in private browsing; the in-memory cache remains useful.
  }
  return null
}

function cacheCoordinates(item: RoutableOrganization, result: CoordinateResult): void {
  const key = coordinateCacheKey(item)
  geocodeCache.set(key, result)
  try {
    const storage = JSON.parse(localStorage.getItem(GEOCODE_CACHE_KEY) || "{}") as Record<string, CoordinateResult>
    storage[key] = result
    localStorage.setItem(GEOCODE_CACHE_KEY, JSON.stringify(storage))
  } catch {
    // Continue without persistent caching when browser storage is unavailable.
  }
}

const compactText = (value: string) => normalize(value)
const textMatches = (candidate: string, expected: string) => {
  const normalizedCandidate = compactText(candidate)
  const normalizedExpected = compactText(expected)
  return Boolean(normalizedCandidate && normalizedExpected && (
    normalizedCandidate === normalizedExpected ||
    normalizedCandidate.includes(normalizedExpected) ||
    normalizedExpected.includes(normalizedCandidate)
  ))
}

function isCrossValidatedResult(
  address: Record<string, string | undefined>,
  displayName: string,
  item: RoutableOrganization,
  required: { village?: string; pincode?: string; block?: string; tehsil?: string },
): boolean {
  if (address.country && !textMatches(address.country, "India")) return false
  const district = item.district?.trim()
  const districtParts = [address.state_district, address.district, address.county, address.city_district, address.municipality, address.city]
    .filter((part): part is string => Boolean(part))
  if (district && districtParts.length && !districtParts.some((part) => textMatches(part, district))) return false
  if (district && !districtParts.length && !textMatches(displayName, district)) return false

  if (item.state?.trim() && address.state && !textMatches(address.state, item.state)) return false
  if (required.pincode) {
    const resultPin = address.postcode?.replace(/\D/g, "")
    if (resultPin && resultPin !== required.pincode) return false
    if (!resultPin && !displayName.includes(required.pincode)) return false
  }
  if (required.village) {
    const villageParts = [address.village, address.hamlet, address.locality, address.suburb, address.neighbourhood, address.town, address.city]
      .filter((part): part is string => Boolean(part))
    if (villageParts.length && !villageParts.some((part) => textMatches(part, required.village!))) return false
    if (!villageParts.length && !textMatches(displayName, required.village)) return false
  }
  for (const [key, expected] of [["block", required.block], ["tehsil", required.tehsil]] as const) {
    if (!expected) continue
    const adminParts = [address.subdistrict, address.county, address.municipality, address.city_district, address.town, address.city]
      .filter((part): part is string => Boolean(part))
    if (adminParts.length && !adminParts.some((part) => textMatches(part, expected)) && textMatches(displayName, expected) === false) {
      // Administrative levels are inconsistent across OSM records. Only reject
      // when an explicit level contradicts the requested block/tehsil.
      const explicit = key === "tehsil" ? address.subdistrict : address.municipality || address.subdistrict
      if (explicit && !textMatches(explicit, expected)) return false
    }
  }
  return true
}

interface GeocodeCandidate {
  lat: string
  lon: string
  display_name: string
  address?: Record<string, string | undefined>
}

interface GeocodeTier {
  query: string
  source: CoordinateResult["source"]
  label: string
  required: { village?: string; pincode?: string; block?: string; tehsil?: string }
}

async function waitForGeocodeSlot(signal?: AbortSignal): Promise<void> {
  let release!: () => void
  const previous = geocodeQueue
  geocodeQueue = new Promise<void>((resolve) => { release = resolve })
  await previous
  try {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError")
    const waitMs = Math.max(0, 1100 - (Date.now() - lastGeocodeRequestAt))
    if (waitMs > 0) {
      await new Promise<void>((resolve, reject) => {
        const timer = globalThis.setTimeout(() => {
          signal?.removeEventListener("abort", onAbort)
          resolve()
        }, waitMs)
        const onAbort = () => {
          globalThis.clearTimeout(timer)
          reject(new DOMException("Aborted", "AbortError"))
        }
        signal?.addEventListener("abort", onAbort, { once: true })
      })
    }
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError")
    lastGeocodeRequestAt = Date.now()
  } finally {
    release()
  }
}

async function nominatimSearch(
  query: string,
  signal?: AbortSignal,
): Promise<GeocodeCandidate[]> {
  await waitForGeocodeSlot(signal)
  const baseUrl = (import.meta.env.VITE_GEOCODER_BASE_URL || "https://nominatim.openstreetmap.org").replace(/\/+$/, "")
  const url = new URL(`${baseUrl}/search`)
  url.search = new URLSearchParams({ q: query, format: "jsonv2", addressdetails: "1", limit: "5", countrycodes: "in" }).toString()
  const response = await fetch(url, { signal, headers: { Accept: "application/json" }, referrerPolicy: "origin" })
  if (!response.ok) throw new Error(`Geocoding failed (${response.status})`)
  return await response.json() as GeocodeCandidate[]
}

function estimatedResult(
  lat: number,
  lng: number,
  source: CoordinateResult["source"],
  accuracy: CoordinateResult["accuracy"],
  detail: string,
  provider = "",
): CoordinateResult {
  return {
    lat,
    lng,
    source,
    accuracy,
    verified: false,
    routeable: true,
    label: `Estimated location${provider ? ` · ${provider}` : ""} · ${detail}`,
  }
}

/** Resolve a real GPS point or a clearly identified approximate address point for routing. */
export async function resolveRoutableCoordinates(
  item: RoutableOrganization,
  options: { signal?: AbortSignal; geocode?: boolean } = {},
): Promise<CoordinateResult> {
  const direct = resolveMarkerCoordinates(item)
  if (direct.source === "verified_coordinates") return direct
  const cached = readCachedCoordinates(item)
  if (cached) return cached

  const addressParts = (item.address || item.fpoAddress || item.registeredAddress || "").split(",").map((part) => part.trim()).filter(Boolean)
  const village = (item.village || item.locality || addressParts[0] || "").trim()
  const district = (item.district || "").trim()
  const pin = String(item.pincode || extractPincode(item.address || item.fpoAddress || item.registeredAddress) || "").replace(/\D/g, "")
  const block = (item.block || "").trim()
  const tehsil = (item.tehsil || "").trim()
  const state = (item.state || "Chhattisgarh").trim()
  const locationTiers: GeocodeTier[] = []
  if (village && pin && district) locationTiers.push({ query: [village, pin, district, state, "India"].join(", "), source: "village_pin_district", label: "Village + PIN + District", required: { village, pincode: pin } })
  if (village && district) locationTiers.push({ query: [village, district, state, "India"].join(", "), source: "village_district", label: "Village + District", required: { village } })
  if (pin && district) locationTiers.push({ query: [pin, district, state, "India"].join(", "), source: "pincode", label: "PIN + District", required: { pincode: pin } })
  if (block && district) locationTiers.push({ query: [block, district, state, "India"].join(", "), source: "block", label: "Block + District", required: { block } })
  if (tehsil && district) locationTiers.push({ query: [tehsil, district, state, "India"].join(", "), source: "block", label: "Tehsil + District", required: { tehsil } })
  if (district) locationTiers.push({ query: [district, state, "India"].join(", "), source: "district", label: "District representative point", required: {} })

  if (options.geocode !== false) {
    for (const tier of locationTiers) {
      try {
        const candidates = await nominatimSearch(tier.query, options.signal)
        const match = candidates.find((candidate) => {
          const lat = Number(candidate.lat)
          const lng = Number(candidate.lon)
          return Number.isFinite(lat) && Number.isFinite(lng) && lat >= 5 && lat <= 38 && lng >= 68 && lng <= 98
            && isCrossValidatedResult(candidate.address || {}, candidate.display_name || "", item, tier.required)
        })
        if (!match) continue
        const result = estimatedResult(Number(match.lat), Number(match.lon), tier.source, tier.source === "district" || tier.source === "block" ? "approximate" : "high", tier.label, "OpenStreetMap")
        cacheCoordinates(item, result)
        return result
      } catch (error) {
        if (options.signal?.aborted) throw error
        // Try the next, less specific location tier if this query fails.
      }
    }
  }

  // The bundled PIN/block/district reference points are explicitly approximate;
  // they are valid route fallbacks when OSM has no better geocoded result.
  if (direct.lat !== null && direct.lng !== null && !["state", "unavailable"].includes(direct.source)) {
    const fallback = estimatedResult(direct.lat, direct.lng, direct.source, direct.accuracy, direct.label)
    cacheCoordinates(item, fallback)
    return fallback
  }
  return unavailable
}

export function extractPincode(text?: string | null): string | null {
  if (!text) return null
  const match = String(text).trim().match(/\b([1-9]\d{5})\b/)
  return match?.[1] || null
}

const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/[^a-z0-9]/g, "")

function coordinateResult(lat: number, lng: number, source: CoordinateResult["source"], accuracy: CoordinateResult["accuracy"], label: string, verified = false): CoordinateResult {
  return {
    lat,
    lng,
    source,
    accuracy,
    verified,
    // This synchronous resolver marks approximate points for display only.
    // The async route resolver may explicitly allow them with an estimated label.
    routeable: source === "verified_coordinates" || source === "coordinates",
    label,
  }
}

const unavailable: CoordinateResult = {
  lat: null,
  lng: null,
  source: "unavailable",
  accuracy: "unavailable",
  verified: false,
  routeable: false,
  label: "Location unavailable",
}

/**
 * Resolve the best synchronous map point. Approximate references are labeled
 * and remain non-routeable here; the async route resolver handles estimates.
 */
export function resolveMarkerCoordinates(item: {
  x?: number | null
  y?: number | null
  latitude?: number | null
  longitude?: number | null
  pincode?: string
  address?: string
  fpoAddress?: string
  district?: string
  city?: string
  village?: string
  locality?: string
  block?: string
  tehsil?: string
  state?: string
  locationVerified?: boolean
  locationSource?: string
  name?: string
  registrationNumber?: string
  type?: string
  registeredAddress?: string
}): CoordinateResult {
  const rawLat = item.y !== undefined ? item.y : item.latitude
  const rawLng = item.x !== undefined ? item.x : item.longitude
  const validCoordinates = typeof rawLat === "number" && Number.isFinite(rawLat) && rawLat >= 5 && rawLat <= 38
    && typeof rawLng === "number" && Number.isFinite(rawLng) && rawLng >= 68 && rawLng <= 98
    && !(Math.abs(rawLat - 21.25) < 0.000001 && Math.abs(rawLng - 81.63) < 0.000001)
  const district = normalize(item.district || "")
  const address = item.address || item.fpoAddress || item.registeredAddress
  const pin = String(item.pincode || extractPincode(address) || "").replace(/\D/g, "")
  const addressParts = (address || "").split(",").map((part) => part.trim()).filter(Boolean)
  const village = item.village || item.locality || addressParts[0] || ""

  if (validCoordinates && item.locationVerified === true) {
    return coordinateResult(rawLat as number, rawLng as number, "verified_coordinates", "verified", "Verified GPS coordinates", true)
  }

  const cachedCoordinates = readCachedCoordinates(item)
  if (cachedCoordinates) return cachedCoordinates

  const findLocality = (name: string, requirePin: boolean) => {
    const locality = normalize(name)
    if (!locality) return null
    return Object.values(PINCODE_DIRECTORY).find((entry) => {
      const areaTokens = entry.area.split(/[\/;,]/).map(normalize).filter(Boolean)
      const localityMatches = areaTokens.some((area) => area === locality || (locality.length >= 4 && (area.includes(locality) || locality.includes(area))))
      const districtMatches = !district || normalize(entry.district).includes(district) || district.includes(normalize(entry.district))
      return localityMatches && districtMatches && (!requirePin || (pin.length === 6 && entry.pincode === pin))
    }) || null
  }

  const villageAndPin = findLocality(village, true)
  if (villageAndPin?.lat !== null && villageAndPin?.lng !== null && villageAndPin) return coordinateResult(villageAndPin.lat, villageAndPin.lng, "village_pin_district", "medium", "Village matched to PIN reference point")

  const villageAndDistrict = findLocality(village, false)
  if (villageAndDistrict?.lat !== null && villageAndDistrict?.lng !== null && villageAndDistrict) return coordinateResult(villageAndDistrict.lat, villageAndDistrict.lng, "village_district", "medium", "Village matched to local reference point")

  // Explicit but unverified coordinates are retained after the stronger
  // village joins and before broad PIN/block/district representatives.
  if (validCoordinates && !["pincode", "block", "district", "state", "unavailable"].includes(item.locationSource || "")) {
    return coordinateResult(rawLat as number, rawLng as number, "coordinates", "medium", "Provided coordinates · unverified")
  }

  if (/^[1-9]\d{5}$/.test(pin)) {
    const pinData = PINCODE_DIRECTORY[pin]
    const districtMatches = !district || !pinData || normalize(pinData.district).includes(district) || district.includes(normalize(pinData.district))
    if (pinData && districtMatches && pinData.lat !== null && pinData.lng !== null) return coordinateResult(pinData.lat, pinData.lng, "pincode", "medium", `PIN ${pin} reference point`)
  }

  const blockOrTehsil = item.block || item.tehsil
  if (blockOrTehsil) {
    const blockName = normalize(blockOrTehsil)
    const blockPoint = Object.entries(BLOCK_COORDINATES).find(([name]) => normalize(name) === blockName)?.[1]
    const districtBlocks = getBlocksForDistrict(item.district)
    const districtValidated = !item.district || districtBlocks.some((name) => normalize(name) === blockName)
    if (blockPoint && districtValidated) return coordinateResult(blockPoint.lat, blockPoint.lng, "block", "approximate", `${item.block ? "Block" : "Tehsil"} representative point`)
  }

  if (item.district) {
    const districtPoint = DISTRICT_COORDINATES[item.district.trim()] || Object.entries(DISTRICT_COORDINATES).find(([name]) => normalize(name) === district)?.[1]
    if (districtPoint) return coordinateResult(districtPoint.lat, districtPoint.lng, "district", "approximate", "District representative point")
  }

  if (normalize(item.state || "") === "chhattisgarh") {
    // Centroid of the bundled Chhattisgarh state boundary, not an organization point.
    return coordinateResult(21.265687, 82.041018, "state", "approximate", "Chhattisgarh state representative point")
  }

  return unavailable
}
