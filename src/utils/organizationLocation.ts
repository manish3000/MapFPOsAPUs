import type { MarkerItem } from "../types"

/** Build the standard location sequence used for FPO and APU records. */
export function getOrganizationLocationParts(marker: MarkerItem): string[] {
  const coordinates = typeof marker.y === "number" && Number.isFinite(marker.y) && typeof marker.x === "number" && Number.isFinite(marker.x)
    ? `Lat: ${marker.y.toFixed(4)}°, Long: ${marker.x.toFixed(4)}°`
    : undefined
  const parts = [
    coordinates,
    marker.village || marker.locality,
    marker.pincode ? `PIN: ${marker.pincode}` : undefined,
    marker.block ? `Block/Tehsil: ${marker.block}` : undefined,
    marker.city ? `City/Town: ${marker.city}` : undefined,
    marker.district ? `District: ${marker.district}` : undefined,
    marker.state,
  ]

  return parts.filter((part): part is string => Boolean(part?.trim()))
}

export function formatOrganizationLocation(marker: MarkerItem): string {
  return getOrganizationLocationParts(marker).join(" · ")
}
