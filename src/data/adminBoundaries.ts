import booleanPointInPolygon from "@turf/boolean-point-in-polygon"
import pointOnFeature from "@turf/point-on-feature"

export type AdminLevel = "state" | "district" | "block" | "tehsil"

export interface AdminProperties {
  name: string
  name_local?: string
  district_code: string
  block_code: string
  admin_id: string
  level: AdminLevel
  source_code: string
}

export type AdminFeature = GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, AdminProperties>
export type AdminCollection = GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, AdminProperties>

export interface BoundaryBundle {
  state: AdminCollection
  districts: AdminCollection
  blocks: AdminCollection
  tehsils: AdminCollection
  warnings: string[]
}

const CG_BOUNDS = {
  minLon: 79.8,
  maxLon: 84.8,
  minLat: 17.4,
  maxLat: 24.5,
}

const FILES = {
  state: "cg-state-boundary.geojson",
  districts: "cg-district-boundary.geojson",
  blocks: "cg-block-boundary.geojson",
  tehsils: "cg-tehsil-boundary.geojson",
} as const

let bundlePromise: Promise<BoundaryBundle> | null = null

function asText(value: unknown): string {
  return String(value ?? "").trim()
}

function numericCode(value: unknown): string {
  const raw = asText(value)
  if (!raw) return ""
  const parsed = Number(raw)
  if (Number.isFinite(parsed)) return String(Math.round(parsed))
  return raw
}

function firstCoordinate(geometry: GeoJSON.Geometry | null | undefined): [number, number] | null {
  if (!geometry) return null
  let cursor: unknown = "coordinates" in geometry ? geometry.coordinates : null
  while (Array.isArray(cursor) && cursor.length && Array.isArray(cursor[0])) cursor = cursor[0]
  if (Array.isArray(cursor) && typeof cursor[0] === "number" && typeof cursor[1] === "number") {
    return [cursor[0], cursor[1]]
  }
  return null
}

function isCgLonLat(lon: number, lat: number): boolean {
  return lon >= CG_BOUNDS.minLon && lon <= CG_BOUNDS.maxLon && lat >= CG_BOUNDS.minLat && lat <= CG_BOUNDS.maxLat
}

function isPolygonGeometry(
  geometry: GeoJSON.Geometry | null | undefined,
): geometry is GeoJSON.Polygon | GeoJSON.MultiPolygon {
  return geometry?.type === "Polygon" || geometry?.type === "MultiPolygon"
}

function emptyCollection(): AdminCollection {
  return { type: "FeatureCollection", features: [] }
}

function cloneCollection(features: AdminFeature[]): AdminCollection {
  return { type: "FeatureCollection", features }
}

function representativePoint(feature: GeoJSON.Feature): GeoJSON.Feature<GeoJSON.Point> | null {
  try {
    return pointOnFeature(feature as never) as GeoJSON.Feature<GeoJSON.Point>
  } catch {
    return null
  }
}

function containsPoint(parent: GeoJSON.Feature, point: GeoJSON.Feature<GeoJSON.Point> | null): boolean {
  if (!point) return false
  try {
    return booleanPointInPolygon(point as never, parent as never)
  } catch {
    return false
  }
}

function readCollection(data: unknown, label: string, warnings: string[]): GeoJSON.FeatureCollection {
  if (!data || typeof data !== "object") {
    warnings.push(`${label}: file is not valid GeoJSON.`)
    return { type: "FeatureCollection", features: [] }
  }
  const collection = data as GeoJSON.FeatureCollection
  if (collection.type !== "FeatureCollection" || !Array.isArray(collection.features)) {
    warnings.push(`${label}: expected a FeatureCollection.`)
    return { type: "FeatureCollection", features: [] }
  }
  return collection
}

function normalizeDistricts(raw: GeoJSON.FeatureCollection, warnings: string[]): AdminFeature[] {
  const features: AdminFeature[] = []
  raw.features.forEach((feature, index) => {
    if (!isPolygonGeometry(feature.geometry)) {
      warnings.push(`District feature ${index} skipped: unsupported geometry ${feature.geometry?.type || "none"}.`)
      return
    }
    const coord = firstCoordinate(feature.geometry)
    if (!coord || !isCgLonLat(coord[0], coord[1])) {
      warnings.push(`District feature ${index} skipped: coordinates are not EPSG:4326 lon/lat inside Chhattisgarh.`)
      return
    }
    const name = asText(feature.properties?.name)
    const districtCode = numericCode(feature.properties?.code) || numericCode(feature.properties?.district_code)
    if (!name || !districtCode) {
      warnings.push(`District feature ${index} skipped: missing name or district code.`)
      return
    }
    features.push({
      type: "Feature",
      geometry: feature.geometry,
      properties: {
        name,
        name_local: asText(feature.properties?.name_local) || undefined,
        district_code: districtCode,
        block_code: "",
        admin_id: `district:${districtCode}`,
        level: "district",
        source_code: asText(feature.properties?.code),
      },
    })
  })
  return features
}

function attachDistrictCode(
  feature: GeoJSON.Feature,
  districts: AdminFeature[],
  gisParentName: string,
): string {
  const declaredCode = numericCode(feature.properties?.district_code) || numericCode(feature.properties?.parent)
  if (districts.some((district) => district.properties.district_code === declaredCode)) return declaredCode

  const point = representativePoint(feature)
  const spatial = districts.find((district) => containsPoint(district, point))
  if (spatial) return spatial.properties.district_code

  const exact = districts.find((district) => district.properties.name === gisParentName)
  return exact?.properties.district_code || ""
}

function normalizeBlocks(raw: GeoJSON.FeatureCollection, districts: AdminFeature[], warnings: string[]): AdminFeature[] {
  const features: AdminFeature[] = []
  raw.features.forEach((feature, index) => {
    if (!isPolygonGeometry(feature.geometry)) {
      warnings.push(`Block feature ${index} skipped: unsupported geometry ${feature.geometry?.type || "none"}.`)
      return
    }
    const coord = firstCoordinate(feature.geometry)
    if (!coord || !isCgLonLat(coord[0], coord[1])) {
      warnings.push(`Block feature ${index} skipped: coordinates are not EPSG:4326 lon/lat inside Chhattisgarh.`)
      return
    }
    const name = asText(feature.properties?.name)
    const gisParentName = asText(feature.properties?.parent)
    const blockCode = numericCode(feature.properties?.code) || numericCode(feature.properties?.block_code)
    const districtCode = attachDistrictCode(feature, districts, gisParentName)
    if (!name || !blockCode || !districtCode) {
      warnings.push(`Block "${name || index}" skipped: missing name, block_code or district_code.`)
      return
    }
    features.push({
      type: "Feature",
      geometry: feature.geometry,
      properties: {
        name,
        name_local: asText(feature.properties?.name_local) || undefined,
        district_code: districtCode,
        block_code: blockCode,
        admin_id: `block:${districtCode}:${blockCode}:${name.toLowerCase()}`,
        level: "block",
        source_code: asText(feature.properties?.code),
      },
    })
  })
  return features
}

function normalizeTehsils(raw: GeoJSON.FeatureCollection, districts: AdminFeature[], blocks: AdminFeature[], warnings: string[]): AdminFeature[] {
  const features: AdminFeature[] = []
  raw.features.forEach((feature, index) => {
    if (!isPolygonGeometry(feature.geometry)) {
      warnings.push(`Tehsil feature ${index} skipped: unsupported geometry ${feature.geometry?.type || "none"}.`)
      return
    }
    const coord = firstCoordinate(feature.geometry)
    if (!coord || !isCgLonLat(coord[0], coord[1])) {
      warnings.push(`Tehsil feature ${index} skipped: coordinates are not EPSG:4326 lon/lat inside Chhattisgarh.`)
      return
    }
    const name = asText(feature.properties?.name)
    const districtCode = attachDistrictCode(feature, districts, asText(feature.properties?.parent))
    if (!name || !districtCode) {
      warnings.push(`Tehsil "${name || index}" skipped: missing name or district_code.`)
      return
    }

    const point = representativePoint(feature)
    const districtBlocks = blocks.filter((block) => block.properties.district_code === districtCode)
    const parentBlock = districtBlocks.find((block) => containsPoint(block, point))
    const blockCode = parentBlock?.properties.block_code || ""

    features.push({
      type: "Feature",
      geometry: feature.geometry,
      properties: {
        name,
        name_local: asText(feature.properties?.name_local) || undefined,
        district_code: districtCode,
        block_code: blockCode,
        admin_id: `tehsil:${districtCode}:${name.toLowerCase()}`,
        level: "tehsil",
        source_code: asText(feature.properties?.code),
      },
    })
  })

  const unmapped = features.filter((feature) => !feature.properties.block_code).length
  if (unmapped) {
    warnings.push(`${unmapped} tehsil boundaries have no verified block_code mapping and stay at district level until a block contains them.`)
  }
  return features
}

function normalizeState(raw: GeoJSON.FeatureCollection, warnings: string[]): AdminFeature[] {
  const feature = raw.features[0]
  if (!feature || !isPolygonGeometry(feature.geometry)) {
    warnings.push("State boundary is missing polygon geometry.")
    return []
  }
  const coord = firstCoordinate(feature.geometry)
  if (!coord || !isCgLonLat(coord[0], coord[1])) {
    warnings.push("State boundary coordinates are not EPSG:4326 lon/lat inside Chhattisgarh.")
    return []
  }
  return [{
    type: "Feature",
    geometry: feature.geometry,
    properties: {
      name: asText(feature.properties?.name) || "Chhattisgarh",
      district_code: "",
      block_code: "",
      admin_id: "state:chhattisgarh",
      level: "state",
      source_code: "22",
    },
  }]
}

async function fetchGeoJson(fileName: string, label: string, warnings: string[]): Promise<GeoJSON.FeatureCollection> {
  const url = `${import.meta.env.BASE_URL}map-boundaries/${fileName}`
  const response = await fetch(url)
  if (!response.ok) {
    warnings.push(`${label} could not be loaded (${response.status}).`)
    return { type: "FeatureCollection", features: [] }
  }
  try {
    return readCollection(await response.json(), label, warnings)
  } catch {
    warnings.push(`${label} is not valid JSON.`)
    return { type: "FeatureCollection", features: [] }
  }
}

export function filterByDistrict(collection: AdminCollection, districtCode: string): AdminCollection {
  if (!districtCode) return cloneCollection(collection.features)
  return cloneCollection(collection.features.filter((feature) => feature.properties.district_code === districtCode))
}

export function filterByBlock(collection: AdminCollection, districtCode: string, blockCode: string): AdminCollection {
  if (!districtCode || !blockCode) return filterByDistrict(collection, districtCode)
  return cloneCollection(collection.features.filter((feature) => (
    feature.properties.district_code === districtCode && feature.properties.block_code === blockCode
  )))
}

export function findFeatureById(collection: AdminCollection, adminId: string): AdminFeature | null {
  return collection.features.find((feature) => feature.properties.admin_id === adminId) || null
}

export async function loadAdminBoundaries(): Promise<BoundaryBundle> {
  if (!bundlePromise) {
    bundlePromise = (async () => {
      const warnings: string[] = []
      const [stateRaw, districtRaw, blockRaw, tehsilRaw] = await Promise.all([
        fetchGeoJson(FILES.state, "CG State Boundary", warnings),
        fetchGeoJson(FILES.districts, "CG District Boundary", warnings),
        fetchGeoJson(FILES.blocks, "CG Block Boundary", warnings),
        fetchGeoJson(FILES.tehsils, "CG Tehsil Boundary", warnings),
      ])

      const districts = normalizeDistricts(districtRaw, warnings)
      const blocks = normalizeBlocks(blockRaw, districts, warnings)
      const tehsils = normalizeTehsils(tehsilRaw, districts, blocks, warnings)
      const state = normalizeState(stateRaw, warnings)

      if (!districts.length) warnings.push("No district polygons were available after validation.")
      return {
        state: cloneCollection(state),
        districts: cloneCollection(districts),
        blocks: cloneCollection(blocks),
        tehsils: cloneCollection(tehsils),
        warnings,
      }
    })().catch((error: unknown) => {
      bundlePromise = null
      throw error
    })
  }
  return bundlePromise
}
