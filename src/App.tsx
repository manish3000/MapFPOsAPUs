import { useMemo, useState, useEffect } from "react"
import { Navigate, useLocation, useNavigate } from "react-router-dom"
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
import OrganizationDashboard from "./admin/OrganizationDashboard"
import AnalyticsDashboard from "./components/analytics/AnalyticsDashboard"
import ViewerIPLimitModal from "./admin/ViewerIPLimitModal"
import {
  subscribeViewerIP,
  getViewerIPSnapshot,
  evaluateViewerAccess,
  releaseViewerSession,
} from "./admin/viewerIpGuard"
import type { ViewerIPStatus } from "./admin/viewerIpGuard"
import { useAuthStore, getAuthState, initAuth, logout } from "./admin/authStore"
import { useAdminStore, getIntegratedMarkers, refreshAdminRecords, refreshDashboardSettings, refreshAuditLogs, refreshAdminUsers, seedServerRegistryIfEmpty } from "./admin/adminStore"
import { ROLE_LABELS } from "./admin/authTypes"
import "./admin/admin.css"
import { ALL_DISTRICTS } from "./data/markers"
import { findCanonicalDistrict, matchDistrictName } from "./data/districtNames"
import type { AppFilters, MarkerItem } from "./types"
import { formatKm, haversineKm } from "./utils/distance"
import { sharedCrops } from "./utils/matching"
import { resolveMarkerCoordinates } from "./utils/geolocation"
import { fetchRoadRoute } from "./utils/roadRouting"
import type { RoadRoute } from "./utils/roadRouting"
import { dashboardPathForRole } from "./utils/appRoutes"

const MAP_PREFERENCES_KEY = "cg-fpo-apu-map-preferences-v1"

const defaultFilters: AppFilters = {
  type: "all",
  state: "all",
  division: "all",
  district: "all",
  block: "all",
  tehsil: "all",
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
}

function loadMapPreferences(): Record<string, unknown> {
  try {
    const saved = localStorage.getItem(MAP_PREFERENCES_KEY)
    return saved ? JSON.parse(saved) as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

const savedMapPreferences = loadMapPreferences()

function persistedValue<T>(key: string, fallback: T): T {
  return (savedMapPreferences[key] as T | undefined) ?? fallback
}

export default function App() {
  // ── States ────────────────────────────────────────────────────────
  const [selectedId, setSelectedId] = useState<number | null>(() => persistedValue("selectedId", null))
  const [activeDistrict, setActiveDistrict] = useState<string | null>(() => persistedValue("activeDistrict", null))
  const [districtClickStage, setDistrictClickStage] = useState<0 | 1>(() =>
    persistedValue<0 | 1 | 2>("districtClickStage", 0) > 0 ? 1 : 0,
  )
  const [partnerId, setPartnerId] = useState<number | null>(() => persistedValue("partnerId", null))
  const [routeOriginSearch, setRouteOriginSearch] = useState("")
  const [routeDestinationSearch, setRouteDestinationSearch] = useState("")
  const [showRoute, setShowRoute] = useState<boolean>(() => persistedValue("showRoute", true))
  const [borderMode] = useState<boolean>(true)
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => persistedValue("sidebarCollapsed", false))
  const [mobileFilters, setMobileFilters] = useState<boolean>(false)
  const filtersCollapsed = sidebarCollapsed || selectedId !== null

  useEffect(() => {
    if (selectedId !== null) setMobileFilters(false)
  }, [selectedId])
  const [searchQuery, setSearchQuery] = useState<string>(() => persistedValue("searchQuery", ""))
  const [matchmakerOpen, setMatchmakerOpen] = useState<boolean>(false)
  const [insightsOpen, setInsightsOpen] = useState<boolean>(false)
  const [helpOpen, setHelpOpen] = useState<boolean>(false)
  const location = useLocation()
  const navigate = useNavigate()
  const auth = useAuthStore()
  const { fpos, apus } = useAdminStore()
  useEffect(() => { void refreshAdminRecords() }, [])
  useEffect(() => {
    if (auth.currentUser?.role === "admin") {
      void seedServerRegistryIfEmpty()
      void refreshDashboardSettings()
      void refreshAuditLogs()
      void refreshAdminUsers()
    }
  }, [auth.currentUser])

  // Invalidate map size when sidebar collapses or expands
  useEffect(() => {
    const timer = setTimeout(() => {
      window.dispatchEvent(new Event("resize"))
    }, 260)
    return () => clearTimeout(timer)
  }, [filtersCollapsed])
  const routePath = location.pathname.replace(/\/$/, "") || "/"
  const isDedicatedTab = routePath !== "/"


  // Live integrated markers synced from admin database
  const activeMarkers = useMemo(() => {
    return getIntegratedMarkers()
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
  const [lang, setLang] = useState<"en" | "hi">(() => persistedValue("lang", "en"))
  const [layersOpen, setLayersOpen] = useState<boolean>(false)
  const [osmScope] = useState<"cg" | "india">("cg")

  // Merge defaults into stored preferences so newly added boundary layers
  // appear for users who already have an older saved layer list.
  const [layers, setLayers] = useState(() => {
    const defaults = [
    { name: "OpenStreetMap (India Sovereign Focus)", active: true, available: true },
    { name: "CG District Boundary", active: true, available: true },
    { name: "CG Block Boundary", active: false, available: true },
    { name: "CG Tehsil Boundary", active: false, available: true },
    { name: "e-NAM Mandis & APMCs", active: false, available: false },
    { name: "Agri Warehouses & Cold Storages", active: false, available: false },
    { name: "Connecting Road Freight Corridors", active: false, available: false },
    ]
    const saved = persistedValue("layers", defaults)
    return defaults.map((layer) => {
      const stored = saved.find((item) => item.name === layer.name)
      return layer.name === "CG District Boundary"
        ? { ...layer, active: true }
        : stored || layer
    })
  })

  // Filters state
  const [filters, setFilters] = useState<AppFilters>(() => ({ ...defaultFilters, ...(persistedValue<Partial<AppFilters> | null>("filters", null) ?? {}) }))

  useEffect(() => {
    try {
      localStorage.setItem(MAP_PREFERENCES_KEY, JSON.stringify({
        selectedId, activeDistrict, districtClickStage, partnerId, showRoute,
        sidebarCollapsed, searchQuery, lang, layers, filters,
      }))
    } catch {
      // Keep the map usable when browser storage is unavailable or full.
    }
  }, [selectedId, activeDistrict, districtClickStage, partnerId, showRoute, sidebarCollapsed, searchQuery, lang, layers, filters])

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
      setDistrictClickStage(1)
    } else if (filters.district === "all" && activeDistrict) {
      setActiveDistrict(null)
      setDistrictClickStage(0)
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
      tehsil: "all",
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
    setDistrictClickStage(0)
  }

  // ── Filter markers ────────────────────────────────────────────────
  const visibleMarkers = useMemo(() => {
    return activeMarkers.filter((m) => {
      // Border mode filter
      if (!borderMode && m.border) return false

      // Entity type filter
      if (filters.type !== "all" && m.type !== filters.type) return false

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
        const matchesIdentity = [m.registrationNumber, m.externalFpoId, ...(m.mergedFpoIds || [])].some(value => value?.toLowerCase().includes(q))
        if (!matchesName && !matchesDistrict && !matchesBlock && !matchesCrop && !matchesOfficer && !matchesPincode && !matchesAddress && !matchesBrand && !matchesIdentity) {
          return false
        }
      }

      // State filter
      if (filters.state && filters.state !== "all" && m.state.toLowerCase() !== filters.state.toLowerCase()) {
        return false
      }

      // Division filter
      if (filters.division && filters.division !== "all" && m.division !== filters.division) {
        return false
      }

      // District filter
      if (filters.district !== "all" && !matchDistrictName(filters.district, m.district)) return false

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
        if (filters.dataSource === "master" && m.type === "fpo" && !m.externalFpoId) return false
        if (filters.dataSource === "official" && m.isSample) return false
        if (filters.dataSource === "sample" && !m.isSample) return false
      }

      // Lifecycle
      if (filters.lifecycle !== "all" && m.lifecycle !== filters.lifecycle) return false

      // Availability
      if (filters.availability !== "all" && m.availability !== filters.availability) return false

      // Verified Only
      if (filters.verifiedOnly && !m.verified) return false

      return true
    })
  }, [borderMode, searchQuery, filters, activeMarkers])

  // Keep an explicitly selected entity on the map even if another filter changes
  // while its detail panel is open.
  const mapMarkers = useMemo(() => {
    const markers = new Map(visibleMarkers.map((marker) => [marker.id, marker]))
    for (const id of [selectedId, partnerId]) {
      if (id === null || markers.has(id)) continue
      const marker = activeMarkers.find((item) => item.id === id)
      if (marker) markers.set(id, marker)
    }
    return [...markers.values()]
  }, [visibleMarkers, selectedId, partnerId, activeMarkers])

  const selected = useMemo(() => activeMarkers.find((m) => m.id === selectedId) || null, [selectedId, activeMarkers])
  const partner = useMemo<MarkerItem | null>(() => activeMarkers.find((m) => m.id === partnerId) || null, [partnerId, activeMarkers])
  const [roadRoute, setRoadRoute] = useState<(RoadRoute & { key: string }) | null>(null)
  const [routeLoading, setRouteLoading] = useState(false)
  const [routeFailed, setRouteFailed] = useState(false)
  const routeKey = selected && partner ? `${selected.id}:${partner.id}` : ""

  useEffect(() => {
    if (!selected || !partner || !routeKey) {
      setRoadRoute(null)
      setRouteLoading(false)
      setRouteFailed(false)
      return
    }

    const controller = new AbortController()
    const origin = resolveMarkerCoordinates(selected)
    const destination = resolveMarkerCoordinates(partner)
    setRoadRoute(null)
    setRouteLoading(true)
    setRouteFailed(false)

    fetchRoadRoute(origin, destination, controller.signal)
      .then((route) => setRoadRoute({ ...route, key: routeKey }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.warn("Unable to calculate road route:", error)
          setRouteFailed(true)
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setRouteLoading(false)
      })

    return () => controller.abort()
  }, [selected, partner, routeKey])

  // Route calculation between selected and partner
  const routeStats = useMemo(() => {
    if (!selected || !partner) return null
    const directDist = haversineKm(selected.y, selected.x, partner.y, partner.x)
    const road = roadRoute?.key === routeKey ? roadRoute : null
    const common = sharedCrops(selected, partner)
    const hours = road ? road.durationHours.toFixed(1) : (directDist / 42).toFixed(1)
    return { dist: road?.distanceKm ?? directDist, common, hours, isRoadRoute: Boolean(road) }
  }, [selected, partner, roadRoute, routeKey])

  // ── OpenStreetMap India Dynamic Camera Target ─────────────────────
  const mapUrl = useMemo(() => {
    if (selected) {
      return `https://www.openstreetmap.in/?geolocate=false#11/${selected.y}/${selected.x}`
    }
    if (filters.district !== "all") {
      const distMarkers = activeMarkers.filter(
        (m) => matchDistrictName(filters.district, m.district)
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
    setSelectedId(target.id)
    setPartnerId(source.id)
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

  const routeMarkerLabel = (marker: MarkerItem) => `${marker.type.toUpperCase()} · ${marker.name} — ${marker.district}`
  const handleRouteEndpointSearch = (value: string, endpoint: "origin" | "destination") => {
    if (endpoint === "origin") setRouteOriginSearch(value)
    else setRouteDestinationSearch(value)

    const match = activeMarkers.find((marker) => routeMarkerLabel(marker) === value)
    if (!match) return

    if (endpoint === "origin") {
      if (match.id === partnerId && selectedId !== null) setPartnerId(selectedId)
      setSelectedId(match.id)
      setRouteOriginSearch("")
    } else {
      if (match.id === selectedId && partnerId !== null) setSelectedId(partnerId)
      setPartnerId(match.id)
      setRouteDestinationSearch("")
    }
    setShowRoute(true)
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

  // Count registry records directly so the KPI never falls back to map/demo markers.
  const isChhattisgarh = (state: string | undefined) =>
    state?.trim().toLowerCase() === "chhattisgarh"
  const cgFposCount = fpos.filter((fpo) => isChhattisgarh(fpo.stateName)).length
  const cgApusCount = apus.filter((apu) => isChhattisgarh(apu.state)).length
  const borderFposCount = fpos.length - cgFposCount
  const borderApusCount = apus.length - cgApusCount

  // ── Dedicated Dashboard / Login Route (New Tab / Window) ───────────

  const adminPaths = new Set(["/admin/dashboard", "/admin/fpos", "/admin/apus", "/admin/users", "/admin/approvals", "/admin/alerts", "/admin/bulk-upload", "/admin/settings", "/admin/audit-logs", "/settings", "/reports"])
  const fpoPaths = new Set(["/fpo/dashboard", "/fpo/entries", "/fpo/analytics", "/fpo/bulk-upload"])
  const apuPaths = new Set(["/apu/dashboard", "/apu/entries", "/apu/analytics", "/apu/bulk-upload"])
  const requestedPath = (location.state as { from?: string } | null)?.from
  const signedInPath = () => {
    const role = getAuthState().currentUser?.role
    if (role === "admin" && requestedPath && (requestedPath.startsWith("/admin/") || requestedPath === "/settings" || requestedPath === "/reports")) return requestedPath
    if (role === "fpo_user" && requestedPath?.startsWith("/fpo/")) return requestedPath
    if (role === "apu_user" && requestedPath?.startsWith("/apu/")) return requestedPath
    return dashboardPathForRole(role)
  }

  if (location.pathname !== routePath) return <Navigate to={{ pathname: routePath, search: location.search, hash: location.hash }} replace />

  if (routePath === "/login") {
    if (!auth.initialized) return <RouteLoading />
    if (auth.currentUser) return <Navigate to={dashboardPathForRole(auth.currentUser.role)} replace />
    return <div className="admin-overlay"><AdminLoginPage onBackToMap={() => navigate("/")} onLoginSuccess={() => navigate(signedInPath(), { replace: true })} /></div>
  }

  if (adminPaths.has(routePath)) {
    if (!auth.initialized) return <RouteLoading />
    if (!auth.currentUser) return <Navigate to="/login" replace state={{ from: routePath }} />
    if (auth.currentUser.role !== "admin") return <RouteAccessDenied message="This page is for Admin accounts." homePath={dashboardPathForRole(auth.currentUser.role)} />
    return <AdminDashboard onClose={() => navigate("/")} />
  }

  if (routePath === "/analytics") {
    if (auth.currentUser && auth.currentUser.role !== "admin") return <Navigate to={dashboardPathForRole(auth.currentUser.role)} replace />
    return <AnalyticsDashboard onClose={() => navigate("/")} />
  }

  if (fpoPaths.has(routePath) || apuPaths.has(routePath)) {
    if (!auth.initialized) return <RouteLoading />
    if (!auth.currentUser) return <Navigate to="/login" replace state={{ from: routePath }} />
    const requiredRole = fpoPaths.has(routePath) ? "fpo_user" : "apu_user"
    if (auth.currentUser.role !== requiredRole) return <RouteAccessDenied message={`This page is for ${requiredRole === "fpo_user" ? "FPO" : "APU"} accounts.`} homePath={dashboardPathForRole(auth.currentUser.role)} />
    return <OrganizationDashboard onLogout={() => navigate("/login", { replace: true })} />
  }

  if (routePath !== "/") return <RouteNotFound onHome={() => navigate("/")} />
  if (auth.currentUser && auth.currentUser.role !== "admin") return <Navigate to={dashboardPathForRole(auth.currentUser.role)} replace />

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

          <button type="button" className="nav-btn nav-btn--dashboard" onClick={() => navigate("/analytics")} title="Open FPO & APU analytics">
            <span>Analytics</span>
          </button>

          {auth.currentUser ? (
            <>
              <button
                type="button"
                className="nav-btn nav-btn--dashboard"
                onClick={() => navigate(dashboardPathForRole(auth.currentUser?.role))}
                title="Open your dashboard"
              >
                <Icon name="lock" size={12} />
                <span className="full-text">Open Dashboard</span>
                <span className="short-text">Dashboard</span>
                <Icon name="external" size={11} className="ext-icon" />
              </button>
              <div
                className="nav-btn nav-btn--user"
                title={`Logged in as ${auth.currentUser.fullName} (${ROLE_LABELS[auth.currentUser.role]}) · Open dashboard`}
                onClick={() => navigate(dashboardPathForRole(auth.currentUser?.role))}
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
                onClick={() => { logout(); navigate("/") }}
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
              onClick={() => navigate("/login")}
              title="Sign in"
            >
              <Icon name="lock" size={12} />
              <span className="full-text">Login</span>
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

      <>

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

        <div className="kpi-showing">
          <span className="pulse-dot" />
          Showing <strong>{visibleMarkers.length}</strong> of {activeMarkers.length} Entities
        </div>
      </div>

      {/* ── Main Workspace: Sidebar + Map + Drawer ─────────────────── */}
      <div className={`workspace ${filtersCollapsed ? "workspace--sidebar-collapsed" : ""}`}>
        {/* Desktop Filter Sidebar */}
        <FilterSidebar
          className={filtersCollapsed ? "filter-sidebar--collapsed" : ""}
          filters={filters}
          setFilters={setFilters}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          onReset={handleResetFilters}
          onOpenMatchmaker={() => setMatchmakerOpen(true)}
          visibleMarkers={visibleMarkers}
          allMarkers={activeMarkers}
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
            className={`sidebar-edge-tab ${filtersCollapsed ? "sidebar-edge-tab--collapsed" : ""}`}
            onClick={() => {
              if (selectedId !== null) {
                setSelectedId(null)
                setPartnerId(null)
                setSidebarCollapsed(false)
              } else setSidebarCollapsed((v) => !v)
            }}
            title={filtersCollapsed ? "Back to filters" : "Collapse filters"}
            aria-label={filtersCollapsed ? "Back to filters" : "Collapse filters"}
            aria-expanded={!filtersCollapsed}
          >
            <Icon name={filtersCollapsed ? "chevronRight" : "chevronLeft"} size={13} />
          </button>

          {/* Interactive OpenStreetMap Leaflet Canvas */}
          <LeafletMap
            allMarkers={mapMarkers}
            selectedId={selectedId}
            partnerId={partnerId}
            showRoute={showRoute}
            districtClicksDisabled={partnerId !== null && showRoute}
            roadRoute={roadRoute?.key === routeKey ? roadRoute : null}
            highlightDistrict={activeDistrict || (filters.district !== "all" ? filters.district : "")}
            highlightState={filters.state}
            osmScope={osmScope}
            layers={layers}
            onSelect={(id) => {
              setSelectedId(id)
              setPartnerId(null)
            }}
            onSelectDistrict={(featureName) => {
              if (featureName === "all") {
                setActiveDistrict(null)
                setDistrictClickStage(0)
                setFilters((f) => ({ ...f, district: "all", block: "all", tehsil: "all", division: "all" }))
                return
              }
              const canonical = findCanonicalDistrict(featureName, ALL_DISTRICTS) || featureName
              setDistrictClickStage(1)
              setActiveDistrict(canonical)
              setSelectedId(null)
              setPartnerId(null)
              setFilters((f) => ({ ...f, district: canonical, block: "all", tehsil: "all", division: "all" }))
            }}
            onBoundaryLevelChange={(level) => {
              const layerName = level === "state"
                ? "CG District Boundary"
                : level === "blocks"
                  ? "CG Block Boundary"
                  : "CG Tehsil Boundary"
              setLayers((previous) => previous.map((layer) =>
                layer.name === layerName
                  || (level === "blocks" && layer.name === "CG Tehsil Boundary")
                  ? { ...layer, active: true }
                  : layer,
              ))
              if (level === "state") {
                setActiveDistrict(null)
                setDistrictClickStage(0)
                setSelectedId(null)
                setPartnerId(null)
                setFilters((filters) => ({ ...filters, district: "all", block: "all", tehsil: "all" }))
              } else if (level === "blocks") {
                setFilters((filters) => ({ ...filters, block: "all" }))
              }
            }}
            onSelectBlock={(blockName, districtName) => {
              const canonicalDistrict = findCanonicalDistrict(districtName, ALL_DISTRICTS)
              setActiveDistrict(canonicalDistrict)
              setDistrictClickStage(1)
              setSelectedId(null)
              setPartnerId(null)
              setFilters((filters) => ({ ...filters, district: canonicalDistrict, block: blockName }))
            }}
            onSelectTehsil={(tehsilName) => setFilters((filters) => ({ ...filters, tehsil: tehsilName }))}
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
                        if (["CG District Boundary", "CG Block Boundary", "CG Tehsil Boundary"].includes(l.name)) {
                          setLayers((previous) => previous.map((item) =>
                            item.name === l.name ? { ...item, active: !item.active } : item,
                          ))
                          return
                        }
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
            routeSummary={selected && partner && routeStats ? (
              <section className="route-corridor-panel" aria-live="polite">
                <div className="route-corridor-panel__heading">
                  <span><Icon name="route" size={15} /> Matched road route</span>
                  <button
                    type="button"
                    className="route-corridor-panel__close"
                    onClick={() => { setPartnerId(null); setShowRoute(false) }}
                    aria-label="Close matched road route"
                    title="Close matched road route"
                  >
                    <Icon name="x" size={13} />
                  </button>
                </div>
                <div className="route-corridor-panel__searches">
                  <label>
                    <span>Change start</span>
                    <input
                      type="search"
                      list="route-origin-options"
                      value={routeOriginSearch}
                      onChange={(event) => handleRouteEndpointSearch(event.target.value, "origin")}
                      placeholder="Search FPO or APU…"
                      aria-label="Search for a route starting FPO or APU"
                    />
                    <datalist id="route-origin-options">
                      {activeMarkers.filter((marker) => marker.id !== partnerId).map((marker) => (
                        <option key={marker.id} value={routeMarkerLabel(marker)} />
                      ))}
                    </datalist>
                  </label>
                  <label>
                    <span>Change destination</span>
                    <input
                      type="search"
                      list="route-destination-options"
                      value={routeDestinationSearch}
                      onChange={(event) => handleRouteEndpointSearch(event.target.value, "destination")}
                      placeholder="Search FPO or APU…"
                      aria-label="Search for a route destination FPO or APU"
                    />
                    <datalist id="route-destination-options">
                      {activeMarkers.filter((marker) => marker.id !== selectedId).map((marker) => (
                        <option key={marker.id} value={routeMarkerLabel(marker)} />
                      ))}
                    </datalist>
                  </label>
                </div>
                <div className="route-corridor-panel__nodes">
                  <div className={`node-badge node-badge--${selected.type}`}>
                    <span>{selected.type.toUpperCase()}</span><strong>{selected.name}</strong><small>📍 {selected.district}</small>
                  </div>
                  <div className="route-corridor-panel__connector">
                    <span className="corridor-dist"><Icon name="ruler" size={12} /> {formatKm(routeStats.dist)} <small>{routeStats.isRoadRoute ? "road" : "direct"}</small></span>
                    <span className="corridor-time">
                      {routeLoading
                        ? "Calculating road route..."
                        : routeStats.isRoadRoute
                          ? `~${routeStats.hours} hrs by road | ${routeStats.common.join(", ") || "General Freight"}`
                          : routeFailed
                            ? `~${routeStats.hours} hrs direct estimate | road route unavailable`
                            : `~${routeStats.hours} hrs direct estimate | ${routeStats.common.join(", ") || "General Freight"}`}
                    </span>
                  </div>
                  <div className={`node-badge node-badge--${partner.type}`}>
                    <span>{partner.type.toUpperCase()}</span><strong>{partner.name}</strong><small>📍 {partner.district}</small>
                  </div>
                </div>
                <div className="route-corridor-panel__actions">
                  <button type="button" className="corridor-btn" onClick={handleSwapRoute} title="Reverse direction"><Icon name="compare" size={13} /> Swap</button>
                  <button type="button" className={`corridor-btn ${showRoute ? "corridor-btn--active" : ""}`} onClick={() => setShowRoute((v) => !v)} title="Toggle road route on map"><Icon name="route" size={13} /> {showRoute ? "Hide Line" : "Show Line"}</button>
                </div>
              </section>
            ) : undefined}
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
      </>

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
        fpos={fpos}
        apus={apus}
      />

      {/* 3. User Guide & Help Modal */}
      <HelpModal isOpen={helpOpen} onClose={() => setHelpOpen(false)} />


      {/* Viewer Single-IP Access Limiter Modal (active on the public map route) */}
      {!auth.currentUser && viewerStatus.isBlocked && !isDedicatedTab && (
        <ViewerIPLimitModal
          status={viewerStatus}
          onAdminLoginClick={() => navigate("/login")}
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
              onReset={handleResetFilters}
              onOpenMatchmaker={() => {
                setMobileFilters(false)
                setMatchmakerOpen(true)
              }}
              onClose={() => setMobileFilters(false)}
              visibleMarkers={visibleMarkers}
              allMarkers={activeMarkers}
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

function RouteLoading() {
  return <main className="route-status"><span className="route-spinner" /><p>Loading your secure workspace…</p></main>
}

function RouteAccessDenied({ message, homePath }: { message: string; homePath: string }) {
  const navigate = useNavigate()
  return <main className="route-status"><div className="route-status-card"><span className="route-status-icon">🔒</span><h1>Access denied</h1><p>{message}</p><button type="button" onClick={() => navigate(homePath, { replace: true })}>Go to your dashboard</button><button type="button" className="route-secondary" onClick={() => { logout(); navigate("/login", { replace: true }) }}>Sign in with another account</button></div></main>
}

function RouteNotFound({ onHome }: { onHome: () => void }) {
  return <main className="route-status"><div className="route-status-card"><span className="route-status-code">404</span><h1>Page not found</h1><p>That section does not exist or may have moved.</p><button type="button" onClick={onHome}>Return to the map</button></div></main>
}
