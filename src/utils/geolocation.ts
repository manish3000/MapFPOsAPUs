import { PINCODE_DIRECTORY, DISTRICT_COORDINATES } from "../admin/components/geoData"

export interface CoordinateResult {
  lat: number
  lng: number
  source: "coordinates" | "pincode" | "district" | "default"
}

/**
 * Resolves marker location:
 * - Primary Source: Latitude and Longitude (if valid geographic numbers)
 * - Fallback: Postal PIN code directory lookup
 * - Secondary Fallback: District centroid coordinates
 */
export function resolveMarkerCoordinates(item: {
  x?: number
  y?: number
  latitude?: number
  longitude?: number
  pincode?: string
  district?: string
  state?: string
}): CoordinateResult {
  const rawLat = item.y !== undefined ? item.y : item.latitude
  const rawLng = item.x !== undefined ? item.x : item.longitude

  // 1. Primary: Check valid explicit latitude and longitude
  const hasValidCoordinates =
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

  // 2. Fallback: Postal PIN code lookup
  if (item.pincode) {
    const cleanPin = String(item.pincode).trim().replace(/[^0-9]/g, "")
    const pinData = PINCODE_DIRECTORY[cleanPin]
    if (pinData && pinData.lat && pinData.lng) {
      return {
        lat: pinData.lat,
        lng: pinData.lng,
        source: "pincode",
      }
    }
  }

  // 3. Fallback: District centroid coordinates
  if (item.district) {
    const normalizedDistrict = item.district.trim()
    const distCoords =
      DISTRICT_COORDINATES[normalizedDistrict] ||
      Object.entries(DISTRICT_COORDINATES).find(
        ([key]) =>
          key.toLowerCase().replace(/[^a-z]/g, "") ===
          normalizedDistrict.toLowerCase().replace(/[^a-z]/g, ""),
      )?.[1]

    if (distCoords) {
      return {
        lat: distCoords.lat,
        lng: distCoords.lng,
        source: "district",
      }
    }
  }

  // 4. Default: Center of Chhattisgarh
  return {
    lat: 21.2514,
    lng: 81.6296,
    source: "default",
  }
}
