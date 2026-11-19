export interface RoadRoute {
  distanceKm: number
  durationHours: number
  estimated?: boolean
  locationAccuracy?: string
  /** OSRM GeoJSON coordinates in [longitude, latitude] order. */
  coordinates: Array<[number, number]>
  alternatives: Array<{ distanceKm: number; durationHours: number; coordinates: Array<[number, number]> }>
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

export interface RoadDistanceResult {
  distanceKm: number
  durationHours: number
}

/** Fetch road-network distances for a batch of destinations from one origin. */
export async function fetchRoadDistanceTable(
  origin: { lat: number; lng: number },
  destinations: Array<{ lat: number; lng: number }>,
  signal?: AbortSignal,
): Promise<Array<RoadDistanceResult | null>> {
  if (!destinations.length) return []
  const coordinates = [origin, ...destinations].map(({ lat, lng }) => `${lng},${lat}`).join(";")
  const destinationIndexes = destinations.map((_, index) => index + 1).join(";")
  const url = `${OSRM_BASE_URL}/table/v1/driving/${coordinates}?sources=0&destinations=${destinationIndexes}&annotations=distance,duration`
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`Road distance lookup failed (${response.status})`)
  const data = await response.json() as { code?: string; distances?: Array<Array<number | null>>; durations?: Array<Array<number | null>> }
  if (data.code !== "Ok") throw new Error("Road distance lookup failed.")
  return destinations.map((_, index) => {
    const distance = data.distances?.[0]?.[index]
    const duration = data.durations?.[0]?.[index]
    return Number.isFinite(distance) && Number.isFinite(duration)
      ? { distanceKm: distance! / 1000, durationHours: duration! / 3600 }
      : null
  })
}

export async function fetchRoadRoute(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
  signal?: AbortSignal,
): Promise<RoadRoute> {
  const coordinates = `${origin.lng},${origin.lat};${destination.lng},${destination.lat}`
  const url = `${OSRM_BASE_URL}/route/v1/driving/${coordinates}?overview=full&geometries=geojson&steps=false&alternatives=true`
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`Road routing failed (${response.status})`)

  const data = await response.json() as OsrmRouteResponse
  const routes = data.routes?.filter((candidate) => Number.isFinite(candidate.distance) && Number.isFinite(candidate.duration) && (candidate.geometry?.coordinates?.length || 0) >= 2)
    .sort((first, second) => first.distance! - second.distance!) || []
  const route = routes[0]
  const geometry = route?.geometry?.coordinates
  if (data.code !== "Ok" || !route || !geometry || geometry.length < 2 || !Number.isFinite(route.distance) || !Number.isFinite(route.duration)) {
    throw new Error("No drivable road route was found for this organization pair.")
  }

  return {
    distanceKm: route.distance! / 1000,
    durationHours: route.duration! / 3600,
    coordinates: geometry,
    alternatives: routes
      .filter((candidate) => candidate !== route && Number.isFinite(candidate.distance) && Number.isFinite(candidate.duration) && (candidate.geometry?.coordinates?.length || 0) >= 2)
      .map((candidate) => ({
        distanceKm: candidate.distance! / 1000,
        durationHours: candidate.duration! / 3600,
        coordinates: candidate.geometry!.coordinates!,
      })),
  }
}
