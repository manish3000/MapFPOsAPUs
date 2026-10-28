import { useMemo, useState, useEffect } from "react"
import Icon from "./components/common/Icon"
import LeafletMap from "./components/map/LeafletMap"
import ProfileDrawer from "./components/profile/ProfileDrawer"
import DistrictUnitsDrawer from "./components/profile/DistrictUnitsDrawer"
import FilterSidebar from "./components/filters/FilterSidebar"
import MatchingModal from "./components/matching/MatchingModal"
import InsightsModal from "./components/common/InsightsModal"
import HelpModal from "./components/common/HelpModal"
import AdminDashboard from "./admin/AdminDashboard"
import AdminLoginPage from "./admin/AdminLoginPage"
import ViewerIPLimitModal from "./admin/ViewerIPLimitModal"
import {
  subscribeViewerIP,
  getViewerIPSnapshot,
  evaluateViewerAccess,
  releaseViewerSession,
} from "./admin/viewerIpGuard"
import type { ViewerIPStatus } from "./admin/viewerIpGuard"
import { useAuthStore, initAuth, logout } from "./admin/authStore"
import { useAdminStore, getIntegratedMarkers } from "./admin/adminStore"
import { ROLE_LABELS } from "./admin/authTypes"
import "./admin/admin.css"
import { markers, ALL_DISTRICTS } from "./data/markers"
import { findCanonicalDistrict, matchDistrictName } from "./data/cgBoundary"
import type { AppFilters, MarkerItem } from "./types"
import { formatKm, haversineKm } from "./utils/distance"
import { sharedCrops } from "./utils/matching"
import { openDashboardInNewTab, isDashboardRoute, closeOrReturnToMap } from "./utils/navigation"

export default function App() {
  // ── States ────────────────────────────────────────────────────────
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [activeDistrict, setActiveDistrict] = useState<string | null>(null)
  const [partnerId, setPartnerId] = useState<number | null>(null)
  const [showRoute, setShowRoute] = useState<boolean>(true)
  const [borderMode] = useState<boolean>(true)
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false)
  const [mobileFilters, setMobileFilters] = useState<boolean>(false)
  const [searchQuery, setSearchQuery] = useState<string>("")
  const [matchmakerOpen, setMatchmakerOpen] = useState<boolean>(false)
  const [insightsOpen, setInsightsOpen] = useState<boolean>(false)
  const [helpOpen, setHelpOpen] = useState<boolean>(false)
  const [adminView, setAdminView] = useState<"closed" | "login" | "dashboard">("closed")
  const auth = useAuthStore()
  const { fpos, apus } = useAdminStore()

  // Invalidate map size when sidebar collapses or expands
  useEffect(() => {
    const timer = setTimeout(() => {
      window.dispatchEvent(new Event("resize"))
    }, 260)
    return () => clearTimeout(timer)
  }, [sidebarCollapsed])
  const isDedicatedTab = isDashboardRoute()

  // Live integrated markers synced from admin database
  const activeMarkers = useMemo(() => {
    const live = getIntegratedMarkers()
    return live.length > 0 ? live : markers
  }, [fpos, apus])

  // Viewer IP access limit tracking (1 active viewer per IP)
  const [viewerStatus, setViewerStatus] = useState<ViewerIPStatus>(() => getViewerIPSnapshot())

  // Initialize auth on mount
  useEffect(() => { initAuth() }, [])

  // Manage viewer IP lease: evaluate on mount/auth change, sync cross-tab
  useEffect(() => {
    if (isDedicatedTab) {
      // In dedicated dashboard/login tab, we don't hold the public map viewer lease
      return
    }
    if (!auth.currentUser) {
      evaluateViewerAccess()
    } else {
      releaseViewerSession()
    }

    const unsub = subscribeViewerIP(() => {
      setViewerStatus({ ...getViewerIPSnapshot() })
    })

    return () => {
      unsub()
    }
  }, [auth.currentUser, isDedicatedTab])
  const [lang, setLang] = useState<"en" | "hi">("en")
  const [layersOpen, setLayersOpen] = useState<boolean>(false)
  const [osmScope] = useState<"cg" | "india">("cg")

  // Map layer toggle states (e-NAM Mandis, Warehouses & Road Corridors disabled until datasets are linked)
  const [layers, setLayers] = useState([
    { name: "OpenStreetMap India Base Map", active: true, available: true },
    { name: "State & District Boundaries", active: true, available: true },
    { name: "e-NAM Mandis & APMCs", active: false, available: false },
    { name: "Agri Warehouses & Cold Storages", active: false, available: false },
    { name: "Connecting Road Freight Corridors", active: false, available: false },
  ])

  // Filters state
  const [filters, setFilters] = useState<AppFilters>({
    type: "all",
    state: "all",
    division: "all",
    district: "all",
    block: "all",
    crops: [],
    healthMin: 40,
    healthMax: 100,
    lifecycle: "all",
    availability: "all",
    verifiedOnly: false,
    maxDistance: 200,
    processingFacility: "all",
    willingContractFarming: "all",
    promotingAgency: "all",
    dataSource: "all",
  })

  // Markers located in the active district
  const districtMarkers = useMemo(() => {
    if (!activeDistrict || activeDistrict === "all") return []
    return activeMarkers.filter((m) => {
      if (m.district === activeDistrict) return true
      const target = activeDistrict.toLowerCase().replace(/[^a-z]/g, "")
      const mDist = m.district.toLowerCase().replace(/[^a-z]/g, "")
      if (mDist === target) return true
      if (mDist.includes(target) || target.includes(mDist)) return true
      return matchDistrictName(activeDistrict, m.district)
    })
  }, [activeMarkers, activeDistrict])

  // Sync activeDistrict if filters.district changes externally (e.g. from sidebar dropdown)
  useEffect(() => {
    if (filters.district && filters.district !== "all") {
      setActiveDistrict(filters.district)
    } else if (filters.district === "all" && activeDistrict) {
      setActiveDistrict(null)
    }
  }, [filters.district])

  // ── Reset all filters ─────────────────────────────────────────────
  const handleResetFilters = () => {
    setFilters({
      type: "all",
      state: "all",
      division: "all",
      district: "all",
      block: "all",
      crops: [],
      healthMin: 40,
      healthMax: 100,
      lifecycle: "all",
      availability: "all",
      verifiedOnly: false,
      maxDistance: 200,
      processingFacility: "all",
      willingContractFarming: "all",
      promotingAgency: "all",
      dataSource: "all",
    })
    setSearchQuery("")
    setActiveDistrict(null)
  }

  // ── Filter markers ────────────────────────────────────────────────
  const visibleMarkers = useMemo(() => {
    return activeMarkers.filter((m) => {
      // Border mode filter
      if (!borderMode && m.border) return false

      // Search query (name, district, crop, officer, brand, legal form)
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const matchesName = m.name.toLowerCase().includes(q)
        const matchesDistrict = m.district.toLowerCase().includes(q)
        const matchesBlock = m.block ? m.block.toLowerCase().includes(q) : false
        const matchesCrop = m.crops.some((c) => c.toLowerCase().includes(q)) || (m.cropName ? m.cropName.toLowerCase().includes(q) : false)
        const matchesOfficer = m.officer?.toLowerCase().includes(q) || (m.ceoName ? m.ceoName.toLowerCase().includes(q) : false)
        const matchesPincode = m.pincode?.includes(q)
        const matchesAddress = m.address?.toLowerCase().includes(q)
        const matchesBrand = m.brandName ? m.brandName.toLowerCase().includes(q) : false
        if (!matchesName && !matchesDistrict && !matchesBlock && !matchesCrop && !matchesOfficer && !matchesPincode && !matchesAddress && !matchesBrand) {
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

      // Block filter
      if (filters.block && filters.block !== "all") {
        if (!m.block || m.block.toLowerCase() !== filters.block.toLowerCase()) {
          return false
        }
      }

      // Crops multi-select filter
      if (filters.crops.length > 0) {
        const hasMatchingCrop = filters.crops.some((c) => m.crops.includes(c))
        if (!hasMatchingCrop) return false
      }

      // Processing Facility (Yes / No)
      if (filters.processingFacility && filters.processingFacility !== "all") {
        const hasFac = m.hasProcessingFacility === "Yes" || m.hasProcessingFacility === true
        if (filters.processingFacility === "yes" && !hasFac) return false
        if (filters.processingFacility === "no" && hasFac) return false
      }

      // Willingness for Pilot / Contract Farming (Yes / No)
      if (filters.willingContractFarming && filters.willingContractFarming !== "all") {
        const isWilling = m.willingForContractFarming === "Yes" || m.willingForContractFarming === true
        if (filters.willingContractFarming === "yes" && !isWilling) return false
        if (filters.willingContractFarming === "no" && isWilling) return false
      }

      // Promoting Agency
      if (filters.promotingAgency && filters.promotingAgency !== "all") {
        if (!m.promotingAgency || m.promotingAgency.toLowerCase() !== filters.promotingAgency.toLowerCase()) {
          return false
        }
      }

      // Data Source filter (Official Records vs Sample/Demo Data)
      if (filters.dataSource && filters.dataSource !== "all") {
        if (filters.dataSource === "official" && m.isSample) return false
        if (filters.dataSource === "sample" && !m.isSample) return false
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
  }, [borderMode, searchQuery, filters, activeMarkers])

  // Active filter status check for HUD chip bar
  const hasActiveFilters = useMemo(() => {
    return Boolean(
      filters.type !== "all" ||
      filters.district !== "all" ||
      (filters.block && filters.block !== "all") ||
      filters.crops.length > 0 ||
      filters.healthMin > 40 ||
      (filters.division && filters.division !== "all") ||
      (filters.state && filters.state !== "all") ||
      (filters.processingFacility && filters.processingFacility !== "all") ||
      (filters.willingContractFarming && filters.willingContractFarming !== "all") ||
      (filters.promotingAgency && filters.promotingAgency !== "all") ||
      (filters.dataSource && filters.dataSource !== "all") ||
      filters.lifecycle !== "all" ||
      filters.availability !== "all" ||
      filters.verifiedOnly ||
      searchQuery.trim()
    )
  }, [filters, searchQuery])

  // ── Selected entity objects ───────────────────────────────────────
  const selected = useMemo(() => activeMarkers.find((m) => m.id === selectedId) || null, [selectedId, activeMarkers])
  const partner = useMemo(() => activeMarkers.find((m) => m.id === partnerId) || null, [partnerId, activeMarkers])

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
      const distMarkers = activeMarkers.filter(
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
  }, [selected, filters.district, osmScope, activeMarkers])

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
  const cgFposCount = activeMarkers.filter((m) => m.type === "fpo" && !m.border).length
  const cgApusCount = activeMarkers.filter((m) => m.type === "apu" && !m.border).length
  const borderFposCount = activeMarkers.filter((m) => m.type === "fpo" && m.border).length
  const borderApusCount = activeMarkers.filter((m) => m.type === "apu" && m.border).length

  // ── Dedicated Dashboard / Login Route (New Tab / Window) ───────────
  if (isDedicatedTab) {
    if (auth.currentUser) {
      return <AdminDashboard onClose={closeOrReturnToMap} />
    }
    return (
      <div className="admin-overlay">
        <AdminLoginPage
          onBackToMap={closeOrReturnToMap}
          onLoginSuccess={() => {
            // authStore updates session, triggering immediate render of AdminDashboard
          }}
        />
      </div>
    )
  }

  return (
    <div className="app-shell">
      {/* ── Topbar (Slim Height: 46px) ─────────────────────────────── */}
      <header className="topbar">
        <div className="topbar__brand">
          <div className="brand-logo" title="Chhattisgarh Agriculture Department">
            <Icon name="leaf" size={13} />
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
          <Icon name="search" size={13} />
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
              <Icon name="close" size={12} />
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
            <Icon name="spark" size={13} />
            <span>{lang === "en" ? "FPO–APU Matcher" : "स्मार्ट मिलान"}</span>
          </button>

          <button
            type="button"
            className="nav-btn"
            onClick={() => setInsightsOpen(true)}
            title="View Statewide Production & Capacity Insights"
          >
            <Icon name="map" size={13} />
            <span>{lang === "en" ? "Insights" : "आंकड़े"}</span>
          </button>

          <button
            type="button"
            className="nav-btn nav-btn--lang"
            onClick={() => setLang((l) => (l === "en" ? "hi" : "en"))}
            title="Toggle Language / भाषा बदलें"
          >
            <Icon name="globe" size={12} />
            <span>{lang === "en" ? "हिंदी" : "English"}</span>
          </button>

          <button
            type="button"
            className="nav-btn nav-btn--icon"
            onClick={() => setHelpOpen(true)}
            aria-label="Dashboard Guide & Help"
            title="Dashboard Guide & Help"
          >
            <Icon name="help" size={13} />
          </button>

          {auth.currentUser ? (
            <>
              <button
                type="button"
                className="nav-btn nav-btn--dashboard"
                onClick={() => openDashboardInNewTab("dashboard")}
                title="Open Dashboard (opens in new browser tab / window)"
              >
                <Icon name="lock" size={12} />
                <span className="full-text">Open Dashboard</span>
                <span className="short-text">Dashboard</span>
                <Icon name="external" size={11} className="ext-icon" />
              </button>
              <div
                className="nav-btn nav-btn--user"
                title={`Logged in as ${auth.currentUser.fullName} (${ROLE_LABELS[auth.currentUser.role]}) · Click to open Dashboard in new tab`}
                onClick={() => openDashboardInNewTab("dashboard")}
                style={{ cursor: "pointer" }}
              >
                <span className="user-avatar" style={{ background: auth.currentUser.role === 'admin' ? '#15803d' : '#0284c7', color: 'white' }}>
                  {auth.currentUser.fullName.split(' ').map(n => n[0]).join('').slice(0, 2)}
                </span>
                <span className="user-info">
                  <small>{ROLE_LABELS[auth.currentUser.role]}</small>
                  <strong>{auth.currentUser.fullName}</strong>
                </span>
              </div>
              <button
                type="button"
                className="nav-btn nav-btn--icon"
                onClick={() => { logout(); }}
                title="Sign out"
                style={{ color: '#ef4444' }}
              >
                <Icon name="x" size={13} />
              </button>
            </>
          ) : (
            <button
              type="button"
              className="nav-btn nav-btn--dashboard"
              onClick={() => openDashboardInNewTab("login")}
              title="Login / Open Dashboard (opens in new browser tab / window)"
            >
              <Icon name="lock" size={12} />
              <span className="full-text">Login / Open Dashboard</span>
              <span className="short-text">Login</span>
              <Icon name="external" size={11} className="ext-icon" />
            </button>
          )}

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

      {/* ── KPI Strip (Ultra-slim: 26px) ──────────────────────────── */}
      <div className="kpi-strip">
        <div className="kpi-item">
          <span className="kpi-badge kpi-badge--fpo">
            <Icon name="leaf" size={10} />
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
                <Icon name="building" size={10} />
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
          Showing <strong>{visibleMarkers.length}</strong> of {activeMarkers.length} Entities
        </div>
      </div>

      {/* ── Main Workspace: Sidebar + Map + Drawer ─────────────────── */}
      <div className="workspace">
        {/* Desktop Filter Sidebar */}
        <FilterSidebar
          className={sidebarCollapsed ? "filter-sidebar--collapsed" : ""}
          filters={filters}
          setFilters={setFilters}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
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
          {/* Docked Edge Tab Toggle on the border between Sidebar and Map */}
          <button
            type="button"
            className={`sidebar-edge-tab ${sidebarCollapsed ? "sidebar-edge-tab--collapsed" : ""}`}
            onClick={() => setSidebarCollapsed((v) => !v)}
            title={sidebarCollapsed ? "Open Filters Panel" : "Collapse Filters Panel (Maximize Map)"}
            aria-label={sidebarCollapsed ? "Open Filters" : "Collapse Filters"}
          >
            <Icon name={sidebarCollapsed ? "chevronRight" : "chevronLeft"} size={13} />
          </button>

          {/* When sidebar is collapsed, show sleek "Show Filters" Pill on Map */}
          {sidebarCollapsed && (
            <button
              type="button"
              className="sidebar-expand-pill"
              onClick={() => setSidebarCollapsed(false)}
              title="Open Filter Panel"
            >
              <Icon name="sidebarOpen" size={15} />
              <span>Show Filters</span>
              <span className="sidebar-expand-badge">{visibleMarkers.length}</span>
            </button>
          )}

          {/* Active Filter Chips Bar (rendered only when active filters exist) */}
          {hasActiveFilters && (
            <div className={`active-filter-bar ${sidebarCollapsed ? "active-filter-bar--collapsed-offset" : ""}`}>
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
                    onClick={() => {
                      setFilters((f) => ({ ...f, district: "all", division: "all" }))
                      setActiveDistrict(null)
                    }}
                  >
                    ×
                  </button>
                </span>
              )}
              {filters.block && filters.block !== "all" && (
                <span className="active-filter-chip">
                  Block: {filters.block}
                  <button
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, block: "all" }))}
                  >
                    ×
                  </button>
                </span>
              )}
              {filters.processingFacility && filters.processingFacility !== "all" && (
                <span className="active-filter-chip">
                  Facility: {filters.processingFacility === "yes" ? "With Processing" : "No Facility"}
                  <button
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, processingFacility: "all" }))}
                  >
                    ×
                  </button>
                </span>
              )}
              {filters.willingContractFarming && filters.willingContractFarming !== "all" && (
                <span className="active-filter-chip">
                  Contract Farming: {filters.willingContractFarming === "yes" ? "Willing" : "Not Willing"}
                  <button
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, willingContractFarming: "all" }))}
                  >
                    ×
                  </button>
                </span>
              )}
              {filters.dataSource && filters.dataSource !== "all" && (
                <span className="active-filter-chip">
                  Source: {filters.dataSource === "official" ? "Official Records" : "Sample Data"}
                  <button
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, dataSource: "all" }))}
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
          )}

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
            allMarkers={activeMarkers}
            selectedId={selectedId}
            partnerId={partnerId}
            showRoute={showRoute}
            highlightDistrict={activeDistrict || (filters.district !== "all" ? filters.district : "")}
            highlightState={filters.state}
            osmScope={osmScope}
            layers={layers}
            onSelect={(id) => {
              if (selectedId && selectedId !== id) {
                const first = activeMarkers.find((m) => m.id === selectedId)
                const second = activeMarkers.find((m) => m.id === id)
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
                setActiveDistrict(null)
                setFilters((f) => ({ ...f, district: "all", division: "all" }))
                return
              }
              const canonical = findCanonicalDistrict(featureName, ALL_DISTRICTS) || featureName
              setActiveDistrict(canonical)
              setSelectedId(null)
              setPartnerId(null)
              setFilters((f) => ({ ...f, district: canonical, division: "all" }))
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
                  <label
                    key={l.name}
                    className={`layer-row ${!l.available ? "layer-row--disabled" : ""}`}
                    style={
                      !l.available
                        ? {
                            opacity: 0.55,
                            cursor: "not-allowed",
                            background: "var(--slate-50, #f8fafc)",
                          }
                        : undefined
                    }
                    title={
                      !l.available
                        ? `${l.name} data is currently not available. It will become selectable once the dataset is connected.`
                        : undefined
                    }
                  >
                    <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                      <span style={{ fontWeight: l.available ? 600 : 500 }}>{l.name}</span>
                      {!l.available && (
                        <span
                          style={{
                            fontSize: "9px",
                            fontWeight: 700,
                            color: "#64748b",
                            background: "#e2e8f0",
                            padding: "1px 6px",
                            borderRadius: "4px",
                            width: "fit-content",
                            letterSpacing: "0.2px",
                          }}
                        >
                          Data Unavailable
                        </span>
                      )}
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(l.active && l.available)}
                      disabled={!l.available}
                      onChange={() => {
                        if (!l.available) return
                        setLayers((prev) =>
                          prev.map((item, idx) =>
                            idx === i ? { ...item, active: !item.active } : item
                          )
                        )
                      }}
                      style={!l.available ? { cursor: "not-allowed" } : undefined}
                    />
                  </label>
                ))}
              </div>
            )}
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
            allMarkers={activeMarkers}
            onClose={() => {
              setSelectedId(null)
              setPartnerId(null)
            }}
            onSelectPartner={(target) => {
              setPartnerId(target.id)
              setShowRoute(true)
            }}
            currentPartnerId={partnerId}
            activeDistrict={activeDistrict}
            onBackToDistrict={() => setSelectedId(null)}
          />
        )}

        {/* District FPOs & APUs List Drawer */}
        {!selected && activeDistrict && (
          <DistrictUnitsDrawer
            districtName={activeDistrict}
            divisionName={districtMarkers[0]?.division}
            markers={districtMarkers}
            onSelectMarker={(id) => {
              setSelectedId(id)
              setPartnerId(null)
            }}
            onClose={() => {
              setActiveDistrict(null)
              setFilters((f) => ({ ...f, district: "all", division: "all" }))
            }}
          />
        )}
      </div>

      {/* ── Modals ─────────────────────────────────────────────────── */}
      {/* 1. Smart Matchmaker Modal */}
      <MatchingModal
        isOpen={matchmakerOpen}
        onClose={() => setMatchmakerOpen(false)}
        allMarkers={activeMarkers}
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

      {/* 4. Admin Login Page */}
      {adminView === "login" && !auth.currentUser && (
        <div className="admin-overlay">
          <AdminLoginPage
            onBackToMap={() => setAdminView("closed")}
            onLoginSuccess={() => setAdminView("dashboard")}
          />
        </div>
      )}

      {/* 5. Admin Dashboard (auth-gated) */}
      {adminView === "dashboard" && auth.currentUser && (
        <AdminDashboard onClose={() => setAdminView("closed")} />
      )}

      {/* 6. Viewer Single-IP Access Limiter Modal (active when second viewer opens from same IP) */}
      {!auth.currentUser && viewerStatus.isBlocked && adminView !== "login" && !isDedicatedTab && (
        <ViewerIPLimitModal
          status={viewerStatus}
          onAdminLoginClick={() => openDashboardInNewTab("login")}
        />
      )}

      {/* ── Mobile Filter Drawer ───────────────────────────────────── */}
      {mobileFilters && (
        <div className="mobile-overlay" onClick={() => setMobileFilters(false)}>
          <div className="mobile-overlay__scrim" />
          <div onClick={(e) => e.stopPropagation()}>
            <FilterSidebar
              filters={filters}
              setFilters={setFilters}
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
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
