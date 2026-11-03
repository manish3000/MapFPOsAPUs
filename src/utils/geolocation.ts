import { PINCODE_DIRECTORY, DISTRICT_COORDINATES } from "../admin/components/geoData"

export interface CoordinateResult {
  lat: number
  lng: number
  source: "coordinates" | "pincode" | "district" | "default"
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
 * Resolves marker location:
 * - Primary Source: Latitude and Longitude (if valid geographic numbers)
 * - Fallback 1: Postal PIN code directory lookup (from item.pincode OR extracted from address)
 * - Fallback 2: Regional postal sub-circle mapping for 6-digit Indian PIN codes
 * - Fallback 3: District / Block centroid coordinates
 * - Fallback 4: State center coordinates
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
  block?: string
  state?: string
}): CoordinateResult {
  const rawLat = item.y !== undefined ? item.y : item.latitude
  const rawLng = item.x !== undefined ? item.x : item.longitude

  // 1. Primary: Check valid explicit latitude and longitude
  const isDefaultImportedPlaceholder =
    typeof rawLat === "number" &&
    typeof rawLng === "number" &&
    Math.abs(rawLat - 21.25) < 0.000001 &&
    Math.abs(rawLng - 81.63) < 0.000001

  const hasValidCoordinates =
    !isDefaultImportedPlaceholder &&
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

  // 2. Fallback: Postal PIN code lookup (explicit or extracted from address string)
  let pin = item.pincode ? String(item.pincode).trim().replace(/[^0-9]/g, "") : ""
  if (!pin || pin.length !== 6) {
    const addr = item.address || item.fpoAddress || ""
    const match = addr.match(/\b([1-9]\d{5})\b/)
    if (match) {
      pin = match[1]
    }
  }

  if (pin && pin.length === 6) {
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

  // 3. Fallback: District centroid coordinates
  for (const placeName of [item.city, item.block, item.district]) {
    if (!placeName) continue
    const normalizedPlace = placeName.trim().toLowerCase().replace(/[^a-z]/g, "")
    const placeCoords =
      DISTRICT_COORDINATES[placeName.trim()] ||
      Object.entries(DISTRICT_COORDINATES).find(
        ([key]) => {
          const normalizedKey = key.toLowerCase().replace(/[^a-z]/g, "")
          return normalizedKey === normalizedPlace || normalizedPlace.startsWith(normalizedKey)
        },
      )?.[1]

    if (placeCoords) {
      return { lat: placeCoords.lat, lng: placeCoords.lng, source: "district" }
    }
  }

  // 4. Default: Center of Chhattisgarh
  return {
    lat: 21.2514,
    lng: 81.6296,
    source: "default",
  }
}
