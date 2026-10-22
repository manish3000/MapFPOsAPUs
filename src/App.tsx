import { useMemo, useState, useEffect } from "react"
import Icon from "./components/common/Icon"
import LeafletMap from "./components/map/LeafletMap"
import ProfileDrawer from "./components/profile/ProfileDrawer"
import FilterSidebar from "./components/filters/FilterSidebar"
import MatchingModal from "./components/matching/MatchingModal"
import InsightsModal from "./components/common/InsightsModal"
import HelpModal from "./components/common/HelpModal"
import { markers, ALL_DISTRICTS } from "./data/markers"
import { findCanonicalDistrict } from "./data/cgBoundary"
import type { AppFilters, MarkerItem } from "./types"
import { formatKm, haversineKm } from "./utils/distance"
import { sharedCrops } from "./utils/matching"

export default function App() {
  // ── States ────────────────────────────────────────────────────────
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [partnerId, setPartnerId] = useState<number | null>(null)
  const [showRoute, setShowRoute] = useState<boolean>(true)
  const [borderMode, setBorderMode] = useState<boolean>(true)
  const [mobileFilters, setMobileFilters] = useState<boolean>(false)
  const [searchQuery, setSearchQuery] = useState<string>("")
  const [matchmakerOpen, setMatchmakerOpen] = useState<boolean>(false)
  const [insightsOpen, setInsightsOpen] = useState<boolean>(false)
  const [helpOpen, setHelpOpen] = useState<boolean>(false)
  const [lang, setLang] = useState<"en" | "hi">("en")
  const [layersOpen, setLayersOpen] = useState<boolean>(false)
  const [osmScope, setOsmScope] = useState<"cg" | "india">("cg")

  // Map layer toggle states
  const [layers, setLayers] = useState([
    { name: "OpenStreetMap India Base Map", active: true },
    { name: "State & District Boundaries", active: true },
    { name: "e-NAM Mandis & APMCs", active: true },
    { name: "Agri Warehouses & Cold Storages", active: true },
    { name: "Connecting Road Freight Corridors", active: true },
  ])

  // Filters state
  const [filters, setFilters] = useState<AppFilters>({
    type: "all",
    state: "all",
    division: "all",
    district: "all",
    crops: [],
    healthMin: 40,
    healthMax: 100,
    lifecycle: "all",
    availability: "all",
    verifiedOnly: false,
    maxDistance: 200,
  })

  // ── Reset all filters ─────────────────────────────────────────────
  const handleResetFilters = () => {
    setFilters({
      type: "all",
      state: "all",
      division: "all",
      district: "all",
      crops: [],
      healthMin: 40,
      healthMax: 100,
      lifecycle: "all",
      availability: "all",
      verifiedOnly: false,
      maxDistance: 200,
    })
    setSearchQuery("")
  }

  // ── Filter markers ────────────────────────────────────────────────
  const visibleMarkers = useMemo(() => {
    return markers.filter((m) => {
      // Border mode filter
      if (!borderMode && m.border) return false

      // Search query (name, district, crop, officer)
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const matchesName = m.name.toLowerCase().includes(q)
        const matchesDistrict = m.district.toLowerCase().includes(q)
        const matchesCrop = m.crops.some((c) => c.toLowerCase().includes(q))
        const matchesOfficer = m.officer?.toLowerCase().includes(q)
        if (!matchesName && !matchesDistrict && !matchesCrop && !matchesOfficer) {
          return false
        }
      }

      // Organization Type
      if (filters.type !== "all" && m.type !== filters.type) return false

      // State filter
      if (filters.state && filters.state !== "all" && m.state.toLowerCase() !== filters.state.toLowerCase()) {
        return false
      }

      // Division filter
      if (filters.division && filters.division !== "all" && m.division !== filters.division) {
        return false
      }

      // District filter
      if (filters.district !== "all" && m.district !== filters.district) return false

      // Crops multi-select filter
      if (filters.crops.length > 0) {
        const hasMatchingCrop = filters.crops.some((c) => m.crops.includes(c))
        if (!hasMatchingCrop) return false
      }

      // Health Score
      if (m.score < filters.healthMin) return false

      // Lifecycle
      if (filters.lifecycle !== "all" && m.lifecycle !== filters.lifecycle) return false

      // Availability
      if (filters.availability !== "all" && m.availability !== filters.availability) return false

      // Verified Only
      if (filters.verifiedOnly && !m.verified) return false

      return true
    })
  }, [borderMode, searchQuery, filters])

  // ── Selected entity objects ───────────────────────────────────────
  const selected = useMemo(() => markers.find((m) => m.id === selectedId) || null, [selectedId])
  const partner = useMemo(() => markers.find((m) => m.id === partnerId) || null, [partnerId])

  // Route calculation between selected and partner
  const routeStats = useMemo(() => {
    if (!selected || !partner) return null
    const dist = haversineKm(selected.y, selected.x, partner.y, partner.x)
    const common = sharedCrops(selected, partner)
    const hours = (dist / 42).toFixed(1)
    return { dist, common, hours }
  }, [selected, partner])

  // ── OpenStreetMap India Dynamic Camera Target ─────────────────────
  const mapUrl = useMemo(() => {
    if (selected) {
      return `https://www.openstreetmap.in/?geolocate=false#11/${selected.y}/${selected.x}`
    }
    if (filters.district !== "all") {
      const distMarkers = markers.filter(
        (m) => m.district.toLowerCase() === filters.district.toLowerCase()
      )
      if (distMarkers.length > 0) {
        const avgY = (distMarkers.reduce((sum, m) => sum + m.y, 0) / distMarkers.length).toFixed(4)
        const avgX = (distMarkers.reduce((sum, m) => sum + m.x, 0) / distMarkers.length).toFixed(4)
        return `https://www.openstreetmap.in/?geolocate=false#10/${avgY}/${avgX}`
      }
    }
    if (osmScope === "india") {
      return "https://www.openstreetmap.in/?geolocate=false#5/22.5/82.5"
    }
    return "https://www.openstreetmap.in/?geolocate=false#7/21.2/81.8"
  }, [selected, filters.district, osmScope])

  // ── Connect partner from matching modal or profile ────────────────
  const handleConnect = (source: MarkerItem, target: MarkerItem) => {
    setSelectedId(source.id)
    setPartnerId(target.id)
    setShowRoute(true)
  }

  // ── Swap route directions ─────────────────────────────────────────
  const handleSwapRoute = () => {
    if (selectedId && partnerId) {
      const prevSource = selectedId
      setSelectedId(partnerId)
      setPartnerId(prevSource)
    }
  }

  // Keyboard shortcut (⌘K or Ctrl+K)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault()
        document.getElementById("main-search-input")?.focus()
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [])

  // Dynamic counts for KPI strip
  const cgFposCount = markers.filter((m) => m.type === "fpo" && !m.border).length
  const cgApusCount = markers.filter((m) => m.type === "apu" && !m.border).length
  const borderFposCount = markers.filter((m) => m.type === "fpo" && m.border).length
  const borderApusCount = markers.filter((m) => m.type === "apu" && m.border).length

  return (
    <div className="app-shell">
      {/* ── Topbar (Slim Height: 46px) ─────────────────────────────── */}
      <header className="topbar">
        <div className="topbar__brand">
          <div className="brand-logo" title="Chhattisgarh Agriculture Department">
            <Icon name="leaf" size={17} />
          </div>
          <div className="brand-text">
            <strong>
              CG FPO <span>&</span> APU Map
            </strong>
            <small>
              {lang === "en" ? "Chhattisgarh Agri Directory" : "छत्तीसगढ़ कृषि उत्पादक मानचित्र"}
            </small>
          </div>
        </div>

        {/* Global Search Bar */}
        <div className="topbar__search">
          <Icon name="search" size={14} />
          <input
            id="main-search-input"
            aria-label="Search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              lang === "en"
                ? "Search FPO, APU, crop, district or officer…"
                : "एफपीओ, एपीयू, फसल, या जिला खोजें…"
            }
          />
          {searchQuery ? (
            <button
              type="button"
              className="search-clear-btn"
              onClick={() => setSearchQuery("")}
              title="Clear search"
            >
              <Icon name="close" size={13} />
            </button>
          ) : (
            <kbd>⌘ K</kbd>
          )}
        </div>

        {/* Topbar Navigation Actions */}
        <nav className="topbar__nav">
          <button
            type="button"
            className="nav-btn nav-btn--highlight"
            onClick={() => setMatchmakerOpen(true)}
            title="Open FPO ↔ APU Smart Matchmaker"
          >
            <Icon name="spark" size={14} />
            <span>{lang === "en" ? "FPO–APU Matcher" : "स्मार्ट मिलान"}</span>
          </button>

          <button
            type="button"
            className="nav-btn"
            onClick={() => setInsightsOpen(true)}
            title="View Statewide Production & Capacity Insights"
          >
            <Icon name="map" size={14} />
            <span>{lang === "en" ? "Insights" : "आंकड़े"}</span>
          </button>

          <button
            type="button"
            className="nav-btn nav-btn--lang"
            onClick={() => setLang((l) => (l === "en" ? "hi" : "en"))}
            title="Toggle Language / भाषा बदलें"
          >
            <Icon name="globe" size={13} />
            <span>{lang === "en" ? "हिंदी" : "English"}</span>
          </button>

          <button
            type="button"
            className="nav-btn nav-btn--icon"
            onClick={() => setHelpOpen(true)}
            aria-label="Dashboard Guide & Help"
            title="Dashboard Guide & Help"
          >
            <Icon name="help" size={15} />
          </button>

          <div className="nav-btn nav-btn--user" title="Current session: Public Viewer">
            <span className="user-avatar">CG</span>
            <span className="user-info">
              <small>Govt. Agri Portal</small>
              <strong>Portal Viewer</strong>
            </span>
          </div>

          {/* Mobile Filter Toggle */}
          <button
            type="button"
            className="nav-btn nav-btn--mobile-filter"
            onClick={() => setMobileFilters(true)}
          >
            <Icon name="filter" size={15} />
          </button>
        </nav>
      </header>

      {/* ── KPI Strip (Slim Height: 38px) ──────────────────────────── */}
      <div className="kpi-strip">
        <div className="scope-pills">
          <button
            className={`scope-pill ${!borderMode ? "scope-pill--active" : ""}`}
            onClick={() => setBorderMode(false)}
            type="button"
            title="View Chhattisgarh State Only"
          >
            Chhattisgarh Only
          </button>
          <button
            className={`scope-pill ${borderMode ? "scope-pill--active" : ""}`}
            onClick={() => setBorderMode(true)}
            type="button"
            title="Include Border District Hubs (Odisha, Maharashtra)"
          >
            + Border Districts
          </button>
        </div>

        <div className="kpi-strip__divider" />

        <div className="kpi-item">
          <span className="kpi-badge kpi-badge--fpo">
            <Icon name="leaf" size={11} />
          </span>
          <div>
            <small>Chhattisgarh</small>
            <strong>
              {cgFposCount} <em>FPOs</em>
            </strong>
          </div>
          <div className="kpi-sep" />
          <div>
            <strong>
              {cgApusCount} <em>APUs</em>
            </strong>
          </div>
        </div>

        {borderMode && (
          <>
            <div className="kpi-strip__divider" />
            <div className="kpi-item">
              <span className="kpi-badge kpi-badge--border">
                <Icon name="building" size={11} />
              </span>
              <div>
                <small>Border Hubs</small>
                <strong>
                  {borderFposCount} <em>FPOs</em>
                </strong>
              </div>
              <div className="kpi-sep" />
              <div>
                <strong>
                  {borderApusCount} <em>APUs</em>
                </strong>
              </div>
            </div>
          </>
        )}

        <div className="kpi-strip__divider" />

        <div className="kpi-members">
          <small>Farmers Mobilized</small>
          <strong>14,800+</strong>
        </div>

        <div className="kpi-strip__divider" />

        <div className="kpi-members">
          <small>Processing Volume</small>
          <strong>12,400 MT/yr</strong>
        </div>

        <div className="kpi-showing">
          <span className="pulse-dot" />
          Showing <strong>{visibleMarkers.length}</strong> of {markers.length} Entities
        </div>
      </div>

      {/* ── Main Workspace: Sidebar + Map + Drawer ─────────────────── */}
      <div className="workspace">
        {/* Desktop Filter Sidebar */}
        <FilterSidebar
          filters={filters}
          setFilters={setFilters}
          totalResults={visibleMarkers.length}
          onReset={handleResetFilters}
          onOpenMatchmaker={() => setMatchmakerOpen(true)}
          visibleMarkers={visibleMarkers}
          selectedId={selectedId}
          onSelectMarker={(id) => {
            setSelectedId(id)
            setPartnerId(null)
          }}
        />

        {/* Map Canvas */}
        <div className="map-canvas">
          {/* Active Filter Chips Bar */}
          <div className="active-filter-bar">
            <Icon name="filter" size={13} />
            {filters.type !== "all" && (
              <span className="active-filter-chip">
                Type: {filters.type.toUpperCase()}
                <button
                  type="button"
                  onClick={() => setFilters((f) => ({ ...f, type: "all" }))}
                >
                  ×
                </button>
              </span>
            )}
            {filters.district !== "all" && (
              <span className="active-filter-chip">
                District: {filters.district}
                <button
                  type="button"
                  onClick={() => setFilters((f) => ({ ...f, district: "all", division: "all" }))}
                >
                  ×
                </button>
              </span>
            )}
            {filters.crops.map((c) => (
              <span key={c} className="active-filter-chip active-filter-chip--crop">
                Crop: {c}
                <button
                  type="button"
                  onClick={() =>
                    setFilters((f) => ({
                      ...f,
                      crops: f.crops.filter((item) => item !== c),
                    }))
                  }
                >
                  ×
                </button>
              </span>
            ))}
            {filters.healthMin > 40 && (
              <span className="active-filter-chip">
                Score ≥ {filters.healthMin}
                <button
                  type="button"
                  onClick={() => setFilters((f) => ({ ...f, healthMin: 40 }))}
                >
                  ×
                </button>
              </span>
            )}
            {filters.verifiedOnly && (
              <span className="active-filter-chip">
                ✓ Verified
                <button
                  type="button"
                  onClick={() => setFilters((f) => ({ ...f, verifiedOnly: false }))}
                >
                  ×
                </button>
              </span>
            )}
            {searchQuery && (
              <span className="active-filter-chip">
                Search: &quot;{searchQuery}&quot;
                <button type="button" onClick={() => setSearchQuery("")}>
                  ×
                </button>
              </span>
            )}

            {(filters.type !== "all" ||
              filters.district !== "all" ||
              filters.crops.length > 0 ||
              filters.healthMin > 40 ||
              filters.verifiedOnly ||
              searchQuery) && (
                <button
                  className="clear-all-filters-btn"
                  type="button"
                  onClick={handleResetFilters}
                >
                  Clear all filters
                </button>
              )}
          </div>

          {/* Interactive Route Corridor HUD (when FPO and APU are connected) */}
          {selected && partner && routeStats && (
            <div className="route-corridor-hud">
              <div className="route-corridor-hud__nodes">
                <div className={`node-badge node-badge--${selected.type}`}>
                  <span>{selected.type.toUpperCase()}</span>
                  <strong>{selected.name}</strong>
                  <small>📍 {selected.district}</small>
                </div>

                <div className="corridor-mid">
                  <div className="corridor-line">
                    <span className="corridor-dist">
                      <Icon name="ruler" size={12} /> {formatKm(routeStats.dist)}
                    </span>
                  </div>
                  <span className="corridor-time">
                    ~{routeStats.hours} hrs transit · {routeStats.common.join(", ") || "General Freight"}
                  </span>
                </div>

                <div className={`node-badge node-badge--${partner.type}`}>
                  <span>{partner.type.toUpperCase()}</span>
                  <strong>{partner.name}</strong>
                  <small>📍 {partner.district}</small>
                </div>
              </div>

              <div className="route-corridor-hud__actions">
                <button
                  type="button"
                  className="corridor-btn"
                  onClick={handleSwapRoute}
                  title="Reverse direction"
                >
                  <Icon name="compare" size={13} /> Swap
                </button>
                <button
                  type="button"
                  className={`corridor-btn ${showRoute ? "corridor-btn--active" : ""}`}
                  onClick={() => setShowRoute((v) => !v)}
                  title="Toggle dashed polyline route on map"
                >
                  <Icon name="route" size={13} /> {showRoute ? "Hide Line" : "Show Line"}
                </button>
                <button
                  type="button"
                  className="corridor-btn corridor-btn--danger"
                  onClick={() => setPartnerId(null)}
                  title="Disconnect corridor"
                >
                  <Icon name="x" size={13} /> Clear
                </button>
              </div>
            </div>
          )}

          {/* Interactive OpenStreetMap Leaflet Canvas */}
          <LeafletMap
            visibleMarkers={visibleMarkers}
            allMarkers={markers}
            selectedId={selectedId}
            partnerId={partnerId}
            showRoute={showRoute}
            highlightDistrict={filters.district !== "all" ? filters.district : ""}
            highlightState={filters.state}
            osmScope={osmScope}
            onSelect={(id) => {
              if (selectedId && selectedId !== id) {
                const first = markers.find((m) => m.id === selectedId)
                const second = markers.find((m) => m.id === id)
                if (first && second && first.type !== second.type) {
                  setPartnerId(id)
                  setShowRoute(true)
                  return
                }
              }
              setSelectedId(id)
            }}
            onSelectDistrict={(featureName) => {
              if (featureName === "all") {
                setFilters((f) => ({ ...f, district: "all", division: "all" }))
                return
              }
              const canonical = findCanonicalDistrict(featureName, ALL_DISTRICTS)
              setFilters((f) => {
                if (f.district === canonical) {
                  return { ...f, district: "all", division: "all" }
                }
                return { ...f, district: canonical, division: "all" }
              })
            }}
          />

          {/* Map Overlay Controls */}
          <div className="map-overlay map-overlay--layers">
            <button
              type="button"
              className="overlay-btn overlay-btn--layers"
              onClick={() => setLayersOpen((v) => !v)}
            >
              <Icon name="layers" size={14} />
              <span>Layers</span>
              <span className="layers-count">{layers.filter((l) => l.active).length}</span>
            </button>

            {layersOpen && (
              <div className="layers-popover">
                <div className="layers-popover__head">
                  <strong>GIS Infrastructure Layers</strong>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setLayersOpen(false)}
                  >
                    <Icon name="x" size={13} />
                  </button>
                </div>
                {layers.map((l, i) => (
                  <label key={l.name} className="layer-row">
                    <span>{l.name}</span>
                    <input
                      type="checkbox"
                      checked={l.active}
                      onChange={() =>
                        setLayers((prev) =>
                          prev.map((item, idx) =>
                            idx === i ? { ...item, active: !item.active } : item
                          )
                        )
                      }
                    />
                  </label>
                ))}
              </div>
            )}
          </div>

          {/* Map Controls */}
          <div className="map-overlay map-overlay--zoom-home">
            <button
              type="button"
              className="overlay-btn"
              onClick={() => {
                setSelectedId(null)
                setPartnerId(null)
                setOsmScope((s) => (s === "cg" ? "india" : "cg"))
              }}
              title="Toggle between All India view and Chhattisgarh state focus on OpenStreetMap"
            >
              <Icon name="expand" size={13} />
              <span>{osmScope === "cg" ? "View All India (SOI)" : "Chhattisgarh Focus"}</span>
            </button>
            {(filters.district !== "all" || filters.state !== "all" || selectedId !== null) && (
              <button
                type="button"
                className="overlay-btn"
                onClick={() => {
                  setFilters((f) => ({ ...f, district: "all", state: "all", division: "all" }))
                  setSelectedId(null)
                  setPartnerId(null)
                  setOsmScope("cg")
                }}
                title="Reset View to Chhattisgarh State"
              >
                <Icon name="close" size={12} />
                <span>Reset View</span>
              </button>
            )}
          </div>

          {/* Legend */}
          <div className="map-overlay map-overlay--legend">
            <div className="mini-legend">
              <span className="legend-dot legend-dot--fpo">
                <Icon name="leaf" size={9} />
              </span>{" "}
              FPO (Farmer Collective)
              <span className="legend-dot legend-dot--apu" style={{ marginLeft: 10 }}>
                <Icon name="factory" size={9} />
              </span>{" "}
              APU (Processing Unit)
            </div>
            <div className="mini-legend" style={{ marginTop: 4 }}>
              <span className="score-pill" style={{ background: "#16a34a" }} /> Strong (85+)
              <span className="score-pill" style={{ background: "#15803d" }} /> Good (70+)
              <span className="score-pill" style={{ background: "#d97706" }} /> Fair (55+)
              <span style={{ marginLeft: 8, display: "inline-flex", alignItems: "center", gap: 3, fontSize: "10px", color: "var(--slate-600)" }}>
                <span style={{ width: 10, height: 3, background: "#f59e0b", borderRadius: 2 }} />
                🇮🇳 Sovereign Boundary
              </span>
            </div>
          </div>

          {/* Attribution */}
          <div className="map-overlay map-overlay--attr">
            <Icon name="check" size={11} />
            CG Agriculture Dept · OpenStreetMap (India Sovereign Focus) · Survey of India Compliant Boundaries
          </div>
        </div>

        {/* Profile Drawer */}
        {selected && (
          <ProfileDrawer
            marker={selected}
            allMarkers={markers}
            onClose={() => {
              setSelectedId(null)
              setPartnerId(null)
            }}
            onSelectPartner={(target) => {
              setPartnerId(target.id)
              setShowRoute(true)
            }}
            currentPartnerId={partnerId}
          />
        )}
      </div>

      {/* ── Modals ─────────────────────────────────────────────────── */}
      {/* 1. Smart Matchmaker Modal */}
      <MatchingModal
        isOpen={matchmakerOpen}
        onClose={() => setMatchmakerOpen(false)}
        allMarkers={markers}
        onConnect={handleConnect}
        initialSelectedId={selectedId}
      />

      {/* 2. Insights Analytics Modal */}
      <InsightsModal
        isOpen={insightsOpen}
        onClose={() => setInsightsOpen(false)}
        markers={visibleMarkers}
      />

      {/* 3. User Guide & Help Modal */}
      <HelpModal isOpen={helpOpen} onClose={() => setHelpOpen(false)} />

      {/* ── Mobile Filter Drawer ───────────────────────────────────── */}
      {mobileFilters && (
        <div className="mobile-overlay" onClick={() => setMobileFilters(false)}>
          <div className="mobile-overlay__scrim" />
          <div onClick={(e) => e.stopPropagation()}>
            <FilterSidebar
              filters={filters}
              setFilters={setFilters}
              totalResults={visibleMarkers.length}
              onReset={handleResetFilters}
              onOpenMatchmaker={() => {
                setMobileFilters(false)
                setMatchmakerOpen(true)
              }}
              onClose={() => setMobileFilters(false)}
              visibleMarkers={visibleMarkers}
              selectedId={selectedId}
              onSelectMarker={(id) => {
                setSelectedId(id)
                setPartnerId(null)
                setMobileFilters(false)
              }}
            />
          </div>
        </div>
      )}
    </div>
  )
}
