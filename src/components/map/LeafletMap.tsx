import { useEffect, useRef, useCallback } from "react"
import L from "leaflet"
import { renderToStaticMarkup } from "react-dom/server"
import "leaflet/dist/leaflet.css"
import CropIcon from "../common/CropIcon"
import type { MarkerItem } from "../../types"
import {
  CG_STATE_OUTER_BORDER_GEOJSON,
  CHHATTISGARH_DISTRICTS_GEOJSON,
  matchDistrictName,
} from "../../data/cgBoundary"
import { haversineKm, formatKm } from "../../utils/distance"
import { resolveMarkerCoordinates, extractPincode } from "../../utils/geolocation"
import type { RoadRoute } from "../../utils/roadRouting"

const cropIconMarkupCache = new Map<string, string>()

function getCropIconMarkup(crop: string): string {
  if (!cropIconMarkupCache.has(crop)) {
    cropIconMarkupCache.set(crop, renderToStaticMarkup(<CropIcon crop={crop} size={13} />))
  }
  return cropIconMarkupCache.get(crop) || ""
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

// ── Color and Scoring Helpers ────────────────────────────────────────
export function getMarkerColor(type: "fpo" | "apu"): string {
  return type === "fpo" ? "#16a34a" : "#ea580c"
}

// ── Rich Popup HTML ──────────────────────────────────────────────────
function buildPopupHtml(m: MarkerItem): string {
  const isFpo = m.type === "fpo"
  const color = getMarkerColor(m.type)
  const bg = isFpo ? "#f0fdf4" : "#fff7ed"
  const typeLabel = isFpo ? "🌾 FPO (Farmer Collective)" : "🏭 APU (Processing Unit)"
  const isProc = m.hasProcessingFacility === "Yes" || m.hasProcessingFacility === true
  const isPilot = m.willingForContractFarming === "Yes" || m.willingForContractFarming === true

  const pin = m.pincode || extractPincode(m.fpoAddress || m.address || (m as any).registeredAddress)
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
        ${pin ? `<span style="padding:1px 5px;background:#f1f5f9;color:#0f172a;border:1px solid #cbd5e1;border-radius:4px;font-family:ui-monospace,SFMono-Regular,monospace;font-size:9.5px;font-weight:800;">PIN: ${pin}</span>` : ""}
      </div>
      <div style="font-size:10.5px;color:#1e293b;line-height:1.35;word-break:break-word;font-weight:500;">
        ${fullAddress}
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;margin-top:4px;padding-top:4px;border-top:1px dashed #e2e8f0;font-size:9.5px;color:#64748b;font-family:ui-monospace,SFMono-Regular,monospace;">
        <span>🌐 GPS Coords:</span>
        <strong style="color:#0f172a;font-weight:700;">${(m.y || (m as any).latitude || 21.25).toFixed(4)}°N, ${(m.x || (m as any).longitude || 81.63).toFixed(4)}°E</strong>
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
      <strong style="color:#0f172a;font-weight:700;">${isFpo ? (m.availableQuantityForSale || (m.production ? `${m.production} MT/yr` : "Active")) : (m.capacity ? `${m.capacity} MT/yr` : "Active")}</strong>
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
): L.DivIcon {
  const isFpo = m.type === "fpo"
  const isSelected = state === "selected" || state === "partner"
  const isDimmed = state === "dimmed"
  const color = getMarkerColor(m.type)

  // Consistent 26px default, 32px when selected
  const pinSize = isSelected ? 32 : 26
  const iconSize = isSelected ? 15 : 13

  // Simple, crisp SVGs
  const iconSvg = isFpo
    ? `<svg width="${iconSize}" height="${iconSize}" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 4C12 4 5 7 5 14c0 3 2 5 5 5 7 0 10-7 10-15Z"/><path d="M4 21c3-5 7-8 12-11"/></svg>`
    : `<svg width="${iconSize}" height="${iconSize}" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21V10l6 3V9l6 4V5h6v16H3Z"/></svg>`

  const pulseHtml = isSelected
    ? `<span style="position:absolute;inset:-5px;border-radius:50%;border:2px solid ${color};opacity:0.65;animation:mapPulse 1.6s ease-out infinite;"></span>`
    : ""

  let labelTagHtml = ""
  if (isSelected) {
    const pin = m.pincode || extractPincode(m.fpoAddress || m.address)
    labelTagHtml = `<div class="cg-marker-tag cg-marker-tag--selected" style="max-width:180px;">
      <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${m.name}</span>
      ${pin ? `<span style="font-size:8.5px;padding:1px 4px;border-radius:3px;background:rgba(255,255,255,0.2);color:#ffffff;font-family:monospace;font-weight:700;">${pin}</span>` : ""}
      <span class="cg-marker-score" style="background:${color};color:white;">${m.type === "fpo" ? "FPO" : "APU"}</span>
    </div>`
  }

  const pinClass = isFpo ? "cg-marker-pin cg-marker-pin--fpo" : "cg-marker-pin cg-marker-pin--apu"
  const selectedClass = isSelected ? "cg-marker-pin--selected" : ""

  const html = `
    <div class="cg-marker-container" style="opacity:${isDimmed ? 0.35 : 1};">
      <div class="${pinClass} ${selectedClass}" style="width:${pinSize}px;height:${pinSize}px;background:${color};border-radius:50%;">
        ${pulseHtml}
        ${iconSvg}
      </div>
      ${labelTagHtml}
    </div>
  `

  return L.divIcon({
    html,
    className: "cg-marker-wrapper",
    iconSize: [labelTagHtml ? 180 : pinSize, pinSize],
    iconAnchor: [pinSize / 2, pinSize / 2],
  })
}

// ── Component Props ──────────────────────────────────────────────────
interface LeafletMapProps {
  visibleMarkers: MarkerItem[]
  allMarkers: MarkerItem[]
  selectedId: number | null
  partnerId: number | null
  showRoute: boolean
  districtClicksDisabled?: boolean
  roadRoute: RoadRoute | null
  highlightDistrict: string
  districtViewMode?: "district" | "state"
  highlightState?: string
  osmScope?: "cg" | "india"
  layers?: Array<{ name: string; active: boolean; available?: boolean }>
  onSelect: (id: number) => void
  onSelectDistrict?: (districtName: string) => void
}

export default function LeafletMap({
  visibleMarkers,
  allMarkers,
  selectedId,
  partnerId,
  showRoute,
  districtClicksDisabled = false,
  roadRoute,
  highlightDistrict,
  districtViewMode = "district",
  highlightState,
  osmScope = "cg",
  layers,
  onSelect,
  onSelectDistrict,
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const tileLayerRef = useRef<L.TileLayer | null>(null)
  const markerLayerRef = useRef<L.LayerGroup | null>(null)
  const routeLayerRef = useRef<L.LayerGroup | null>(null)
  const districtsLayerRef = useRef<L.GeoJSON | null>(null)
  const stateBorderLayerRef = useRef<L.GeoJSON | null>(null)

  const highlightDistrictRef = useRef(highlightDistrict)
  highlightDistrictRef.current = highlightDistrict
  const onSelectDistrictRef = useRef(onSelectDistrict)
  onSelectDistrictRef.current = onSelectDistrict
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

    // 1. Resolve coordinates: Primary = Latitude/Longitude, Fallback = PIN Code
    const resolvedList = visibleMarkers.map((m) => {
      const pin = m.pincode || extractPincode(m.fpoAddress || m.address || (m as any).registeredAddress)
      const fullAddr = m.fpoAddress || m.address || (m as any).registeredAddress
      const coords = resolveMarkerCoordinates({
        x: m.x,
        y: m.y,
        pincode: pin || undefined,
        address: fullAddr,
        fpoAddress: m.fpoAddress,
        district: m.district,
        state: m.state,
      })
      return {
        marker: m,
        lat: coords.lat,
        lng: coords.lng,
        source: coords.source,
      }
    })

    // 2. Spiderfy markers sharing identical or near-identical coordinates
    const coordClashMap = new Map<string, number>()
    resolvedList.forEach(({ lat, lng }) => {
      const key = `${lat.toFixed(3)},${lng.toFixed(3)}`
      coordClashMap.set(key, (coordClashMap.get(key) || 0) + 1)
    })

    const coordOffsetIndex = new Map<string, number>()

    // 3. Render clean individual FPO & APU circular markers
    resolvedList.forEach(({ marker: m, lat: origLat, lng: origLng }) => {
      let lat = origLat
      let lng = origLng
      const key = `${origLat.toFixed(3)},${origLng.toFixed(3)}`
      const clashCount = coordClashMap.get(key) || 1

      if (clashCount > 1) {
        const idx = coordOffsetIndex.get(key) || 0
        coordOffsetIndex.set(key, idx + 1)
        const angle = (idx / clashCount) * 2 * Math.PI
        const radius = 0.0035 // ~380 meters displacement
        lat += Math.sin(angle) * radius
        lng += Math.cos(angle) * radius
      }

      let iconState: "default" | "selected" | "partner" | "dimmed" = "default"
      if (m.id === selectedId) iconState = "selected"
      else if (m.id === partnerId) iconState = "partner"
      else if (selectedId !== null || partnerId !== null) iconState = "dimmed"

      const icon = buildMarkerIcon(m, iconState)
      const marker = L.marker([lat, lng], {
        icon,
        pane: "markersPane", // Ensures markers are strictly on top of all boundary lines
        zIndexOffset: iconState === "selected" ? 1000 : iconState === "partner" ? 900 : 0,
      })

      // Compact hover tooltip (Clean Google Maps style)
      const isFpo = m.type === "fpo"
      const markerColor = getMarkerColor(m.type)
      const pin = m.pincode || extractPincode(m.fpoAddress || m.address)
      const locationText = [m.block, m.district].filter(Boolean).join(", ")

      marker.bindTooltip(
        `<div style="font-family:Inter,sans-serif;font-size:11px;line-height:1.4;max-width:230px;">
          <div style="font-weight:700;color:#0f172a;display:flex;align-items:center;gap:6px;">
            <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${markerColor};flex:none;"></span>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${m.name}</span>
          </div>
          <div style="color:#64748b;font-size:10px;margin-top:2px;">
            ${isFpo ? "🌾 FPO (Farmer Collective)" : "🏭 APU (Processing Unit)"}${locationText ? ` · ${locationText}` : ""}
          </div>
          ${pin ? `<div style="color:#0f172a;font-size:9.5px;font-family:ui-monospace,monospace;font-weight:700;margin-top:2px;">📮 PIN: ${pin}</div>` : ""}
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
  }, [visibleMarkers, selectedId, partnerId])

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

    // ── Dedicated Leaflet Panes with Strict Z-Index Ordering ───────────
    // Layer Order:
    // 1. Basemap (tilePane zIndex 200)
    // 2. District Boundaries (districtsPane zIndex 350)
    // 3. State Boundary Dark Highlight Line (stateBorderPane zIndex 400)
    // 4. Freight Transit Routes (routesPane zIndex 450)
    // 5. FPO and APU Markers (markersPane zIndex 600)
    map.createPane("districtsPane")
    map.getPane("districtsPane")!.style.zIndex = "350"


    map.createPane("stateBorderPane")
    map.getPane("stateBorderPane")!.style.zIndex = "400"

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

    // Clicking map background resets district selection
    map.on("click", () => {
      if (!districtClicksDisabledRef.current) onSelectDistrictRef.current?.("all")
    })

    // ── A. District Boundaries (Dark Slate Highlighted) ────────────────
    const districtsLayer = L.geoJSON(CHHATTISGARH_DISTRICTS_GEOJSON as never, {
      pane: "districtsPane",
      style: {
        color: "#334155",      // Dark slate highlighted district border
        weight: 1.2,           // Crisp clean boundary
        opacity: 0.75,
        fillColor: "#ffffff",
        fillOpacity: 0.0,      // Transparent background
      },
      onEachFeature: (feature, layer) => {
        const name = feature?.properties?.district
        if (name) {
          layer.bindTooltip(`📍 ${name} District`, {
            sticky: true,
            className: "district-map-tooltip",
          })

          layer.on({
            click: (e) => {
              L.DomEvent.stopPropagation(e)
              if (districtClicksDisabledRef.current) return
              onSelectDistrictRef.current?.(name)
            },
            mouseover: () => {
              const pathLayer = layer as L.Path
              const currentHighlight = highlightDistrictRef.current
              const isSelected = currentHighlight && matchDistrictName(currentHighlight, name)
              if (!isSelected) {
                pathLayer.setStyle({
                  color: "#0f172a",
                  weight: 1.8,
                  opacity: 0.95,
                  fillColor: "#e2e8f0",
                  fillOpacity: 0.25,
                })
              }
            },
            mouseout: () => {
              const pathLayer = layer as L.Path
              const currentHighlight = highlightDistrictRef.current
              const isSelected = currentHighlight && matchDistrictName(currentHighlight, name)
              if (!isSelected) {
                pathLayer.setStyle({
                  color: currentHighlight ? "#94a3b8" : "#334155",
                  weight: currentHighlight ? 0.9 : 1.2,
                  opacity: currentHighlight ? 0.4 : 0.75,
                  fillColor: "#ffffff",
                  fillOpacity: 0.0,
                })
              }
            },
          })
        }
      },
    }).addTo(map)
    districtsLayerRef.current = districtsLayer

    // ── B. Chhattisgarh State Outer Boundary (Dark Highlight Color) ────
    // Highlighted with prominent dark color (#0f172a, 2.6px stroke, dashed)
    const stateBorderLayer = L.geoJSON(CG_STATE_OUTER_BORDER_GEOJSON as never, {
      pane: "stateBorderPane",
      style: {
        color: "#0f172a",      // Prominent dark highlight color
        weight: 2.6,           // Bold, well-defined state border
        opacity: 0.95,
        dashArray: "6 3",      // Crisp administrative dash pattern
        lineCap: "round",
        lineJoin: "round",
        fill: false,
      },
      interactive: false,
    }).addTo(map)
    stateBorderLayerRef.current = stateBorderLayer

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

      if (!districtsLayerRef.current) return
      const dBounds = districtsLayerRef.current.getBounds()
      if (stateBorderLayerRef.current) {
        dBounds.extend(stateBorderLayerRef.current.getBounds())
      }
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

    map.on("zoomend", renderMapEntities)

    const closeTransientTooltips = () => {
      markerLayerRef.current?.eachLayer((layer) => layer.closeTooltip())
      districtsLayerRef.current?.eachLayer((layer) => layer.closeTooltip())
      stateBorderLayerRef.current?.eachLayer((layer) => layer.closeTooltip())
    }

    const closeCompetingTooltips = (event: L.TooltipEvent) => {
      const closeOther = (layer: L.Layer) => {
        const tooltip = layer.getTooltip()
        if (tooltip && tooltip !== event.tooltip) layer.closeTooltip()
      }

      markerLayerRef.current?.eachLayer(closeOther)
      districtsLayerRef.current?.eachLayer(closeOther)
      stateBorderLayerRef.current?.eachLayer(closeOther)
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
      districtsLayerRef.current = null
      stateBorderLayerRef.current = null
    }
  }, [renderMapEntities])

  // ── 2. Re-render Markers when visible set or selection changes ─────
  useEffect(() => {
    renderMapEntities()
  }, [renderMapEntities])

  // ── 3. Pan to Selected Marker or re-center on Chhattisgarh ────────
  useEffect(() => {
    if (!mapRef.current) return
    if (selectedId === null) {
      if (!highlightDistrictRef.current && districtsLayerRef.current) {
        mapRef.current.invalidateSize()
        const dBounds = districtsLayerRef.current.getBounds()
        if (stateBorderLayerRef.current) {
          dBounds.extend(stateBorderLayerRef.current.getBounds())
        }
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
      mapRef.current.panTo([coords.lat, coords.lng], { animate: true, duration: 0.4 })
    }
  }, [selectedId, allMarkers])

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
      pane: "routesPane",
    }).addTo(layer)
    const midpoint = routeLatLngs[Math.floor(routeLatLngs.length / 2)]

    L.marker(midpoint, {
      pane: "routeDistancePane",
      icon: L.divIcon({
        html: `<div class="road-distance-label"><span>~${formatKm(roadRoute.distanceKm)}</span></div>`,
        className: "road-distance-marker",
        iconSize: [100, 34],
        iconAnchor: [50, 17],
      }),
    }).addTo(layer)

    if (mapRef.current) {
      // Road geometry can stop short of an organization's mapped point. Include
      // both actual marker coordinates so the route framing always keeps both
      // endpoints visible.
      const start = resolveMarkerCoordinates(A)
      const end = resolveMarkerCoordinates(B)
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

  // ── 5. State & District Selection + Dynamic Zooming ───────────────
  useEffect(() => {
    const map = mapRef.current
    const dLayer = districtsLayerRef.current
    if (!map || !dLayer) return

    if (!highlightDistrict || highlightDistrict === "all") {
      // Restore all districts to dark slate highlight
      dLayer.setStyle({
        color: "#334155",
        weight: 1.2,
        opacity: 0.75,
        fillColor: "#ffffff",
        fillOpacity: 0.0,
      })

      if (highlightState && highlightState !== "all" && highlightState !== "Chhattisgarh") {
        const stateMarkers = allMarkers.filter(
          (m) => m.state.toLowerCase() === highlightState.toLowerCase(),
        )
        if (stateMarkers.length > 0) {
          const coordsList = stateMarkers.map((m) => {
            const c = resolveMarkerCoordinates(m)
            return [c.lat, c.lng] as [number, number]
          })
          map.fitBounds(L.latLngBounds(coordsList), {
            padding: [60, 60],
            maxZoom: 9,
            animate: true,
          })
          return
        }
      }

      if (osmScope !== "india") {
        map.invalidateSize()
        const dBounds = dLayer.getBounds()
        if (stateBorderLayerRef.current) {
          dBounds.extend(stateBorderLayerRef.current.getBounds())
        }
        const { center, zoom } = getChhattisgarhFraming(map, dBounds, 20)
        map.setMinZoom(zoom)
        map.setView(center, zoom, {
          animate: true,
          duration: 0.5,
        })
      }
      return
    }

    let matchedLayer: L.Path | null = null

    // Highlight selected district polygon with dark color highlight
    dLayer.eachLayer((l) => {
      const pathLayer = l as L.Path & { feature?: { properties?: { district?: string } } }
      const districtName = pathLayer.feature?.properties?.district
      if (districtName && matchDistrictName(highlightDistrict, districtName)) {
        pathLayer.setStyle({
          color: "#0f172a",      // Bold dark highlight
          weight: 2.4,
          opacity: 1.0,
          fillColor: "#0f172a",  // Dark highlight tint
          fillOpacity: 0.12,
        })
        matchedLayer = pathLayer
        pathLayer.bringToFront()
      } else {
        pathLayer.setStyle({
          color: "#94a3b8",
          weight: 0.9,
          opacity: 0.45,
          fillColor: "#ffffff",
          fillOpacity: 0.0,
        })
      }
    })

    if (districtViewMode === "state") {
      // The district filter remains active for marker visibility, but restore
      // every boundary to the normal visible style at the state-wide zoom.
      dLayer.setStyle({
        color: "#334155",
        weight: 1.25,
        opacity: 0.85,
        fillColor: "#ffffff",
        fillOpacity: 0,
      })
      map.invalidateSize()
      const stateBounds = dLayer.getBounds()
      if (stateBorderLayerRef.current) {
        stateBounds.extend(stateBorderLayerRef.current.getBounds())
      }
      const { center, zoom } = getChhattisgarhFraming(map, stateBounds, 20)
      map.setView(center, zoom, { animate: true, duration: 0.5 })
      return
    }

    if (matchedLayer && "getBounds" in matchedLayer) {
      map.fitBounds((matchedLayer as L.Polygon).getBounds(), {
        padding: [40, 40],
        maxZoom: 10,
        animate: true,
      })
    } else {
      const borderMarker = allMarkers.find(
        (m) => m.district.toLowerCase() === highlightDistrict.toLowerCase(),
      )
      if (borderMarker) {
        const coords = resolveMarkerCoordinates(borderMarker)
        map.flyTo([coords.lat, coords.lng], 9, { animate: true, duration: 0.8 })
      }
    }
  }, [highlightDistrict, highlightState, allMarkers, osmScope, districtViewMode])

  // ── 6. All India View vs Chhattisgarh Focus Scope ─────────────────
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
        if (stateBorderLayerRef.current) {
          dBounds.extend(stateBorderLayerRef.current.getBounds())
        }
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

    // 2. State & District Boundaries
    const boundaries = layers.find((l) => l.name.includes("Boundaries"))
    const boundariesActive = (boundaries?.available ?? true) ? (boundaries?.active ?? true) : false
    if (districtsLayerRef.current) {
      if (boundariesActive && !map.hasLayer(districtsLayerRef.current)) {
        districtsLayerRef.current.addTo(map)
      } else if (!boundariesActive && map.hasLayer(districtsLayerRef.current)) {
        map.removeLayer(districtsLayerRef.current)
      }
    }
    if (stateBorderLayerRef.current) {
      if (boundariesActive && !map.hasLayer(stateBorderLayerRef.current)) {
        stateBorderLayerRef.current.addTo(map)
      } else if (!boundariesActive && map.hasLayer(stateBorderLayerRef.current)) {
        map.removeLayer(stateBorderLayerRef.current)
      }
    }

    // 3. Connecting Road Freight Corridors
    const corridors = layers.find((l) => l.name.includes("Corridors"))
    const corridorsActive = (corridors?.available ?? true) ? (corridors?.active ?? true) : false
    if (routeLayerRef.current) {
      if (corridorsActive && !map.hasLayer(routeLayerRef.current)) {
        routeLayerRef.current.addTo(map)
      } else if (!corridorsActive && map.hasLayer(routeLayerRef.current)) {
        map.removeLayer(routeLayerRef.current)
      }
    }
  }, [layers])

  return (
    <div
      ref={containerRef}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        zIndex: 1,
        backgroundColor: "#f8fafc",
      }}
    />
  )
}
