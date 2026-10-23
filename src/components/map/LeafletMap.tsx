import { useEffect, useRef } from "react"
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

// ── Color and Styling Helpers ────────────────────────────────────────
function scoreColor(score: number) {
  if (score >= 85) return "#16a34a"
  if (score >= 70) return "#15803d"
  if (score >= 55) return "#d97706"
  return "#b91c1c"
}

function buildIcon(
  m: MarkerItem,
  state: "default" | "selected" | "partner" | "dimmed",
) {
  const isFpo = m.type === "fpo"
  const color =
    state === "partner"
      ? "#e8710a"
      : state === "dimmed"
        ? "#94a3b8"
        : isFpo
          ? scoreColor(m.score)
          : "#ea580c"

  const sz = state === "selected" || state === "partner" ? 44 : state === "dimmed" ? 28 : 36

  const border =
    state === "selected"
      ? `border:3px solid white;box-shadow:0 0 0 3px ${color},0 6px 20px rgba(0,0,0,.28);`
      : state === "partner"
        ? `border:3px solid white;box-shadow:0 0 0 3px #ea580c,0 6px 20px rgba(0,0,0,.28);`
        : m.border
          ? "border:2.5px dashed #3b82f6;box-shadow:0 3px 10px rgba(59,130,246,.25);"
          : "border:2.5px solid rgba(255,255,255,.95);box-shadow:0 3px 10px rgba(0,0,0,.18);"

  // FPO has organic teardrop marker; APU has modern industrial rounded-square marker
  const shape = isFpo ? "50% 50% 50% 8px" : "10px"
  const rotate = isFpo ? "rotate(-45deg)" : "none"

  const pulse =
    state === "selected" || state === "partner"
      ? `<span style="
          position:absolute;inset:-8px;border-radius:inherit;
          border:2.5px solid ${color};opacity:.45;
          animation:mapPulse 1.6s ease-out infinite;
        "></span>`
      : ""

  const iconSvg = isFpo
    ? `<svg width="${Math.round(sz * 0.4)}" height="${Math.round(sz * 0.4)}" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" style="transform:rotate(45deg)"><path d="M20 4C12 4 5 7 5 14c0 3 2 5 5 5 7 0 10-7 10-15Z"/><path d="M4 21c3-5 7-8 12-11"/></svg>`
    : `<svg width="${Math.round(sz * 0.42)}" height="${Math.round(sz * 0.42)}" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21V10l6 3V9l6 4V5h6v16H3Z"/></svg>`

  const html = `<style>@keyframes mapPulse{0%{transform:scale(1);opacity:.45}100%{transform:scale(1.6);opacity:0}}</style>
    <div style="position:relative;width:${sz}px;height:${sz}px;
      background:${color};border-radius:${shape};transform:${rotate};
      display:grid;place-items:center;${border}
      opacity:${state === "dimmed" ? 0.45 : 1};
      transition:all .18s ease;cursor:pointer;"
      title="${m.name} (${m.type.toUpperCase()})">
      ${pulse}${iconSvg}
    </div>`

  return L.divIcon({ html, iconSize: [sz, sz], iconAnchor: [sz / 2, sz / 2], className: "" })
}

function buildPopupHtml(m: MarkerItem) {
  const isFpo = m.type === "fpo"
  const color = isFpo ? "#15803d" : "#ea580c"
  const bg = isFpo ? "#f0fdf4" : "#fff7ed"
  const typeLabel = isFpo ? "🌾 FPO (Farmer Collective)" : "🏭 APU (Processing Unit)"

  return `<div style="padding:12px 14px;min-width:215px;font-family:Inter,sans-serif;">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;">
      <span style="padding:2px 7px;border-radius:4px;background:${bg};color:${color};font-size:9.5px;font-weight:800;letter-spacing:.4px;">${typeLabel}</span>
      ${m.verified ? `<span style="padding:2px 6px;border-radius:4px;background:#dcfce7;color:#14532d;font-size:9px;font-weight:700;">✓ Verified</span>` : ""}
    </div>
    <strong style="font-size:12.5px;font-weight:700;color:#0f172a;line-height:1.3;display:block;margin-bottom:3px;">${m.name}</strong>
    <span style="font-size:10.5px;color:#64748b;display:block;margin-bottom:6px;">📍 ${m.district}, ${m.state}</span>
    ${m.cin ? `<div style="font-family:ui-monospace,SFMono-Regular,monospace;font-size:9.5px;color:#334155;background:#f8fafc;border:1px solid #e2e8f0;padding:2px 6px;border-radius:4px;margin-bottom:8px;font-weight:600;">CIN: ${m.cin}</div>` : ""}
    
    <div style="display:flex;gap:4px;margin-bottom:8px;flex-wrap:wrap;">
      ${m.crops.map((c: string) => `<span style="padding:2px 7px;border-radius:10px;background:#f1f5f9;color:#334155;font-size:9.5px;font-weight:600;">${c}</span>`).join("")}
    </div>

    <div style="display:flex;align-items:center;justify-content:space-between;padding-top:7px;border-top:1px solid #e2e8f0;font-size:11px;">
      <span style="color:#64748b;">${isFpo ? "Annual Harvest" : "Processing Capacity"}</span>
      <strong style="color:#0f172a;font-weight:700;">${isFpo ? (m.production ? `${m.production} MT/yr` : "Active") : (m.capacity ? `${m.capacity} MT/yr` : "Active")}</strong>
    </div>

    <div style="display:flex;align-items:center;justify-content:space-between;margin-top:4px;font-size:11px;">
      <span style="color:#64748b;">Health Score</span>
      <strong style="color:${scoreColor(m.score)};font-weight:800;">${m.score} / 100</strong>
    </div>

    <div style="margin-top:8px;padding-top:6px;border-top:1px dashed #e2e8f0;font-size:10px;color:#15803d;font-weight:600;">
      📋 Full MCA & Registry Details in Side Panel →
    </div>
  </div>`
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
  onSelect,
  onSelectDistrict,
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const markerLayerRef = useRef<L.LayerGroup | null>(null)
  const routeLayerRef = useRef<L.LayerGroup | null>(null)
  const districtsLayerRef = useRef<L.GeoJSON | null>(null)
  const instancesRef = useRef<Map<number, L.Marker>>(new Map())

  const highlightDistrictRef = useRef(highlightDistrict)
  highlightDistrictRef.current = highlightDistrict
  const onSelectDistrictRef = useRef(onSelectDistrict)
  onSelectDistrictRef.current = onSelectDistrict

  // ── 1. Initialize Map Instance ─────────────────────────────────────
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    // Configure Map bounds strictly for India
    const map = L.map(containerRef.current, {
      center: [21.2, 81.8],
      zoom: 7,
      minZoom: 4,
      maxZoom: 18,
      maxBounds: [
        [5.0, 67.0],
        [38.5, 98.5],
      ],
      maxBoundsViscosity: 0.9,
      zoomControl: false,
      attributionControl: false,
    })

    // OpenStreetMap standard tile layer
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      minZoom: 4,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors · Survey of India Sovereign Boundaries',
    }).addTo(map)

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
                  weight: 2.5,
                  opacity: 0.9,
                  fillOpacity: 0.16,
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

    // Initial fit to state bounds centered on Chhattisgarh + neighboring states
    map.fitBounds(districtsLayer.getBounds(), { padding: [28, 28] })

    // Marker Layer Group
    const mLayer = L.layerGroup().addTo(map)
    markerLayerRef.current = mLayer

    // Route Polyline Layer Group
    const rLayer = L.layerGroup().addTo(map)
    routeLayerRef.current = rLayer

    mapRef.current = map
    return () => {
      map.remove()
      mapRef.current = null
      markerLayerRef.current = null
      routeLayerRef.current = null
      districtsLayerRef.current = null
    }
  }, [])

  // ── 2. Redraw Markers when Visible Set or Selection Changes ───────
  useEffect(() => {
    const layer = markerLayerRef.current
    if (!layer) return
    layer.clearLayers()
    instancesRef.current.clear()

    visibleMarkers.forEach((m) => {
      let iconState: "default" | "selected" | "partner" | "dimmed" = "default"
      if (m.id === selectedId) iconState = "selected"
      else if (m.id === partnerId) iconState = "partner"
      else if (selectedId !== null || partnerId !== null) iconState = "dimmed"

      const icon = buildIcon(m, iconState)
      const marker = L.marker([m.y, m.x], { icon })
        .bindPopup(buildPopupHtml(m), {
          closeButton: false,
          offset: [0, -18],
          className: "fpo-popup",
          maxWidth: 240,
        })
        .on("click", () => onSelect(m.id))

      marker.addTo(layer)
      instancesRef.current.set(m.id, marker)

      if (m.id === selectedId || m.id === partnerId) {
        marker.openPopup()
      }
    })
  }, [visibleMarkers, selectedId, partnerId, onSelect])

  // ── 3. Pan to Selected Marker ─────────────────────────────────────
  useEffect(() => {
    if (!mapRef.current || selectedId === null) return
    const m = allMarkers.find((x) => x.id === selectedId)
    if (m) {
      mapRef.current.panTo([m.y, m.x], { animate: true, duration: 0.4 })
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

    const dist = haversineKm(A.y, A.x, B.y, B.x)
    const midLat = (A.y + B.y) / 2
    const midLng = (A.x + B.x) / 2

    // Dashed Route Corridor
    L.polyline(
      [
        [A.y, A.x],
        [B.y, B.x],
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
        L.latLngBounds([A.y, A.x], [B.y, B.x]),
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
          map.fitBounds(
            L.latLngBounds(stateMarkers.map((m) => [m.y, m.x])),
            { padding: [70, 70], maxZoom: 9, animate: true },
          )
          return
        }
      }

      if (osmScope !== "india") {
        map.fitBounds(dLayer.getBounds(), { padding: [28, 28], animate: true })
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
          weight: 3.5,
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
      const borderMarker = allMarkers.find((m) => m.district.toLowerCase() === highlightDistrict.toLowerCase())
      if (borderMarker) {
        map.flyTo([borderMarker.y, borderMarker.x], 9, { animate: true, duration: 0.8 })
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
        map.fitBounds(dLayer.getBounds(), { padding: [28, 28], animate: true })
      } else {
        map.flyTo([21.2, 81.8], 7, { animate: true, duration: 0.7 })
      }
    }
  }, [osmScope])

  return (
    <div
      ref={containerRef}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", zIndex: 1 }}
    />
  )
}
