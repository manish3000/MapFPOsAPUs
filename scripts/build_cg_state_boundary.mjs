import { readFile, writeFile } from "node:fs/promises"
import polygonClipping from "polygon-clipping"

const sourcePath = new URL("../public/map-boundaries/cg-district-boundary.geojson", import.meta.url)
const targetPath = new URL("../public/map-boundaries/cg-state-boundary.geojson", import.meta.url)
const districts = JSON.parse(await readFile(sourcePath, "utf8"))
const polygons = districts.features.map(({ geometry }) => geometry.coordinates)
const coordinates = polygonClipping.union(...polygons)
const stateBoundary = {
  type: "FeatureCollection",
  features: [{
    type: "Feature",
    properties: { name: "Chhattisgarh", source: "cg-district-boundary" },
    geometry: { type: "MultiPolygon", coordinates },
  }],
}

await writeFile(targetPath, JSON.stringify(stateBoundary), "utf8")
console.log(`Wrote ${stateBoundary.features.length} Chhattisgarh state boundary feature to ${targetPath.pathname}`)
