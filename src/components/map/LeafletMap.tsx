import { formatWeight } from "../../utils/weight"
import { useEffect, useRef, useCallback, useState } from "react"
import L from "leaflet"
import { renderToStaticMarkup } from "react-dom/server"
import "leaflet/dist/leaflet.css"
import CropIcon from "../common/CropIcon"
import type { MarkerItem } from "../../types"
import { matchDistrictName } from "../../data/districtNames"
import {
  filterByBlock,
  filterByDistrict,
  loadAdminBoundaries,
  type AdminCollection,
  type AdminFeature,
  type BoundaryBundle,
} from "../../data/adminBoundaries"
import { formatKm } from "../../utils/distance"
import { resolveMarkerCoordinates } from "../../utils/geolocation"
import { formatOrganizationLocation } from "../../utils/organizationLocation"
import { normalizeCommodity } from "../../utils/commodities"
import type { RoadRoute } from "../../utils/roadRouting"

const cropIconMarkupCache = new Map<string, string>()

function getCropIconMarkup(crop: string, size = 13): string {
  const cacheKey = `${crop}:${size}`
  if (!cropIconMarkupCache.has(cacheKey)) {
    cropIconMarkupCache.set(cacheKey, renderToStaticMarkup(<CropIcon crop={crop} size={size} />))
  }
  return cropIconMarkupCache.get(cacheKey) || ""
}

// ── Framing Helper: Guarantee Chhattisgarh is 100% COMPLETELY VISIBLE & Maximizes Screen Occupancy (≥60%) ──
export function getChhattisgarhFraming(
  map: L.Map,
  bounds: L.LatLngBounds,
  paddingPx = 20,
): { center: L.LatLng; zoom: number } {
  const center = bounds.getCenter()
  const size = map.getSize()

  if (size.x <= 0 || size.y <= 0) {
    return { center, zoom: 6.85 }
  }

  const northWest = map.project(bounds.getNorthWest(), 0)
  const southEast = map.project(bounds.getSouthEast(), 0)
  const boundsWidth = Math.abs(southEast.x - northWest.x)
  const boundsHeight = Math.abs(southEast.y - northWest.y)
  const viewportArea = size.x * size.y
  const boundsAspect = boundsWidth / Math.max(boundsHeight, 1)

  // Target about 40% viewport coverage by the state's bounding box while
  // keeping the full boundary visible with a small margin.
  const targetWidth = Math.min(
    Math.sqrt(viewportArea * 0.4 * boundsAspect),
    size.x * 0.92,
  )
  const targetHeight = Math.min(targetWidth / boundsAspect, size.y * 0.92)
  const padding = L.point(
    Math.max(size.x - targetWidth, paddingPx * 2),
    Math.max(size.y - targetHeight, paddingPx * 2),
  )
  const fitZoom = map.getBoundsZoom(bounds, false, padding)

  // Align with zoomSnap step (0.05) so it never accidentally overflows by rounding up
  const snap = map.options.zoomSnap || 0.05
  const safeZoom = Math.floor(fitZoom / snap) * snap

  return { center, zoom: Number(safeZoom.toFixed(2)) }
}

// Backward-compatibility alias
export const getChhattisgarh70PercentFraming = getChhattisgarhFraming

type BoundaryLayerId = "cg-district-boundary" | "cg-block-boundary" | "cg-tehsil-boundary"

const BOUNDARY_STYLES = {
  district: (selected: boolean, dimmed: boolean): L.PathOptions => ({
    color: selected ? "#6d28d9" : "#4338ca",
    weight: selected ? 3.1 : 2,
    opacity: dimmed ? 0.28 : 1,
    fillColor: selected ? "#7c3aed" : "#6366f1",
    fillOpacity: 0,
    fill: true,
    lineJoin: "round",
    lineCap: "round",
  }),
  block: (selected: boolean): L.PathOptions => ({
    color: selected ? "#c2410c" : "#ea580c",
    weight: selected ? 2.8 : 1.35,
    opacity: selected ? 1 : 0.9,
    fillColor: "#f97316",
    fillOpacity: 0,
    lineJoin: "round",
  }),
  tehsil: (selected: boolean): L.PathOptions => ({
    color: selected ? "#115e59" : "#0f766e",
    weight: selected ? 2.7 : 0.95,
    opacity: selected ? 1 : 0.82,
    fillColor: "#14b8a6",
    fillOpacity: 0,
    lineJoin: "round",
  }),
}

function featureName(feature: GeoJSON.Feature | undefined): string {
  return String(feature?.properties?.name || "").trim()
}

function adminProps(feature: GeoJSON.Feature | undefined) {
  return (feature?.properties || {}) as Partial<AdminFeature["properties"]>
}

function upsertBoundaryLayer(
  map: L.Map,
  registry: Record<string, L.GeoJSON | null>,
  id: BoundaryLayerId,
  pane: string,
  data: AdminCollection | null,
  style: L.StyleFunction | L.PathOptions,
  interactive: boolean,
  onEachFeature?: L.GeoJSONOptions["onEachFeature"],
): L.GeoJSON | null {
  const existing = registry[id]
  if (!data?.features.length) {
    if (existing && map.hasLayer(existing)) map.removeLayer(existing)
    return existing || null
  }

  if (existing) {
    existing.clearLayers()
    existing.options.style = style
    existing.options.interactive = interactive
    existing.options.bubblingMouseEvents = false
    existing.options.onEachFeature = onEachFeature
    existing.addData(data as never)
    existing.setStyle(style)
    if (!map.hasLayer(existing)) existing.addTo(map)
    existing.eachLayer((layer) => {
      const path = layer as L.Path
      path.options.interactive = interactive
      path.options.bubblingMouseEvents = false
      const element = path.getElement()
      if (element instanceof SVGElement || element instanceof HTMLElement) element.style.pointerEvents = interactive ? "auto" : "none"
    })
    return existing
  }

  const layer = L.geoJSON(data as never, {
    pane,
    style,
    interactive,
    bubblingMouseEvents: false,
    onEachFeature,
  })
  registry[id] = layer
  layer.addTo(map)
  return layer
}

// ── Color and Scoring Helpers ────────────────────────────────────────
export function getMarkerColor(type: "fpo" | "apu"): string {
  return type === "fpo" ? "#16a34a" : "#ea580c"
}

export interface SupplyMatchMapLine {
  fromId: number
  toId: number
  crop: string
  distanceKm: number
  matchedQtl: number
  fpoSurplusLeftQtl: number
  pilotWilling: boolean
  quantityData?: "confirmed" | "estimated" | "missing"
}

// ── Rich Popup HTML ──────────────────────────────────────────────────
function buildPopupHtml(m: MarkerItem): string {
  const isFpo = m.type === "fpo"
  const color = getMarkerColor(m.type)
  const bg = isFpo ? "#f0fdf4" : "#fff7ed"
  const typeLabel = isFpo ? "🌾 FPO (Farmer Collective)" : "🏭 APU (Processing Unit)"
  const isProc = m.hasProcessingFacility === "Yes" || m.hasProcessingFacility === true
  const isPilot = m.willingForContractFarming === "Yes" || m.willingForContractFarming === true
  const location = resolveMarkerCoordinates(m)

  const fullAddress =
    m.fpoAddress ||
    m.address ||
    (m as any).registeredAddress ||
    [m.village, m.block, m.district, m.state].filter(Boolean).join(", ")

  return `<div style="padding:12px 14px;min-width:235px;max-width:275px;font-family:Inter,sans-serif;">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;">
      <span style="padding:2px 7px;border-radius:4px;background:${bg};color:${color};font-size:9.5px;font-weight:800;letter-spacing:.4px;">${typeLabel}</span>
      <div style="display:flex;gap:4px;">
        ${m.isSample ? `<span style="padding:2px 5px;border-radius:4px;background:#fef3c7;color:#92400e;font-size:8.5px;font-weight:700;">🧪 Sample</span>` : `<span style="padding:2px 5px;border-radius:4px;background:#dcfce7;color:#166534;font-size:8.5px;font-weight:700;">🏛️ Official</span>`}
        ${m.verified ? `<span style="padding:2px 5px;border-radius:4px;background:#dcfce7;color:#14532d;font-size:8.5px;font-weight:700;">✓ Verified</span>` : ""}
      </div>
    </div>
    <strong style="font-size:13px;font-weight:800;color:#0f172a;line-height:1.3;display:block;margin-bottom:3px;">${m.name}</strong>
    ${m.brandName ? `<span style="font-size:10px;font-weight:600;color:#16a34a;display:block;margin-bottom:4px;">🏷️ Brand: ${m.brandName}</span>` : ""}

    <!-- Dedicated Address & Postal PIN Code Box -->
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:6px 8px;margin-bottom:8px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;margin-bottom:2px;">
        <span style="font-size:9px;font-weight:800;color:#64748b;text-transform:uppercase;letter-spacing:.3px;">📍 Address & Location</span>
      </div>
      <div style="font-size:10.5px;color:#1e293b;line-height:1.35;word-break:break-word;font-weight:500;">
        ${formatOrganizationLocation(m)}${fullAddress ? `<div style="font-size:9.5px;color:#64748b;margin-top:3px;">Address: ${fullAddress}</div>` : ""}
        <div style="font-size:9.5px;color:#475569;margin-top:4px;">Accuracy: ${location.label} · ${location.verified ? "Location verified" : "Unverified"}</div>
      </div>
    </div>

    ${m.cin ? `<div style="font-family:ui-monospace,SFMono-Regular,monospace;font-size:9.5px;color:#334155;background:#f8fafc;border:1px solid #e2e8f0;padding:2px 6px;border-radius:4px;margin-bottom:8px;font-weight:600;">CIN: ${m.cin}</div>` : ""}
    
    <div style="display:flex;gap:4px;margin-bottom:8px;flex-wrap:wrap;">
      ${(m.crops || []).slice(0, 4).map((c: string) => `<span style="display:inline-flex;align-items:center;gap:3px;padding:2px 7px;border-radius:10px;background:#f1f5f9;color:#334155;font-size:9.5px;font-weight:600;">${getCropIconMarkup(c)}${c}</span>`).join("")}
    </div>

    <div style="display:flex;gap:4px;margin-bottom:8px;flex-wrap:wrap;">
      ${isProc ? `<span style="padding:2px 6px;border-radius:4px;background:#e0f2fe;color:#0369a1;font-size:9px;font-weight:700;">🏭 Processing Facility</span>` : ""}
      ${isPilot ? `<span style="padding:2px 6px;border-radius:4px;background:#f3e8ff;color:#7e22ce;font-size:9px;font-weight:700;">🤝 Contract Farming</span>` : ""}
    </div>

    <div style="display:flex;align-items:center;justify-content:space-between;padding-top:7px;border-top:1px solid #e2e8f0;font-size:11px;">
      <span style="color:#64748b;">${isFpo ? (m.availableQuantityForSale ? "Sale Volume" : "Annual Harvest") : "Processing Capacity"}</span>
      <strong style="color:#0f172a;font-weight:700;">${isFpo ? (formatWeight(m.availableQuantityForSale) || (m.production ? `${m.production} KG` : "Active")) : (m.capacity ? `${m.capacity} KG` : "Active")}</strong>
    </div>

    <div style="display:flex;align-items:center;justify-content:space-between;margin-top:4px;font-size:11px;">
      <span style="color:#64748b;">Turnover FY3</span>
      <strong style="color:#16a34a;font-weight:800;">${m.turnoverFY3 || m.turnover || "Active"}</strong>
    </div>

    <div style="margin-top:8px;padding-top:6px;border-top:1px dashed #e2e8f0;font-size:10px;color:#15803d;font-weight:600;">
      📋 Full 38-Field Registry Details in Side Panel →
    </div>
  </div>`
}

// ── Smart Marker DivIcon Generator ──────────────────────────────────
// FPO: Clean green circular marker with leaf/agriculture icon
// APU: Clean orange circular marker with factory icon
// Consistent sizes, subtle white border, minimal shadow
function buildMarkerIcon(
  m: MarkerItem,
  state: "default" | "selected" | "partner" | "dimmed",
  highlightedCrop: string | null = null,
  statusColor?: string,
  alwaysShowSymbol = false,
): L.DivIcon {
  const isFpo = m.type === "fpo"
  const targetCrop = highlightedCrop ? normalizeCommodity(highlightedCrop) : ""
  const cropMatch = Boolean(targetCrop && [
    ...(m.crops || []),
    ...(m.commodities || []),
    m.cropName || "",
    ...(m.cropDetails || []).map((row) => row.crop || ""),
  ].some((crop) => crop.split(/[;,/|]/).some((value) => normalizeCommodity(value.trim()) === targetCrop)))
  const isHighlighted = state === "selected" || state === "partner" || cropMatch || alwaysShowSymbol
  const isDimmed = state === "dimmed"
  const color = statusColor || getMarkerColor(m.type)
  const glyph = cropMatch && highlightedCrop
    ? getCropIconMarkup(highlightedCrop, 16)
    : isFpo
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 4C12 4 5 7 5 14c0 3 2 5 5 5 7 0 10-7 10-15Z"/><path d="M4 21c3-5 7-8 12-11"/></svg>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21V10l6 3V9l6 4V5h6v16H3Z"/></svg>'
  const html = `
    <div class="cg-marker-target" style="opacity:${isDimmed ? 0.45 : 1};">
      <div class="cg-marker-dot ${isFpo ? "cg-marker-dot--fpo" : "cg-marker-dot--apu"} ${isHighlighted ? "cg-marker-dot--highlighted" : ""} ${cropMatch ? "cg-marker-dot--crop-highlighted" : ""}" style="background:${color};--marker-ring-color:${color};">
        ${isHighlighted || alwaysShowSymbol ? glyph : ""}
      </div>
    </div>
  `

  return L.divIcon({
    html,
    className: "cg-marker-wrapper",
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  })
}

// ── Component Props ──────────────────────────────────────────────────
interface LeafletMapProps {
  allMarkers: MarkerItem[]
  selectedId: number | null
  partnerId: number | null
  showRoute: boolean
  districtClicksDisabled?: boolean
  roadRoute: RoadRoute | null
  highlightDistrict: string
  highlightState?: string
  highlightCommodity?: string | null
  osmScope?: "cg" | "india"
  layers?: Array<{ name: string; active: boolean; available?: boolean }>
  matchMode?: boolean
  matchMarkerStatus?: Record<number, "red" | "amber" | "green">
  matchLines?: SupplyMatchMapLine[]
  onSelect: (id: number) => void
  onSelectDistrict?: (districtName: string) => void
  onBoundaryLevelChange?: (level: "state" | "blocks" | "tehsils") => void
  onSelectBlock?: (blockName: string, districtName: string) => void
  onSelectTehsil?: (tehsilName: string) => void
}

export default function LeafletMap({
  allMarkers,
  selectedId,
  partnerId,
  showRoute,
  districtClicksDisabled = false,
  roadRoute,
  highlightDistrict,
  highlightState,
  highlightCommodity = null,
  osmScope = "cg",
  layers,
  matchMode = false,
  matchMarkerStatus,
  matchLines = [],
  onSelect,
  onSelectDistrict,
  onBoundaryLevelChange,
  onSelectBlock,
  onSelectTehsil,
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const tileLayerRef = useRef<L.TileLayer | null>(null)
  const markerLayerRef = useRef<L.LayerGroup | null>(null)
  const routeLayerRef = useRef<L.LayerGroup | null>(null)
  const matchLayerRef = useRef<L.LayerGroup | null>(null)
  const districtsLayerRef = useRef<L.GeoJSON | null>(null)
  const addedBoundaryLayersRef = useRef<Record<string, L.GeoJSON | null>>({})
  const boundaryBundleRef = useRef<BoundaryBundle | null>(null)
  const selectedBlockOutlineRef = useRef<L.GeoJSON | null>(null)
  const [boundaryRevision, setBoundaryRevision] = useState(0)
  const [gisStatus, setGisStatus] = useState<"idle" | "loading" | "ready" | "error">("idle")
  const [gisMessage, setGisMessage] = useState("")
  const [boundaryLevel, setBoundaryLevel] = useState<"state" | "blocks" | "tehsils">("state")
  const [selectedDistrictFeature, setSelectedDistrictFeature] = useState<AdminFeature | null>(null)
  const [selectedBlockFeature, setSelectedBlockFeature] = useState<AdminFeature | null>(null)
  const [selectedTehsilFeature, setSelectedTehsilFeature] = useState<AdminFeature | null>(null)
  const boundaryLevelRef = useRef(boundaryLevel)
  boundaryLevelRef.current = boundaryLevel
  const selectedDistrictRef = useRef(selectedDistrictFeature)
  selectedDistrictRef.current = selectedDistrictFeature
  const selectedBlockRef = useRef(selectedBlockFeature)
  selectedBlockRef.current = selectedBlockFeature
  const selectedTehsilRef = useRef(selectedTehsilFeature)
  selectedTehsilRef.current = selectedTehsilFeature

  const highlightDistrictRef = useRef(highlightDistrict)
  highlightDistrictRef.current = highlightDistrict
  const onSelectDistrictRef = useRef(onSelectDistrict)
  onSelectDistrictRef.current = onSelectDistrict
  const onBoundaryLevelChangeRef = useRef(onBoundaryLevelChange)
  onBoundaryLevelChangeRef.current = onBoundaryLevelChange
  const onSelectBlockRef = useRef(onSelectBlock)
  onSelectBlockRef.current = onSelectBlock
  const onSelectTehsilRef = useRef(onSelectTehsil)
  onSelectTehsilRef.current = onSelectTehsil
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect
  const selectedIdRef = useRef(selectedId)
  selectedIdRef.current = selectedId
  const districtClicksDisabledRef = useRef(districtClicksDisabled)
  districtClicksDisabledRef.current = districtClicksDisabled

  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    map.getContainer().classList.toggle("route-connected", partnerId !== null)
    if (partnerId !== null) {
      districtsLayerRef.current?.eachLayer((layer) => layer.closeTooltip())
    }
  }, [partnerId])

  // ── Render Individual FPO & APU Markers Directly ─────────────────────
  const renderMapEntities = useCallback(() => {
    const map = mapRef.current
    const markerLayer = markerLayerRef.current

    if (!map || !markerLayer) return

    markerLayer.clearLayers()

    // Render true or explicitly approximate known points; unresolved records
    // stay available in the registry without receiving fabricated coordinates.
    const resolvedList = allMarkers.map((m) => {
      const coords = resolveMarkerCoordinates(m)
      return {
        marker: m,
        lat: coords.lat,
        lng: coords.lng,
        source: coords.source,
        accuracy: coords.label,
        locationVerified: coords.verified,
      }
    })

    // Render individual FPO and APU pins at their resolved coordinates.
    resolvedList.filter(({ lat, lng }) => lat !== null && lng !== null).forEach(({ marker: m, lat, lng, source, accuracy, locationVerified }) => {

      let iconState: "default" | "selected" | "partner" | "dimmed" = "default"
      if (m.id === selectedId) iconState = "selected"
      else if (m.id === partnerId) iconState = "partner"
      else if (highlightCommodity) {
        const targetCrop = normalizeCommodity(highlightCommodity)
        const crops = [
          ...(m.crops || []),
          ...(m.commodities || []),
          m.cropName || "",
          ...(m.cropDetails || []).map((row) => row.crop || ""),
        ]
        const matchesCrop = crops.some((crop) =>
          crop.split(/[;,/|]/).some((value) => normalizeCommodity(value.trim()) === targetCrop),
        )
        if (!matchesCrop) iconState = "dimmed"
      }

      const statusColor = matchMarkerStatus?.[m.id] === "red" ? "#dc2626" : matchMarkerStatus?.[m.id] === "amber" ? "#d97706" : matchMarkerStatus?.[m.id] === "green" ? "#15803d" : undefined
      const icon = buildMarkerIcon(m, iconState, highlightCommodity, statusColor, matchMode)
      const marker = L.marker([lat as number, lng as number], {
        icon,
        pane: "markersPane", // Ensures markers are strictly on top of all boundary lines
        zIndexOffset: iconState === "selected" ? 1000 : iconState === "partner" ? 900 : m.type === "apu" ? 100 : 0,
      })

      // Compact hover tooltip (Clean Google Maps style)
      const isFpo = m.type === "fpo"
      const markerColor = statusColor || getMarkerColor(m.type)
      const locationText = formatOrganizationLocation(m)

      marker.bindTooltip(
        `<div style="font-family:Inter,sans-serif;font-size:11px;line-height:1.4;max-width:230px;">
          <div style="font-weight:700;color:#0f172a;display:flex;align-items:center;gap:6px;">
            <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${markerColor};flex:none;"></span>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${m.name}</span>
          </div>
          <div style="color:#64748b;font-size:10px;margin-top:2px;">
            ${isFpo ? "🌾 FPO (Farmer Collective)" : "🏭 APU (Processing Unit)"}${locationText ? ` · ${locationText}` : ""}
          </div>
          <div style="color:#64748b;font-size:9px;margin-top:2px;">Location: ${accuracy} · ${locationVerified ? "GPS verified" : "not GPS verified"}</div>
        </div>`,
        {
          direction: "top",
          offset: [0, -14],
          className: "cg-marker-hover-tooltip",
        },
      )

      marker.on("click", (e) => {
        L.DomEvent.stopPropagation(e)
        onSelectRef.current(m.id)
      })

      marker.addTo(markerLayer)

    })

  }, [allMarkers, selectedId, partnerId, highlightCommodity, matchMarkerStatus, matchMode])
  const renderMapEntitiesRef = useRef(renderMapEntities)
  renderMapEntitiesRef.current = renderMapEntities

  // ── 1. Initialize Map Instance ─────────────────────────────────────
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    // Configure Map setup supporting both complete Chhattisgarh focus and All-India exploration
    const map = L.map(containerRef.current, {
      center: osmScope === "india" ? [22.8, 82.5] : [20.95, 82.32],
      zoom: osmScope === "india" ? 4.9 : 6.85,
      minZoom: osmScope === "india" ? 3.8 : 4.8,
      maxZoom: 18,
      zoomSnap: 0.05,
      zoomDelta: 0.25,
      maxBounds: [
        [5.0, 65.0],
        [38.5, 99.0],
      ],
      maxBoundsViscosity: 0.5,
      zoomControl: false,
      attributionControl: false,
    })

    // Layer order: tiles → state outline → districts → blocks → tehsils → routes → markers
    map.createPane("districtsPane")
    map.getPane("districtsPane")!.style.zIndex = "350"

    map.createPane("cgBlockBoundariesPane")
    map.getPane("cgBlockBoundariesPane")!.style.zIndex = "360"
    map.createPane("cgTehsilBoundariesPane")
    map.getPane("cgTehsilBoundariesPane")!.style.zIndex = "370"


    map.createPane("routesPane")
    map.getPane("routesPane")!.style.zIndex = "450"

    map.createPane("routeDistancePane")
    map.getPane("routeDistancePane")!.style.zIndex = "700"

    map.createPane("markersPane")
    map.getPane("markersPane")!.style.zIndex = "600"

    // Default OpenStreetMap (India Sovereign Focus)
    const tileLayer = L.tileLayer(
      "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        subdomains: "abc",
        maxZoom: 19,
        minZoom: 4,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · OpenStreetMap (India Sovereign Focus)',
      },
    )
    tileLayer.addTo(map)
    tileLayerRef.current = tileLayer

    // Zoom controls bottom-right
    L.control.zoom({ position: "bottomright" }).addTo(map)

    // Click the map background to move one step up the boundary hierarchy.
    map.on("click", () => {
      if (districtClicksDisabledRef.current) return
      if (boundaryLevelRef.current === "tehsils") {
        setSelectedBlockFeature(null)
        setSelectedTehsilFeature(null)
        setBoundaryLevel("blocks")
        onBoundaryLevelChangeRef.current?.("blocks")
      } else if (boundaryLevelRef.current === "blocks") {
        setSelectedDistrictFeature(null)
        setSelectedBlockFeature(null)
        setSelectedTehsilFeature(null)
        setBoundaryLevel("state")
        onBoundaryLevelChangeRef.current?.("state")
      } else {
        onSelectDistrictRef.current?.("all")
      }
    })

    // ── A. District Boundaries (Dark Slate Highlighted) ────────────────

    // Dynamic Camera Framing: Guarantee Chhattisgarh is 100% COMPLETELY VISIBLE & Occupies Maximal Screen Area (≥60%)
    const updateCgCameraLock = (animate = false) => {
      if (!mapRef.current) return
      const currentMap = mapRef.current
      currentMap.invalidateSize()

      if (osmScope === "india") {
        currentMap.setMinZoom(3.8)
        currentMap.setMaxBounds(L.latLngBounds([[5.0, 65.0], [38.5, 99.0]]))
        currentMap.options.maxBoundsViscosity = 0.5
        currentMap.flyTo([22.8, 82.5], 4.9, { animate, duration: animate ? 0.8 : undefined })
        return
      }

      const dBounds = districtsLayerRef.current?.getBounds() || L.latLngBounds([[17.5, 79.5], [24.2, 84.5]])
      const { center: cgCenter, zoom: cgFitZoom } = getChhattisgarhFraming(currentMap, dBounds, 20)

      // Lock zooming out at the state framing that keeps Chhattisgarh at ~40%.
      currentMap.setMinZoom(cgFitZoom)
      currentMap.setMaxBounds(L.latLngBounds([[15.0, 76.0], [27.0, 89.0]]))
      currentMap.options.maxBoundsViscosity = 0.4

      if (!highlightDistrictRef.current && !selectedIdRef.current) {
        currentMap.setView(cgCenter, cgFitZoom, {
          animate,
          duration: animate ? 0.6 : undefined,
        })
      }
    }

    // Marker layer & route corridor layer
    const mLayer = L.layerGroup([], { pane: "markersPane" }).addTo(map)
    markerLayerRef.current = mLayer

    const rLayer = L.layerGroup([], { pane: "routesPane" }).addTo(map)
    routeLayerRef.current = rLayer
    const matchLayer = L.layerGroup([], { pane: "routesPane" }).addTo(map)
    matchLayerRef.current = matchLayer

    mapRef.current = map

    updateCgCameraLock(false)
    const initTimer1 = setTimeout(() => updateCgCameraLock(false), 120)
    const initTimer2 = setTimeout(() => updateCgCameraLock(false), 360)

    let resizeObserver: ResizeObserver | null = null
    if (containerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        updateCgCameraLock(false)
      })
      resizeObserver.observe(containerRef.current)
    }

    map.on("zoomend", () => renderMapEntitiesRef.current())

    const closeTransientTooltips = () => {
      markerLayerRef.current?.eachLayer((layer) => layer.closeTooltip())
      districtsLayerRef.current?.eachLayer((layer) => layer.closeTooltip())
      Object.values(addedBoundaryLayersRef.current).forEach((boundary) => boundary?.eachLayer((layer) => layer.closeTooltip()))
    }

    const closeCompetingTooltips = (event: L.TooltipEvent) => {
      const closeOther = (layer: L.Layer) => {
        const tooltip = layer.getTooltip()
        if (tooltip && tooltip !== event.tooltip) layer.closeTooltip()
      }

      markerLayerRef.current?.eachLayer(closeOther)
      districtsLayerRef.current?.eachLayer(closeOther)
      Object.values(addedBoundaryLayersRef.current).forEach((boundary) => boundary?.eachLayer(closeOther))
    }

    map.on("tooltipopen", closeCompetingTooltips)
    map.on("dragstart", closeTransientTooltips)
    map.on("dragend", closeTransientTooltips)

    return () => {
      clearTimeout(initTimer1)
      clearTimeout(initTimer2)
      if (resizeObserver) {
        resizeObserver.disconnect()
      }
      map.remove()
      mapRef.current = null
      markerLayerRef.current = null
      routeLayerRef.current = null
      matchLayerRef.current = null
      districtsLayerRef.current = null
      addedBoundaryLayersRef.current = {}
      selectedBlockOutlineRef.current = null
    }
  }, [osmScope])

  // ── 2. Re-render Markers when visible set or selection changes ─────
  useEffect(() => {
    renderMapEntities()
  }, [renderMapEntities])

  // ── 3. Pan to Selected Marker or re-center on Chhattisgarh ────────
  useEffect(() => {
    if (!mapRef.current) return
    if (selectedId === null) {
      if (boundaryLevel === "state" && !highlightDistrictRef.current && districtsLayerRef.current) {
        mapRef.current.invalidateSize()
        const dBounds = districtsLayerRef.current.getBounds()
        const { center, zoom } = getChhattisgarhFraming(mapRef.current, dBounds, 20)
        mapRef.current.setMinZoom(zoom)
        mapRef.current.setView(center, zoom, {
          animate: true,
          duration: 0.5,
        })
      }
      return
    }
    const m = allMarkers.find((x) => x.id === selectedId)
    if (m) {
      const coords = resolveMarkerCoordinates(m)
      if (coords.lat === null || coords.lng === null) return
      mapRef.current.setView(
        [coords.lat, coords.lng],
        Math.max(mapRef.current.getZoom(), 10),
        { animate: true, duration: 0.4 },
      )
    }
  }, [selectedId, allMarkers, boundaryLevel])

  // ── 4. Draw Connecting Freight Corridor Line ──────────────────────
  useEffect(() => {
    const layer = routeLayerRef.current
    if (!layer) return
    layer.clearLayers()

    if (!showRoute || selectedId === null || partnerId === null) return
    const A = allMarkers.find((m) => m.id === selectedId)
    const B = allMarkers.find((m) => m.id === partnerId)
    if (!A || !B) return

    if (!roadRoute || roadRoute.coordinates.length < 2) return

    roadRoute.alternatives.forEach((alternative) => {
      const alternativeLatLngs = alternative.coordinates.map(([lng, lat]) => [lat, lng] as L.LatLngExpression)
      L.polyline(alternativeLatLngs, {
        color: "#64748b",
        weight: 4,
        opacity: 0.45,
        dashArray: "7 8",
        pane: "routesPane",
      }).addTo(layer)
    })

    const routeLatLngs = roadRoute.coordinates.map(([lng, lat]) => [lat, lng] as L.LatLngExpression)
    L.polyline(routeLatLngs, {
      color: "#ffffff",
      weight: 10,
      opacity: 0.95,
      pane: "routesPane",
    }).addTo(layer)
    const routeLine = L.polyline(routeLatLngs, {
      color: "#1d4ed8",
      weight: 5,
      opacity: 1,
      dashArray: roadRoute.estimated ? "10 6" : undefined,
      pane: "routesPane",
    }).addTo(layer)
    const midpoint = routeLatLngs[Math.floor(routeLatLngs.length / 2)]

    L.marker(midpoint, {
      pane: "routeDistancePane",
      icon: L.divIcon({
        html: `<div class="road-distance-label"><span>${roadRoute.estimated ? "Estimated Route · " : "Verified Route · "}${formatKm(roadRoute.distanceKm)}</span></div>`,
        className: "road-distance-marker",
        iconSize: [148, 34],
        iconAnchor: [74, 17],
      }),
    }).addTo(layer)

    if (mapRef.current) {
      // Road geometry can stop short of an organization's mapped point. Include
      // both actual marker coordinates so the route framing always keeps both
      // endpoints visible.
      const start = resolveMarkerCoordinates(A)
      const end = resolveMarkerCoordinates(B)
      if (start.lat === null || start.lng === null || end.lat === null || end.lng === null) return
      const bounds = routeLine.getBounds()
        .extend([start.lat, start.lng])
        .extend([end.lat, end.lng])

      mapRef.current.fitBounds(bounds, {
        padding: [80, 80],
        maxZoom: 12,
        animate: true,
      })
    }
  }, [showRoute, selectedId, partnerId, allMarkers, roadRoute])

  useEffect(() => {
    const layer = matchLayerRef.current
    if (!layer) return
    layer.clearLayers()
    if (!matchMode || !matchLines.length) return
    const markersById = new Map(allMarkers.map((marker) => [marker.id, marker]))
    const escape = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!)
    matchLines.forEach((line) => {
      const from = markersById.get(line.fromId)
      const to = markersById.get(line.toId)
      if (!from || !to) return
      const start = resolveMarkerCoordinates(from)
      const end = resolveMarkerCoordinates(to)
      if (start.lat === null || start.lng === null || end.lat === null || end.lng === null) return
      const polyline = L.polyline([[start.lat, start.lng], [end.lat, end.lng]], {
        color: line.matchedQtl > 0 ? "#15803d" : "#d97706",
        weight: 2.5,
        opacity: 0.86,
        dashArray: "6 7",
        pane: "routesPane",
      }).addTo(layer)
      const quantityNote = line.quantityData === "missing" ? " (some source quantities missing)" : line.quantityData === "estimated" ? " (estimated)" : ""
      polyline.bindPopup(`<div class="supply-match-popup"><strong>${escape(line.crop)}</strong><span>Approx. straight-line distance: ${line.distanceKm.toLocaleString("en-IN", { maximumFractionDigits: 1 })} km</span><span>Matched qty: ${line.matchedQtl.toLocaleString("en-IN", { maximumFractionDigits: 6 })} qtl${quantityNote}</span><span>FPO surplus left: ${line.fpoSurplusLeftQtl.toLocaleString("en-IN", { maximumFractionDigits: 6 })} qtl</span><span>Pilot willing: ${line.pilotWilling ? "Yes" : "No"}</span></div>`)
    })
  }, [matchMode, matchLines, allMarkers])

  // ── 5. State & District Selection + Dynamic Zooming ───────────────
  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    if (osmScope === "india") {
      map.setMinZoom(3.8)
      map.setMaxBounds(L.latLngBounds([[5.0, 65.0], [38.5, 99.0]]))
      map.options.maxBoundsViscosity = 0.5
      map.flyTo([22.8, 82.5], 4.9, { animate: true, duration: 0.9 })
    } else if (osmScope === "cg" && !highlightDistrictRef.current) {
      const dLayer = districtsLayerRef.current
      if (dLayer) {
        map.invalidateSize()
        const dBounds = dLayer.getBounds()
        const { center, zoom } = getChhattisgarhFraming(map, dBounds, 20)
        map.setMinZoom(zoom)
        map.setMaxBounds(L.latLngBounds([[15.0, 76.0], [27.0, 89.0]]))
        map.options.maxBoundsViscosity = 0.4
        map.flyTo(center, zoom, { animate: true, duration: 0.7 })
      } else {
        map.flyTo([20.95, 82.32], 6.85, { animate: true, duration: 0.7 })
      }
    }
  }, [osmScope])

  useEffect(() => {
    const map = mapRef.current
    const districtLayer = districtsLayerRef.current
    if (!map || !districtLayer || !highlightDistrict || boundaryLevel !== "state") return
    let selectedBounds: L.LatLngBounds | null = null
    districtLayer.eachLayer((layer) => {
      const feature = (layer as L.Layer & { feature?: GeoJSON.Feature }).feature
      const selected = matchDistrictName(highlightDistrict, featureName(feature))
      ;(layer as L.Path).setStyle(BOUNDARY_STYLES.district(selected, !selected))
      if (selected) selectedBounds = (layer as L.Polygon).getBounds()
    })
    if (selectedBounds && (selectedBounds as L.LatLngBounds).isValid()) {
      map.fitBounds(selectedBounds, { padding: [38, 38], maxZoom: 9.8, animate: true, duration: 0.65 })
    }
  }, [highlightDistrict, boundaryLevel, boundaryRevision])

  // ── 7. Dynamic GIS Infrastructure Layer Toggling ──────────────────
  useEffect(() => {
    const map = mapRef.current
    if (!map || !layers) return

    // 1. Base Map Tile Layer
    const baseMap = layers.find((l) => l.name.includes("OpenStreetMap") || l.name.includes("Base Map"))
    const baseMapActive = (baseMap?.available ?? true) ? (baseMap?.active ?? true) : false
    if (tileLayerRef.current) {
      if (baseMapActive && !map.hasLayer(tileLayerRef.current)) {
        tileLayerRef.current.addTo(map)
      } else if (!baseMapActive && map.hasLayer(tileLayerRef.current)) {
        map.removeLayer(tileLayerRef.current)
      }
    }

    // The selected pair's route is an interactive map feature, not the optional
    // background freight corridor layer. Keep its layer group mounted; showRoute
    // and roadRoute control whether a route is drawn.
  }, [layers])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    let cancelled = false
    setGisStatus((current) => (current === "ready" ? current : "loading"))
    setGisMessage("Loading administrative boundaries…")

    loadAdminBoundaries()
      .then((bundle) => {
        if (cancelled || mapRef.current !== map) return
        boundaryBundleRef.current = bundle
        if (!bundle.districts.features.length) {
          setGisStatus("error")
          setGisMessage(bundle.warnings[0] || "District boundary data is missing or invalid.")
          return
        }
        setGisStatus("ready")
        setGisMessage(bundle.warnings[0] || "")
        setBoundaryRevision((revision) => revision + 1)
      })
      .catch((error: unknown) => {
        if (cancelled) return
        console.error("Failed to load administrative GIS data:", error)
        setGisStatus("error")
        setGisMessage("Administrative GIS data could not be loaded.")
      })

    return () => { cancelled = true }
  }, [osmScope])

  useEffect(() => {
    const map = mapRef.current
    const bundle = boundaryBundleRef.current
    if (!map || !bundle) return

    const layerOn = (name: string, fallback = true) => {
      const item = layers?.find((layer) => layer.name === name)
      if (!item) return fallback
      return Boolean((item.available ?? true) && item.active)
    }

    const showDistricts = layerOn("CG District Boundary", true)
    const showBlocks = boundaryLevel === "blocks" && layerOn("CG Block Boundary", true)
    const showTehsils = boundaryLevel === "tehsils" && layerOn("CG Tehsil Boundary", true)
    const selectedDistrictCode = selectedDistrictFeature?.properties.district_code || ""
    const selectedBlockCode = selectedBlockFeature?.properties.block_code || ""
    const selectedDistrictId = selectedDistrictFeature?.properties.admin_id || ""
    const selectedBlockId = selectedBlockFeature?.properties.admin_id || ""
    const selectedTehsilId = selectedTehsilFeature?.properties.admin_id || ""

    const bindFeature = (layer: L.Layer, feature: AdminFeature, onClick: (event: L.LeafletMouseEvent) => void) => {
      const name = feature.properties.name
      if (name) {
        layer.bindTooltip(name, { sticky: true, direction: "auto", className: "district-map-tooltip" })
      }
      layer.on("click", (event: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(event)
        if (event.originalEvent) L.DomEvent.preventDefault(event.originalEvent)
        if (districtClicksDisabledRef.current) return
        onClick(event)
      })
    }

    const districtData = showDistricts ? bundle.districts : null
    districtsLayerRef.current = upsertBoundaryLayer(
      map,
      addedBoundaryLayersRef.current,
      "cg-district-boundary",
      "districtsPane",
      districtData,
      (feature) => {
        const id = adminProps(feature).admin_id || ""
        const selected = Boolean(
          (selectedDistrictId && id === selectedDistrictId)
          || (boundaryLevel === "state" && highlightDistrictRef.current && matchDistrictName(highlightDistrictRef.current, featureName(feature))),
        )
        const dimmed = boundaryLevel !== "state" && !selected
        return BOUNDARY_STYLES.district(selected, dimmed)
      },
      boundaryLevel === "state",
      (feature, layer) => {
        const adminFeature = feature as unknown as AdminFeature
        bindFeature(layer, adminFeature, () => {
          if (boundaryLevelRef.current !== "state") return
          setSelectedDistrictFeature(adminFeature)
          setSelectedBlockFeature(null)
          setSelectedTehsilFeature(null)
          setBoundaryLevel("blocks")
          onBoundaryLevelChangeRef.current?.("blocks")
          onSelectDistrictRef.current?.(adminFeature.properties.name)
        })
      },
    )

    const blockData: AdminCollection | null = (showBlocks || (boundaryLevel === "tehsils" && Boolean(selectedBlockFeature))) && selectedDistrictCode
      ? (
        boundaryLevel === "tehsils" && selectedBlockFeature
          ? { type: "FeatureCollection", features: [selectedBlockFeature] }
          : filterByDistrict(bundle.blocks, selectedDistrictCode)
      )
      : null
    upsertBoundaryLayer(
      map,
      addedBoundaryLayersRef.current,
      "cg-block-boundary",
      "cgBlockBoundariesPane",
      blockData,
      (feature) => BOUNDARY_STYLES.block(adminProps(feature).admin_id === selectedBlockId),
      boundaryLevel === "blocks",
      (feature, layer) => {
        const adminFeature = feature as unknown as AdminFeature
        bindFeature(layer, adminFeature, () => {
          if (boundaryLevelRef.current !== "blocks") return
          setSelectedBlockFeature(adminFeature)
          setSelectedTehsilFeature(null)
          setBoundaryLevel("tehsils")
          onSelectBlockRef.current?.(adminFeature.properties.name, selectedDistrictRef.current?.properties.name || "")
          onBoundaryLevelChangeRef.current?.("tehsils")
        })
      },
    )

    let tehsilData: AdminCollection | null = null
    if (showTehsils && selectedDistrictCode) {
      tehsilData = boundaryLevel === "tehsils" && selectedBlockCode
        ? filterByBlock(bundle.tehsils, selectedDistrictCode, selectedBlockCode)
        : filterByDistrict(bundle.tehsils, selectedDistrictCode)
      if (boundaryLevel === "tehsils" && selectedBlockCode && !tehsilData.features.length) {
        tehsilData = filterByDistrict(bundle.tehsils, selectedDistrictCode)
      }
    }
    upsertBoundaryLayer(
      map,
      addedBoundaryLayersRef.current,
      "cg-tehsil-boundary",
      "cgTehsilBoundariesPane",
      tehsilData,
      (feature) => BOUNDARY_STYLES.tehsil(adminProps(feature).admin_id === selectedTehsilId),
      boundaryLevel === "tehsils",
      (feature, layer) => {
        const adminFeature = feature as unknown as AdminFeature
        bindFeature(layer, adminFeature, () => {
          if (boundaryLevelRef.current !== "tehsils") return
          setSelectedTehsilFeature(adminFeature)
          onSelectTehsilRef.current?.(adminFeature.properties.name)
        })
      },
    )

    if (selectedBlockOutlineRef.current && map.hasLayer(selectedBlockOutlineRef.current)) {
      map.removeLayer(selectedBlockOutlineRef.current)
      selectedBlockOutlineRef.current = null
    }
  }, [layers, boundaryLevel, selectedDistrictFeature, selectedBlockFeature, selectedTehsilFeature, boundaryRevision])

  useEffect(() => {
    const map = mapRef.current
    if (!map || osmScope === "india" || selectedIdRef.current) return
    let bounds: L.LatLngBounds | null = null
    let maxZoom = 7.4
    if (boundaryLevel === "state") {
      bounds = districtsLayerRef.current?.getBounds() || null
      if (bounds?.isValid() && !highlightDistrictRef.current) {
        const framing = getChhattisgarhFraming(map, bounds, 20)
        map.setMinZoom(framing.zoom)
        map.setView(framing.center, framing.zoom, { animate: true, duration: 0.55 })
        return
      }
    } else if (boundaryLevel === "blocks") {
      bounds = selectedDistrictFeature
        ? L.geoJSON(selectedDistrictFeature as never).getBounds()
        : addedBoundaryLayersRef.current["cg-block-boundary"]?.getBounds() || null
      maxZoom = 9.8
    } else if (selectedTehsilFeature) {
      bounds = L.geoJSON(selectedTehsilFeature as never).getBounds()
      maxZoom = 12.5
    } else if (selectedBlockFeature) {
      bounds = L.geoJSON(selectedBlockFeature as never).getBounds()
      maxZoom = 11.2
    }
    if (bounds?.isValid()) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom, animate: true, duration: 0.65 })
    }
  }, [boundaryLevel, selectedDistrictFeature, selectedBlockFeature, selectedTehsilFeature, boundaryRevision, osmScope])

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        zIndex: 1,
        backgroundColor: "#f8fafc",
      }}
    >
      <div
        ref={containerRef}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
        }}
      />
      {(gisStatus === "loading" || gisStatus === "error") && (
        <div className={`cg-gis-status ${gisStatus === "error" ? "cg-gis-status--error" : ""}`} role="status">
          {gisMessage || (gisStatus === "loading" ? "Loading administrative boundaries…" : "Administrative GIS data is unavailable.")}
        </div>
      )}
    </div>
  )
}
