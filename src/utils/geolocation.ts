import { BLOCK_COORDINATES, PINCODE_DIRECTORY, DISTRICT_COORDINATES } from "../admin/components/geoData"

export interface CoordinateResult {
  lat: number
  lng: number
  source: "coordinates" | "village" | "pincode" | "block" | "city" | "district" | "default"
}

/**
 * Extracts a 6-digit Indian Postal PIN code from an address or text string
 */
export function extractPincode(text?: string | null): string | null {
  if (!text) return null
  const clean = String(text).trim()
  const match = clean.match(/\b([1-9]\d{5})\b/)
  return match ? match[1] : null
}

/**
 * Resolve in order of precision: explicit coordinates, village/locality, PIN,
 * block/tehsil, then city/town and district.
 */
export function resolveMarkerCoordinates(item: {
  x?: number
  y?: number
  latitude?: number
  longitude?: number
  pincode?: string
  address?: string
  fpoAddress?: string
  district?: string
  city?: string
  village?: string
  locality?: string
  block?: string
  state?: string
}): CoordinateResult {
  const rawLat = item.y !== undefined ? item.y : item.latitude
  const rawLng = item.x !== undefined ? item.x : item.longitude
  const normalized = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]/g, "")
  const blockName = item.block ? normalized(item.block) : ""
  const blockCoords = Object.entries(BLOCK_COORDINATES).find(([name]) => normalized(name) === blockName)?.[1]
  const districtName = item.district ? normalized(item.district) : ""
  const districtCoords = Object.entries(DISTRICT_COORDINATES).find(([name]) => normalized(name) === districtName)?.[1]

  // 1. Primary: Check valid explicit latitude and longitude
  const isDefaultImportedPlaceholder =
    typeof rawLat === "number" &&
    typeof rawLng === "number" &&
    Math.abs(rawLat - 21.25) < 0.000001 &&
    Math.abs(rawLng - 81.63) < 0.000001
  const isDistrictCenterPlaceholder =
    Boolean(blockCoords && districtCoords) &&
    typeof rawLat === "number" && typeof rawLng === "number" &&
    Math.abs(rawLat - districtCoords!.lat) < 0.0002 &&
    Math.abs(rawLng - districtCoords!.lng) < 0.0002

  const hasValidCoordinates =
    !isDefaultImportedPlaceholder &&
    !isDistrictCenterPlaceholder &&
    typeof rawLat === "number" &&
    !isNaN(rawLat) &&
    rawLat !== 0 &&
    typeof rawLng === "number" &&
    !isNaN(rawLng) &&
    rawLng !== 0 &&
    rawLat >= 5 &&
    rawLat <= 38 &&
    rawLng >= 68 &&
    rawLng <= 98

  if (hasValidCoordinates) {
    return {
      lat: rawLat,
      lng: rawLng,
      source: "coordinates",
    }
  }

  const localPlaceCoordinates = (placeName?: string) => {
    if (!placeName?.trim()) return null
    const place = normalized(placeName)
    if (!place) return null
    // Match known postal-office/locality names in the bundled coordinate
    // directory. This provides a locality-level point without network access.
    const match = Object.values(PINCODE_DIRECTORY).find((entry) => {
      const areaName = normalized(entry.area.split("/")[0].replace(/\b(?:ho|so|bo)\b/gi, ""))
      return areaName === place || (areaName.length >= 4 && place === areaName)
    })
    return match ? { lat: match.lat, lng: match.lng } : null
  }

  // 2. Village / locality: exact match against known postal locality points.
  const addressParts = (item.address || item.fpoAddress || "").split(",").map((part) => part.trim()).filter(Boolean)
  const addressLocality = addressParts[0]
  for (const locality of [item.village, item.locality, addressLocality]) {
    const placeCoords = localPlaceCoordinates(locality)
    if (placeCoords) return { ...placeCoords, source: "village" }
  }

  // When imported coordinates are only the district center (or absent), use a
  // representative point inside the recorded block so units do not pile up at
  // the district headquarters. Exact village/locality matches still take priority.
  const blockLocality = localPlaceCoordinates(item.block)
  if (blockLocality) return { ...blockLocality, source: "block" }
  if (blockCoords) return { ...blockCoords, source: "block" }

  // 3. PIN code lookup (explicit or extracted from address string).
  let pin = item.pincode ? String(item.pincode).trim().replace(/[^0-9]/g, "") : ""
  if (!/^[1-9]\d{5}$/.test(pin)) {
    const addr = item.address || item.fpoAddress || ""
    const match = addr.match(/\b([1-9]\d{5})\b/)
    pin = match?.[1] || ""
  }

  if (/^[1-9]\d{5}$/.test(pin)) {
    // A. Check exact PIN in verified directory
    const pinData = PINCODE_DIRECTORY[pin]
    if (pinData && pinData.lat && pinData.lng) {
      return {
        lat: pinData.lat,
        lng: pinData.lng,
        source: "pincode",
      }
    }

    // B. Chhattisgarh Postal Circle sub-prefix mapping (49xxxx)
    if (pin.startsWith("49")) {
      const prefix = pin.slice(0, 3)
      const lastDigits = parseInt(pin.slice(3), 10) || 100
      // Micro offset derived from PIN code digits to disperse nearby offices (~1-3 km)
      const offsetLat = ((lastDigits % 30) - 15) * 0.003
      const offsetLng = (((lastDigits * 7) % 30) - 15) * 0.003

      let baseCoords = { lat: 21.2514, lng: 81.6296 } // Raipur default
      if (prefix === "492") baseCoords = { lat: 21.2514, lng: 81.6296 } // Raipur
      else if (prefix === "491") baseCoords = { lat: 21.1904, lng: 81.2849 } // Durg / Rajnandgaon
      else if (prefix === "493") baseCoords = { lat: 21.4500, lng: 81.8500 } // Baloda Bazar / Mahasamund
      else if (prefix === "494") baseCoords = { lat: 19.0744, lng: 82.0076 } // Bastar / Jagdalpur / Sukma
      else if (prefix === "495") baseCoords = { lat: 22.0796, lng: 82.1391 } // Bilaspur / Korba
      else if (prefix === "496") baseCoords = { lat: 21.8974, lng: 83.3950 } // Raigarh / Jashpur
      else if (prefix === "497") baseCoords = { lat: 23.1197, lng: 83.1989 } // Surguja / Ambikapur / Koriya

      return {
        lat: Number((baseCoords.lat + offsetLat).toFixed(4)),
        lng: Number((baseCoords.lng + offsetLng).toFixed(4)),
        source: "pincode",
      }
    }
  }

  // 5. City / town fallback, then district as the broadest available point.
  const addressCity = [...addressParts].reverse().map((part) => part.replace(/\b[1-9]\d{5}\b/g, "").replace(/[-–]+\s*$/, "").trim()).find(
    (part) => part && normalized(part) !== normalized(item.state || "") && !/^india$/i.test(part),
  )
  for (const [placeName, source] of [[item.city || addressCity, "city"], [item.district, "district"]] as const) {
    if (!placeName) continue
    const localCoords = localPlaceCoordinates(placeName)
    if (localCoords) return { ...localCoords, source }
    const normalizedPlace = normalized(placeName)
    const placeCoords = DISTRICT_COORDINATES[placeName.trim()] || Object.entries(DISTRICT_COORDINATES).find(
      ([key]) => {
        const normalizedKey = normalized(key)
        return normalizedKey === normalizedPlace || normalizedPlace.startsWith(normalizedKey)
      },
    )?.[1]
    if (placeCoords) return { lat: placeCoords.lat, lng: placeCoords.lng, source }
  }

  // 4. Default: Center of Chhattisgarh
  return {
    lat: 21.2514,
    lng: 81.6296,
    source: "default",
  }
}
