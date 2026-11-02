export interface RoadRoute {
  distanceKm: number
  durationHours: number
  /** OSRM GeoJSON coordinates in [longitude, latitude] order. */
  coordinates: Array<[number, number]>
}

interface OsrmRouteResponse {
  code?: string
  routes?: Array<{
    distance?: number
    duration?: number
    geometry?: { coordinates?: Array<[number, number]> }
  }>
}

const OSRM_BASE_URL = (import.meta.env.VITE_OSRM_BASE_URL || "https://router.project-osrm.org").replace(/\/+$/, "")

export async function fetchRoadRoute(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
  signal?: AbortSignal,
): Promise<RoadRoute> {
  const coordinates = `${origin.lng},${origin.lat};${destination.lng},${destination.lat}`
  const url = `${OSRM_BASE_URL}/route/v1/driving/${coordinates}?overview=full&geometries=geojson&steps=false`
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`Road routing failed (${response.status})`)

  const data = await response.json() as OsrmRouteResponse
  const route = data.routes?.[0]
  const geometry = route?.geometry?.coordinates
  if (data.code !== "Ok" || !route || !geometry || geometry.length < 2 || !Number.isFinite(route.distance) || !Number.isFinite(route.duration)) {
    throw new Error("No drivable road route was found for this organization pair.")
  }

  return {
    distanceKm: route.distance! / 1000,
    durationHours: route.duration! / 3600,
    coordinates: geometry,
  }
}
