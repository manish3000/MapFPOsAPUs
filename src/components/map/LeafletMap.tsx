import { useEffect, useRef, useCallback } from "react"
import L from "leaflet"
import "leaflet/dist/leaflet.css"
import type { MarkerItem } from "../../types"
import {
  CG_STATE_OUTER_BORDER_GEOJSON,
  CHHATTISGARH_DISTRICTS_GEOJSON,
  matchDistrictName,
} from "../../data/cgBoundary"
import {
  INDIA_NATIONAL_BORDER_GEOJSON,
  POK_TERRITORIES_GEOJSON,
} from "../../data/indiaBoundary"
import { haversineKm, formatKm } from "../../utils/distance"
import { resolveMarkerCoordinates } from "../../utils/geolocation"

// ── Color and Scoring Helpers ────────────────────────────────────────
function scoreColor(score: number): string {
  if (score >= 85) return "#16a34a"
  if (score >= 70) return "#15803d"
  if (score >= 55) return "#d97706"
  return "#b91c1c"
}

// ── Rich Popup HTML ──────────────────────────────────────────────────
function buildPopupHtml(m: MarkerItem): string {
  const isFpo = m.type === "fpo"
  const color = isFpo ? "#15803d" : "#ea580c"
  const bg = isFpo ? "#f0fdf4" : "#fff7ed"
  const typeLabel = isFpo ? "🌾 FPO (Farmer Collective)" : "🏭 APU (Processing Unit)"
  const isProc = m.hasProcessingFacility === "Yes" || m.hasProcessingFacility === true
  const isPilot = m.willingForContractFarming === "Yes" || m.willingForContractFarming === true

  return `<div style="padding:12px 14px;min-width:220px;font-family:Inter,sans-serif;">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;">
      <span style="padding:2px 7px;border-radius:4px;background:${bg};color:${color};font-size:9.5px;font-weight:800;letter-spacing:.4px;">${typeLabel}</span>
      <div style="display:flex;gap:4px;">
        ${m.isSample ? `<span style="padding:2px 5px;border-radius:4px;background:#fef3c7;color:#92400e;font-size:8.5px;font-weight:700;">🧪 Sample</span>` : `<span style="padding:2px 5px;border-radius:4px;background:#dcfce7;color:#166534;font-size:8.5px;font-weight:700;">🏛️ Official</span>`}
        ${m.verified ? `<span style="padding:2px 5px;border-radius:4px;background:#dcfce7;color:#14532d;font-size:8.5px;font-weight:700;">✓ Verified</span>` : ""}
      </div>
    </div>
    <strong style="font-size:12.5px;font-weight:700;color:#0f172a;line-height:1.3;display:block;margin-bottom:3px;">${m.name}</strong>
    ${m.brandName ? `<span style="font-size:10px;font-weight:600;color:#16a34a;display:block;margin-bottom:3px;">🏷️ Brand: ${m.brandName}</span>` : ""}
    <span style="font-size:10.5px;color:#64748b;display:block;margin-bottom:6px;">📍 ${m.block ? `${m.block}, ` : ""}${m.district}, ${m.state}${m.pincode ? ` · PIN: ${m.pincode}` : ""}</span>
    ${m.cin ? `<div style="font-family:ui-monospace,SFMono-Regular,monospace;font-size:9.5px;color:#334155;background:#f8fafc;border:1px solid #e2e8f0;padding:2px 6px;border-radius:4px;margin-bottom:8px;font-weight:600;">CIN: ${m.cin}</div>` : ""}
    
    <div style="display:flex;gap:4px;margin-bottom:8px;flex-wrap:wrap;">
      ${(m.crops || []).slice(0, 4).map((c: string) => `<span style="padding:2px 7px;border-radius:10px;background:#f1f5f9;color:#334155;font-size:9.5px;font-weight:600;">${c}</span>`).join("")}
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
function buildMarkerIcon(
  m: MarkerItem,
  state: "default" | "selected" | "partner" | "dimmed",
  zoom: number,
): L.DivIcon {
  const isFpo = m.type === "fpo"
  const isSelected = state === "selected" || state === "partner"
  const isDimmed = state === "dimmed"
  const color =
    state === "partner"
      ? "#ea580c"
      : isFpo
        ? scoreColor(m.score)
        : "#ea580c"

  // Compact, consistent icon sizes: 26px default, 34px when selected
  const pinSize = isSelected ? 34 : zoom < 9 ? 24 : 28
  const iconSize = Math.round(pinSize * 0.44)

  const iconSvg = isFpo
    ? `<svg width="${iconSize}" height="${iconSize}" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 4C12 4 5 7 5 14c0 3 2 5 5 5 7 0 10-7 10-15Z"/><path d="M4 21c3-5 7-8 12-11"/></svg>`
    : `<svg width="${iconSize}" height="${iconSize}" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21V10l6 3V9l6 4V5h6v16H3Z"/></svg>`

  const pulseHtml = isSelected
    ? `<span style="position:absolute;inset:-6px;border-radius:inherit;border:2.5px solid ${color};opacity:0.6;animation:mapPulse 1.6s ease-out infinite;"></span>`
    : ""

  let labelTagHtml = ""
  if (isSelected) {
    labelTagHtml = `<div class="cg-marker-tag cg-marker-tag--selected" style="max-width:160px;">
      <span>${m.name}</span>
      <span class="cg-marker-score" style="background:${color};color:white;">${m.score}</span>
    </div>`
  } else if (zoom >= 12) {
    labelTagHtml = `<div class="cg-marker-tag" style="max-width:150px;">
      <span>${m.name}</span>
      <span class="cg-marker-score" style="background:#f1f5f9;color:${color};">${m.score}</span>
    </div>`
  }

  const pinClass = isFpo ? "cg-marker-pin cg-marker-pin--fpo" : "cg-marker-pin cg-marker-pin--apu"
  const selectedClass = isSelected ? "cg-marker-pin--selected" : ""

  const html = `
    <div class="cg-marker-container" style="opacity:${isDimmed ? 0.38 : 1};">
      <div class="${pinClass} ${selectedClass}" style="width:${pinSize}px;height:${pinSize}px;background:${color};">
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
  highlightDistrict: string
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
  highlightDistrict,
  highlightState = "all",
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
  const instancesRef = useRef<Map<number, L.Marker>>(new Map())

  const highlightDistrictRef = useRef(highlightDistrict)
  highlightDistrictRef.current = highlightDistrict
  const onSelectDistrictRef = useRef(onSelectDistrict)
  onSelectDistrictRef.current = onSelectDistrict
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect
  const selectedIdRef = useRef(selectedId)
  selectedIdRef.current = selectedId

  // ── Render Individual FPO & APU Markers Directly (No Badges/Labels) ──
  const renderMapEntities = useCallback(() => {
    const map = mapRef.current
    const markerLayer = markerLayerRef.current

    if (!map || !markerLayer) return

    markerLayer.clearLayers()
    instancesRef.current.clear()

    const zoom = Math.floor(map.getZoom())

    // 1. Resolve coordinates: Primary = Latitude/Longitude, Fallback = PIN Code
    const resolvedList = visibleMarkers.map((m) => {
      const coords = resolveMarkerCoordinates(m)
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

    // 3. Render ONLY individual FPO & APU markers (NO count badges, NO district labels)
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

      const icon = buildMarkerIcon(m, iconState, zoom)
      const marker = L.marker([lat, lng], {
        icon,
        zIndexOffset: iconState === "selected" ? 1000 : iconState === "partner" ? 900 : 0,
      })

      // Hover tooltip
      marker.bindTooltip(
        `${m.type === "fpo" ? "🌾" : "🏭"} <strong>${m.name}</strong> · ${m.district}${m.pincode ? ` (${m.pincode})` : ""} · Score: ${m.score}`,
        {
          direction: "top",
          offset: [0, -14],
          className: "cg-marker-hover-tooltip",
        },
      )

      // Clickable details popup
      marker.bindPopup(buildPopupHtml(m), {
        closeButton: false,
        offset: [0, -18],
        className: "fpo-popup",
        maxWidth: 240,
      })

      marker.on("click", (e) => {
        L.DomEvent.stopPropagation(e)
        onSelectRef.current(m.id)
      })

      marker.addTo(markerLayer)
      instancesRef.current.set(m.id, marker)

      if (m.id === selectedId || m.id === partnerId) {
        marker.openPopup()
      }
    })
  }, [visibleMarkers, selectedId, partnerId])

  // ── 1. Initialize Map Instance ─────────────────────────────────────
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    // Configure Map bounds strictly for Chhattisgarh with fractional zoom support for exact ~80% state area coverage
    const map = L.map(containerRef.current, {
      center: [21.15, 82.00],
      zoom: 6.85,
      minZoom: 6.0, // Ensures Chhattisgarh is always focused and occupies at least 40% (up to 85%) of map area
      maxZoom: 18,
      zoomSnap: 0.05, // Enables smooth fractional zoom
      zoomDelta: 0.25,
      maxBounds: [
        [16.5, 78.5], // South-West bound (locks camera to focus strictly on CG and bordering hubs)
        [25.5, 86.5], // North-East bound
      ],
      maxBoundsViscosity: 0.95, // Prevents panning away from Chhattisgarh
      zoomControl: false,
      attributionControl: false,
    })

    // Clean ESRI Canvas World Light Gray base map
    const tileLayer = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
      {
        maxZoom: 18,
        minZoom: 4,
        attribution:
          '&copy; <a href="https://www.esri.com/">Esri</a>, HERE · Survey of India Sovereign Boundaries',
      },
    )
    tileLayer.addTo(map)
    tileLayerRef.current = tileLayer

    // Zoom controls bottom-right
    L.control.zoom({ position: "bottomright" }).addTo(map)

    // Clicking map background resets district selection
    map.on("click", () => {
      onSelectDistrictRef.current?.("all")
    })

    // ── A. Highlight India's Sovereign National Boundary ─────────────
    // 1. Ambient golden-amber aura around sovereign boundary
    L.geoJSON(INDIA_NATIONAL_BORDER_GEOJSON as never, {
      style: {
        color: "#ea580c",
        weight: 6,
        opacity: 0.35,
        lineCap: "round",
        lineJoin: "round",
      },
      interactive: false,
    }).addTo(map)

    // 2. Crisp national border line (Survey of India Mandate, PoK & CoK)
    L.geoJSON(INDIA_NATIONAL_BORDER_GEOJSON as never, {
      style: {
        color: "#f59e0b",
        weight: 2.8,
        opacity: 0.95,
        lineCap: "round",
        lineJoin: "round",
        dashArray: "8 4",
      },
      onEachFeature: (_, layer) => {
        layer.bindTooltip("🇮🇳 Sovereign National Boundary of India (Survey of India Mandate)", {
          sticky: true,
          className: "india-boundary-tooltip",
        })
      },
    }).addTo(map)

    // 3. Sovereign Territories of India (Jammu & Kashmir / Ladakh PoK/CoK)
    L.geoJSON(POK_TERRITORIES_GEOJSON as never, {
      style: {
        color: "#f59e0b",
        weight: 1,
        opacity: 0.6,
        fillColor: "#fbbf24",
        fillOpacity: 0.08,
      },
      onEachFeature: (feature, layer) => {
        const name = feature?.properties?.name
        const region = feature?.properties?.region
        if (name) {
          layer.bindTooltip(`🇮🇳 ${name} — ${region || "Sovereign Territory of India"}`, {
            sticky: true,
            className: "soi-territory-tooltip",
          })
        }
      },
    }).addTo(map)

    // ── B. Highlight Chhattisgarh State & District Boundaries ─────────
    // 4. Detailed 33 District Polygons with hover & click-to-zoom
    const districtsLayer = L.geoJSON(CHHATTISGARH_DISTRICTS_GEOJSON as never, {
      style: {
        color: "#16a34a",
        weight: 1.2,
        opacity: 0.45,
        fillColor: "#15803d",
        fillOpacity: 0.04,
      },
      onEachFeature: (feature, layer) => {
        const name = feature?.properties?.district
        if (name) {
          layer.bindTooltip(`📍 ${name} District, Chhattisgarh`, {
            sticky: true,
            className: "district-map-tooltip",
          })

          layer.on({
            click: (e) => {
              L.DomEvent.stopPropagation(e)
              onSelectDistrictRef.current?.(name)
            },
            mouseover: () => {
              const pathLayer = layer as L.Path
              const currentHighlight = highlightDistrictRef.current
              const isSelected = currentHighlight && matchDistrictName(currentHighlight, name)
              if (!isSelected) {
                pathLayer.setStyle({
                  color: "#16a34a",
                  weight: 2.4,
                  opacity: 0.9,
                  fillOpacity: 0.14,
                })
              }
            },
            mouseout: () => {
              const pathLayer = layer as L.Path
              const currentHighlight = highlightDistrictRef.current
              const isSelected = currentHighlight && matchDistrictName(currentHighlight, name)
              if (!isSelected) {
                pathLayer.setStyle({
                  color: currentHighlight ? "#94a3b8" : "#16a34a",
                  weight: 1.2,
                  opacity: currentHighlight ? 0.3 : 0.45,
                  fillColor: "#15803d",
                  fillOpacity: currentHighlight ? 0.015 : 0.04,
                })
              }
            },
          })
        }
      },
    }).addTo(map)
    districtsLayerRef.current = districtsLayer

    // 5. Chhattisgarh State Outer Border Glow (ambient green glow)
    L.geoJSON(CG_STATE_OUTER_BORDER_GEOJSON as never, {
      style: {
        color: "#22c55e",
        weight: 6,
        opacity: 0.35,
        lineCap: "round",
        lineJoin: "round",
      },
      interactive: false,
    }).addTo(map)

    // 6. Chhattisgarh State Outer Perimeter Line (Sharp & Authentic)
    L.geoJSON(CG_STATE_OUTER_BORDER_GEOJSON as never, {
      style: {
        color: "#15803d",
        weight: 3.2,
        opacity: 1,
        lineCap: "round",
        lineJoin: "round",
      },
      interactive: false,
    }).addTo(map)

    // Dynamic Camera Lock: Ensures Chhattisgarh always occupies at least 40% (and ~75-85% at default) of the map area
    const updateCgCameraLock = (animate = false) => {
      if (!mapRef.current || !districtsLayerRef.current) return
      const currentMap = mapRef.current
      currentMap.invalidateSize()
      const dBounds = districtsLayerRef.current.getBounds()

      // Calculate the exact zoom level where Chhattisgarh fits inside the container
      const fitZoom = currentMap.getBoundsZoom(dBounds, false, L.point(16, 16))
      // Restricting minZoom to (fitZoom - 0.45) guarantees Chhattisgarh occupies >= 40% of viewport area
      const minAllowableZoom = Math.max(6.2, fitZoom - 0.45)
      currentMap.setMinZoom(minAllowableZoom)

      // Strict camera lock: Chhattisgarh cannot be scrolled or panned away
      const padLat = 0.5
      const padLng = 0.6
      const strictBounds = L.latLngBounds(
        [dBounds.getSouth() - padLat, dBounds.getWest() - padLng],
        [dBounds.getNorth() + padLat, dBounds.getEast() + padLng],
      )
      currentMap.setMaxBounds(strictBounds)
      currentMap.options.maxBoundsViscosity = 1.0

      if (!highlightDistrictRef.current && !selectedIdRef.current) {
        currentMap.fitBounds(dBounds, {
          paddingTopLeft: [16, 16],
          paddingBottomRight: [16, 16],
          animate,
          duration: animate ? 0.6 : undefined,
        })
      }
    }

    // Layers Setup: Only markers and route layer (no labelLayer or cluster badges)
    const mLayer = L.layerGroup().addTo(map)
    markerLayerRef.current = mLayer

    const rLayer = L.layerGroup().addTo(map)
    routeLayerRef.current = rLayer

    mapRef.current = map

    // Initial fit ensuring Chhattisgarh state occupies ~80% of map area
    updateCgCameraLock(false)
    const initTimer = setTimeout(() => updateCgCameraLock(false), 200)

    // Listen to container resizing (e.g., sidebar toggling or window resizing)
    let resizeObserver: ResizeObserver | null = null
    if (containerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        updateCgCameraLock(false)
      })
      resizeObserver.observe(containerRef.current)
    }

    map.on("zoomend", renderMapEntities)

    return () => {
      clearTimeout(initTimer)
      if (resizeObserver) {
        resizeObserver.disconnect()
      }
      map.remove()
      mapRef.current = null
      markerLayerRef.current = null
      routeLayerRef.current = null
      districtsLayerRef.current = null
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
        mapRef.current.fitBounds(districtsLayerRef.current.getBounds(), {
          paddingTopLeft: [16, 16],
          paddingBottomRight: [16, 16],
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
      const inst = instancesRef.current.get(selectedId)
      if (inst) inst.openPopup()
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

    const coordsA = resolveMarkerCoordinates(A)
    const coordsB = resolveMarkerCoordinates(B)

    const dist = haversineKm(coordsA.lat, coordsA.lng, coordsB.lat, coordsB.lng)
    const midLat = (coordsA.lat + coordsB.lat) / 2
    const midLng = (coordsA.lng + coordsB.lng) / 2

    // Dashed Route Corridor
    L.polyline(
      [
        [coordsA.lat, coordsA.lng],
        [coordsB.lat, coordsB.lng],
      ],
      { color: "#1d4ed8", weight: 3.5, dashArray: "10 6", opacity: 0.9 },
    ).addTo(layer)

    // Midpoint Distance & Transit Time Marker
    L.marker([midLat, midLng], {
      icon: L.divIcon({
        html: `<div style="
          background:white;border:1.5px solid #1d4ed8;border-radius:8px;
          padding:4px 10px;font-size:11px;font-weight:700;color:#1d4ed8;
          box-shadow:0 3px 10px rgba(0,0,0,.18);white-space:nowrap;
          font-family:Inter,sans-serif;display:flex;align-items:center;gap:4px;
        ">🛣️ ${formatKm(dist)} (~${Math.max(1, Math.round(dist / 42))}h)</div>`,
        className: "",
        iconAnchor: [45, 14],
      }),
    }).addTo(layer)

    // Smoothly fit bounds to both connected nodes
    if (mapRef.current) {
      mapRef.current.fitBounds(
        L.latLngBounds([coordsA.lat, coordsA.lng], [coordsB.lat, coordsB.lng]),
        { padding: [80, 80], animate: true },
      )
    }
  }, [showRoute, selectedId, partnerId, allMarkers])

  // ── 5. State & District Selection + Dynamic Zooming ───────────────
  useEffect(() => {
    const map = mapRef.current
    const dLayer = districtsLayerRef.current
    if (!map || !dLayer) return

    if (!highlightDistrict || highlightDistrict === "all") {
      // Restore all districts to subtle default
      dLayer.setStyle({
        color: "#16a34a",
        weight: 1.2,
        opacity: 0.45,
        fillColor: "#15803d",
        fillOpacity: 0.04,
      })

      // If a specific neighboring state is selected, zoom to that state's border corridor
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
        // Guarantee Chhattisgarh occupies ~80% of map area
        map.invalidateSize()
        map.fitBounds(dLayer.getBounds(), {
          paddingTopLeft: [12, 12],
          paddingBottomRight: [12, 12],
          animate: true,
          duration: 0.5,
        })
      }
      return
    }

    let matchedLayer: L.Path | null = null

    // Highlight selected district polygon
    dLayer.eachLayer((l) => {
      const pathLayer = l as L.Path & { feature?: { properties?: { district?: string } } }
      const districtName = pathLayer.feature?.properties?.district
      if (districtName && matchDistrictName(highlightDistrict, districtName)) {
        pathLayer.setStyle({
          color: "#1d4ed8",
          weight: 3.2,
          opacity: 1,
          fillColor: "#3b82f6",
          fillOpacity: 0.22,
        })
        matchedLayer = pathLayer
        pathLayer.bringToFront()
      } else {
        pathLayer.setStyle({
          color: "#94a3b8",
          weight: 1,
          opacity: 0.3,
          fillColor: "#15803d",
          fillOpacity: 0.015,
        })
      }
    })

    // Zoom smoothly into exact bounds of selected district
    if (matchedLayer && "getBounds" in matchedLayer) {
      map.fitBounds((matchedLayer as L.Polygon).getBounds(), {
        padding: [40, 40],
        maxZoom: 10,
        animate: true,
      })
    } else {
      // Border district outside CG
      const borderMarker = allMarkers.find(
        (m) => m.district.toLowerCase() === highlightDistrict.toLowerCase(),
      )
      if (borderMarker) {
        const coords = resolveMarkerCoordinates(borderMarker)
        map.flyTo([coords.lat, coords.lng], 9, { animate: true, duration: 0.8 })
      }
    }
  }, [highlightDistrict, highlightState, allMarkers, osmScope])

  // ── 6. All India View vs Chhattisgarh Focus Scope ─────────────────
  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    if (osmScope === "india") {
      map.flyTo([23.5, 82.5], 5, { animate: true, duration: 0.9 })
    } else if (osmScope === "cg" && !highlightDistrictRef.current) {
      const dLayer = districtsLayerRef.current
      if (dLayer) {
        map.invalidateSize()
        map.fitBounds(dLayer.getBounds(), {
          paddingTopLeft: [12, 12],
          paddingBottomRight: [12, 12],
          animate: true,
          duration: 0.5,
        })
      } else {
        map.flyTo([21.15, 82.05], 6.85, { animate: true, duration: 0.7 })
      }
    }
  }, [osmScope])

  // ── 7. Dynamic GIS Infrastructure Layer Toggling ──────────────────
  useEffect(() => {
    const map = mapRef.current
    if (!map || !layers) return

    // 1. OpenStreetMap India Base Map Tile Layer
    const baseMap = layers.find((l) => l.name.includes("Base Map"))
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
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", zIndex: 1 }}
    />
  )
}
