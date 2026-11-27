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
import SupplyDemandDashboard from "./components/analytics/SupplyDemandDashboard"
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
import { formatKm } from "./utils/distance"
import { commodityBalances, sharedCrops } from "./utils/matching"
import { normalizeCommodity } from "./utils/commodities"
import { resolveMarkerCoordinates, resolveRoutableCoordinates } from "./utils/geolocation"
import { fetchRoadDistanceTable, fetchRoadRoute } from "./utils/roadRouting"
import { commodityLabel } from "./utils/commodities"
import type { RoadRoute } from "./utils/roadRouting"
import { dashboardPathForRole } from "./utils/appRoutes"
import { pointToLineDistance, polygonToLine } from "@turf/turf"
import { point } from "@turf/helpers"
import { loadAdminBoundaries } from "./data/adminBoundaries"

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
  const [chhattisgarhBorderLine, setChhattisgarhBorderLine] = useState<GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString> | null>(null)

  useEffect(() => {
    let cancelled = false
    void loadAdminBoundaries().then((bundle) => {
      if (cancelled || !bundle.state.features[0]) return
      setChhattisgarhBorderLine(polygonToLine(bundle.state.features[0] as never) as GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString>)
    }).catch((error) => console.warn("Border proximity filter is unavailable:", error))
    return () => { cancelled = true }
  }, [])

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
  const [highlightedCommodity, setHighlightedCommodity] = useState<string | null>(null)
  const [geocodedLocationRevision, setGeocodedLocationRevision] = useState(0)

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

      // Keep records without a health score visible; apply this threshold only
      // when a record has a usable score.
      if (Number.isFinite(m.score) && (m.score as number) < filters.healthMin) return false

      // Keep Chhattisgarh organizations in view and limit neighboring border
      // organizations by their actual distance to the state boundary.
      if (m.border && filters.maxDistance < 200 && chhattisgarhBorderLine) {
        const location = resolveMarkerCoordinates(m)
        if (location.lat !== null && location.lng !== null) {
          const distanceToBorderKm = pointToLineDistance(point([location.lng, location.lat]), chhattisgarhBorderLine as never, { units: "kilometers" })
          if (distanceToBorderKm > filters.maxDistance) return false
        }
      }

      // Search query (name, district, crop, officer, brand, legal form)
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const matchesName = m.name.toLowerCase().includes(q)
        const matchesDistrict = m.district.toLowerCase().includes(q)
        const matchesBlock = m.block ? m.block.toLowerCase().includes(q) : false
        const matchesCrop = m.crops.some((c) => c.toLowerCase().includes(q) || normalizeCommodity(c) === normalizeCommodity(q)) || (m.cropName ? m.cropName.toLowerCase().includes(q) : false)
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
        const hasMatchingCrop = filters.crops.some((c) => m.crops.some((crop) => normalizeCommodity(crop) === normalizeCommodity(c)))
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
  }, [borderMode, searchQuery, filters, activeMarkers, chhattisgarhBorderLine])

  // Filters control map pins. A commodity selected from a profile is a visual
  // highlight, so also include matching organizations without hiding other pins.
  const mapMarkers = useMemo(() => {
    const markers = new Map(visibleMarkers.map((marker) => [marker.id, marker]))
    if (highlightedCommodity) {
      const normalizedCommodity = highlightedCommodity.trim().toLocaleLowerCase()
      for (const marker of activeMarkers) {
        const commodityValues = [
          ...(marker.crops || []),
          ...(marker.commodities || []),
          marker.cropName || "",
          ...(marker.cropDetails || []).map((row) => row.crop || ""),
        ]
        const matchesCommodity = commodityValues.some((value) =>
          value.split(/[;,/|]/).some((item) => normalizeCommodity(item) === normalizeCommodity(normalizedCommodity)),
        )
        if (matchesCommodity) markers.set(marker.id, marker)
      }
    }
    for (const id of [selectedId, partnerId]) {
      if (id === null || markers.has(id)) continue
      const selectedMarker = activeMarkers.find((marker) => marker.id === id)
      if (selectedMarker) markers.set(id, selectedMarker)
    }
    return Array.from(markers.values())
  }, [visibleMarkers, activeMarkers, selectedId, partnerId, highlightedCommodity, geocodedLocationRevision])

  const selected = useMemo(() => activeMarkers.find((m) => m.id === selectedId) || null, [selectedId, activeMarkers])
  const partner = useMemo<MarkerItem | null>(() => activeMarkers.find((m) => m.id === partnerId) || null, [partnerId, activeMarkers])
  const [roadRoute, setRoadRoute] = useState<(RoadRoute & { key: string }) | null>(null)
  const [routeLoading, setRouteLoading] = useState(false)
  const [routeSearchLoading, setRouteSearchLoading] = useState(false)
  const [routeSearchMessage, setRouteSearchMessage] = useState("")
  const [roadDestinationOptions, setRoadDestinationOptions] = useState<Array<{ marker: MarkerItem; distanceKm: number; durationHours: number }>>([])
  const routeKey = selected && partner ? `${selected.id}:${partner.id}` : ""

  useEffect(() => {
    if (!selected || !partner || !routeKey) {
      setRoadRoute(null)
      setRouteLoading(false)
      return
    }

    const controller = new AbortController()
    const calculateRoute = async () => {
      try {
        const [origin, destination] = await Promise.all([
          resolveRoutableCoordinates(selected, { signal: controller.signal }),
          resolveRoutableCoordinates(partner, { signal: controller.signal }),
        ])
        if (controller.signal.aborted) return
        setGeocodedLocationRevision((revision) => revision + 1)
        if (!origin.routeable || origin.lat === null || origin.lng === null || !destination.routeable || destination.lat === null || destination.lng === null) {
          setRouteSearchMessage("Location Could Not Be Resolved - add a village, PIN code, block, tehsil, or district that can be matched to a map location.")
          return
        }
        const route = await fetchRoadRoute(
          { lat: origin.lat, lng: origin.lng },
          { lat: destination.lat, lng: destination.lng },
          controller.signal,
        )
        if (controller.signal.aborted) return
        setRoadRoute({
          ...route,
          key: routeKey,
          estimated: !origin.verified || !destination.verified,
          locationAccuracy: origin.label + " / " + destination.label,
        })
      } catch (error) {
        if (!controller.signal.aborted) {
          console.warn("Unable to calculate road route:", error)
          const detail = error instanceof Error ? error.message : "The routing service returned no drivable route."
          setRouteSearchMessage(error instanceof Error && error.name === "AbortError"
            ? "Location Could Not Be Resolved"
            : "No Road Route Available - " + detail)
        }
      } finally {
        if (!controller.signal.aborted) setRouteLoading(false)
      }
    }
    void calculateRoute()
    return () => controller.abort()

  }, [selected, partner, routeKey])

  // Route calculation between selected and partner
  const routeStats = useMemo(() => {
    if (!selected || !partner) return null
    const road = roadRoute?.key === routeKey ? roadRoute : null
    const common = sharedCrops(selected, partner)
    const fpo = selected.type === "fpo" ? selected : partner
    const apu = selected.type === "apu" ? selected : partner
    const balances = commodityBalances(fpo, apu, common)
    return { dist: road?.distanceKm ?? null, common, balances, hours: road ? road.durationHours.toFixed(1) : null, isRoadRoute: Boolean(road), estimated: road?.estimated ?? false, locationAccuracy: road?.locationAccuracy || "", alternatives: road?.alternatives || [] }
  }, [selected, partner, roadRoute, routeKey])

  // ── OpenStreetMap India Dynamic Camera Target ─────────────────────
  const mapUrl = useMemo(() => {
    if (selected) {
      const location = resolveMarkerCoordinates(selected)
      if (location.lat !== null && location.lng !== null) return `https://www.openstreetmap.in/?geolocate=false#11/${location.lat}/${location.lng}`
    }
    if (filters.district !== "all") {
      const distMarkers = activeMarkers.filter((m) => matchDistrictName(filters.district, m.district) && typeof m.y === "number" && typeof m.x === "number" && Number.isFinite(m.y) && Number.isFinite(m.x))
      if (distMarkers.length > 0) {
        const located = distMarkers.flatMap((marker) => typeof marker.y === "number" && typeof marker.x === "number" ? [{ y: marker.y, x: marker.x }] : [])
        const avgY = (located.reduce((sum, marker) => sum + marker.y, 0) / located.length).toFixed(4)
        const avgX = (located.reduce((sum, marker) => sum + marker.x, 0) / located.length).toFixed(4)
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
    if (source.type === target.type) return
    setSelectedId(target.id)
    setPartnerId(source.id)
    setRoadDestinationOptions([])
    setRouteSearchMessage("")
    setShowRoute(true)
  }

  const handleFindNearestRoadPartner = async () => {
    if (!selected) return
    setRouteSearchLoading(true)
    setRouteSearchMessage("")
    setRoadDestinationOptions([])
    setPartnerId(null)
    setShowRoute(false)
    const controller = new AbortController()
    const origin = await resolveRoutableCoordinates(selected, { signal: controller.signal })
    setGeocodedLocationRevision((revision) => revision + 1)
    if (!origin.routeable || origin.lat === null || origin.lng === null) {
      setRouteSearchLoading(false)
      setRouteSearchMessage("Location Could Not Be Resolved - this organization has no matchable address or coordinates.")
      return
    }
    const routeOrigin = { lat: origin.lat, lng: origin.lng }

    const possible = activeMarkers
      .filter((candidate) => candidate.type !== selected.type && candidate.id !== selected.id)
      .map((marker) => ({ marker, location: resolveMarkerCoordinates(marker), crops: sharedCrops(selected, marker) }))
      .filter((candidate) => candidate.location.source !== "state" && candidate.location.source !== "unavailable" && candidate.location.lat !== null && candidate.location.lng !== null)
      .map((candidate) => ({ ...candidate, location: { lat: candidate.location.lat as number, lng: candidate.location.lng as number } }))
    const cropCompatible = possible.filter((candidate) => candidate.crops.length > 0)
    const hasRelevantQuantity = (candidate: typeof possible[number]) => {
      const fpo = selected.type === "fpo" ? selected : candidate.marker
      const apu = selected.type === "apu" ? selected : candidate.marker
      return commodityBalances(fpo, apu, candidate.crops).some((balance) => (balance.supplyKg ?? 0) > 0 && (balance.demandKg ?? 0) > 0)
    }
    const cropAndQuantity = cropCompatible.filter(hasRelevantQuantity)
    const groups = [
      cropAndQuantity,
      cropCompatible.filter((candidate) => !hasRelevantQuantity(candidate)),
      possible.filter((candidate) => candidate.crops.length === 0),
    ].filter((group) => group.length > 0)
    try {
      let reachable: Array<{ marker: MarkerItem; distanceKm: number; durationHours: number }> = []
      for (const group of groups) {
        for (let offset = 0; offset < group.length; offset += 50) {
          const batch = group.slice(offset, offset + 50)
          const results = await fetchRoadDistanceTable(routeOrigin, batch.map((candidate) => candidate.location), controller.signal)
          reachable.push(...batch.flatMap((candidate, index) => {
            const result = results[index]
            return result ? [{ marker: candidate.marker, ...result }] : []
          }))
        }
        if (reachable.length) break
      }
      reachable.sort((first, second) => first.distanceKm - second.distanceKm)
      const shortlist = reachable.slice(0, 8)
      let unresolvedCandidateLocations = 0
      const roadRanked = (await Promise.all(shortlist.map(async (candidate) => {
        try {
          const destination = await resolveRoutableCoordinates(candidate.marker, { signal: controller.signal })
          if (!destination.routeable || destination.lat === null || destination.lng === null) {
            unresolvedCandidateLocations += 1
            return null
          }
          const route = await fetchRoadRoute(routeOrigin, { lat: destination.lat, lng: destination.lng }, controller.signal)
          return { marker: candidate.marker, distanceKm: route.distanceKm, durationHours: route.durationHours }
        } catch {
          return null
        }
      }))).filter((candidate): candidate is { marker: MarkerItem; distanceKm: number; durationHours: number } => candidate !== null)
      setGeocodedLocationRevision((revision) => revision + 1)
      roadRanked.sort((first, second) => first.distanceKm - second.distanceKm)
      setRoadDestinationOptions(roadRanked)
      if (!roadRanked.length) {
        setRouteSearchMessage(unresolvedCandidateLocations > 0 && unresolvedCandidateLocations === shortlist.length
          ? "Location Could Not Be Resolved - partner locations could not be matched to map points."
          : "No Road Route Available - no reachable FPO/APU destination was found.")
      } else {
        setPartnerId(roadRanked[0].marker.id)
        setShowRoute(true)
      }
    } catch (error) {
      console.warn("Unable to search road-reachable partners:", error)
      setRouteSearchMessage("No Road Route Available — the road routing service could not find a reachable destination.")
    } finally {
      setRouteSearchLoading(false)
    }
  }

  // ── Swap route directions ─────────────────────────────────────────
  const handleSwapRoute = () => {
    if (selectedId && partnerId) {
      const prevSource = selectedId
      setSelectedId(partnerId)
      setPartnerId(prevSource)
      setRoadDestinationOptions([])
      setRouteSearchMessage("")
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

  if (routePath === "/supply-matching") return <SupplyDemandDashboard />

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

          <button type="button" className="nav-btn nav-btn--dashboard" onClick={() => navigate("/supply-matching")} title="Open crop supply matching">
            <span>Supply matching</span>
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
          highlightedCommodity={highlightedCommodity}
          onHighlightCommodity={setHighlightedCommodity}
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
            highlightCommodity={highlightedCommodity}
            osmScope={osmScope}
            layers={layers}
            onSelect={(id) => {
              const clicked = activeMarkers.find((marker) => marker.id === id)
              if (!clicked) return
              if (selectedId === id) return
              const origin = activeMarkers.find((marker) => marker.id === selectedId)
              if (origin && origin.id !== id && origin.type !== clicked.type) {
                setPartnerId(id)
                setRouteSearchMessage("")
                setShowRoute(true)
                return
              }
              setSelectedId(id)
              setPartnerId(null)
              setShowRoute(false)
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
            onFindNearestRoadPartner={() => void handleFindNearestRoadPartner()}
            routeSearchLoading={routeSearchLoading}
            routeSearchMessage={routeSearchMessage}
            onClose={() => {
              setSelectedId(null)
              setPartnerId(null)
            }}
            onSelectPartner={(target) => {
              if (target.type === selected.type) return
              setPartnerId(target.id)
              setRouteSearchMessage("")
              setShowRoute(true)
            }}
            currentPartnerId={partnerId}
            activeDistrict={activeDistrict}
            highlightedCommodity={highlightedCommodity}
            onHighlightCommodity={(commodity) => setHighlightedCommodity((current) => current?.toLocaleLowerCase() === commodity.toLocaleLowerCase() ? null : commodity)}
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
                <div className="route-corridor-panel__nodes">
                  <div className={`node-badge node-badge--${selected.type}`}>
                    <span>{selected.type.toUpperCase()}</span><strong>{selected.name}</strong><small>📍 {selected.district}</small>
                  </div>
                  <div className="route-corridor-panel__connector">
                    <span className="corridor-dist"><Icon name="ruler" size={12} /> {routeLoading ? "Resolving locations and calculating…" : routeStats.isRoadRoute ? `${routeStats.estimated ? "Estimated Route · " : "Verified Route · "}${formatKm(routeStats.dist!)} road` : routeSearchMessage || "No Road Route Available"}</span>
                  <span className="corridor-time">
                      {routeLoading
                        ? "Resolving locations and calculating road route..."
                        : routeStats.isRoadRoute
                          ? `~${routeStats.hours} hrs by road`
                          : routeSearchMessage || "Location Could Not Be Resolved"}
                    </span>
                    {routeStats.isRoadRoute && routeStats.locationAccuracy && <small className="route-location-accuracy">{routeStats.locationAccuracy}</small>}
                  </div>
                  <div className={`node-badge node-badge--${partner.type}`}>
                    <span>{partner.type.toUpperCase()}</span><strong>{partner.name}</strong><small>📍 {partner.district}</small>
                  </div>
                </div>
                <div className="route-corridor-panel__nodes">
                  <div className="route-commodity-heading"><span>Matched commodities</span><div>{routeStats.common.length ? routeStats.common.map((commodity) => <span className="route-commodity-chip" key={commodity}>{commodityLabel(commodity)}</span>) : <em>No shared commodity recorded</em>}</div></div>
                  {routeStats.balances.map((balance) => <article className="route-balance-card" key={balance.commodity}>
                    <h3>{commodityLabel(balance.commodity)}</h3>
                    <div className="route-balance-metrics">
                      <div className="route-balance-metric route-balance-metric--supply"><span>FPO Supply</span><strong>{balance.supplyKg === null ? "Missing" : `${balance.supplyKg.toLocaleString("en-IN")} KG`}</strong>{balance.supplyStatus === "estimated" && <small>Estimated</small>}</div>
                      <div className="route-balance-metric route-balance-metric--demand"><span>APU Demand</span><strong>{balance.demandKg === null ? "Missing" : `${balance.demandKg.toLocaleString("en-IN")} KG`}</strong>{balance.demandStatus === "estimated" && <small>Estimated</small>}</div>
                      <div className={`route-balance-metric route-balance-metric--gap ${balance.gapKg === null ? "is-missing" : balance.gapKg > 0 ? "is-shortage" : "is-covered"}`}><span>{balance.gapKg === null ? "Gap" : balance.gapKg > 0 ? "Shortage" : balance.gapKg < 0 ? "Surplus" : "Gap"}</span><strong>{balance.gapKg === null ? "Unavailable" : `${Math.abs(balance.gapKg).toLocaleString("en-IN")} KG`}</strong>{balance.gapKg === 0 && <small>Balanced</small>}</div>
                    </div>
                  </article>)}
                  {routeStats.alternatives.length > 0 && <div className="capacity-summary-row"><span>Other road alternatives</span><strong>{routeStats.alternatives.map((alternative) => `${formatKm(alternative.distanceKm)} · ${alternative.durationHours.toFixed(1)} hrs`).join("; ")}</strong></div>}
                </div>
                {roadDestinationOptions.length > 1 && <div className="road-destination-alternatives" aria-label="Reachable destination alternatives">
                  <strong>Reachable {selected.type === "fpo" ? "APUs" : "FPOs"} by road</strong>
                  {roadDestinationOptions.map((option, index) => <button type="button" key={option.marker.id} className={option.marker.id === partner.id ? "is-active" : ""} onClick={() => { setPartnerId(option.marker.id); setShowRoute(true) }}>
                    <span>{index + 1}. {option.marker.name}</span><small>{formatKm(option.distanceKm)} · {option.durationHours.toFixed(1)} hrs</small>
                  </button>)}
                </div>}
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
            entityType={filters.type}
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
