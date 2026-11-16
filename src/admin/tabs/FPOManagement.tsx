// ── FPO Management Tab ──────────────────────────────────────────────
// Authoritative 38-field FPO administration with cascading district/block dropdowns,
// bilingual schema, 9-section Add/Edit modal (A-I), Official vs Sample segregation,
// dynamic KPIs, and 38-column bilingual CSV export.

import { useState, useMemo } from "react"
import {
  useAdminStore,
  createFPO,
  updateFPO,
  deleteFPO,
  verifyFPO,
  exportFPOsCSV,
  resetSampleData,
  clearSampleData,
} from "../adminStore"
import { useAuthStore, hasPermission } from "../authStore"
import { downloadCSV } from "../csvParser"
import CropIcon from "../../components/common/CropIcon"
import { resolveMarkerCoordinates, extractPincode } from "../../utils/geolocation"
import type { FPORecord, TableSort } from "../adminTypes"
import SearchableSelect from "../components/SearchableSelect"
import MultiSelectWithAdd from "../components/MultiSelectWithAdd"
import AutocompleteInput from "../components/AutocompleteInput"
import DeleteConfirmModal from "../components/DeleteConfirmModal"
import RecordDetailsModal from "../components/RecordDetailsModal"
import {
  INDIAN_STATES,
  getDistrictsForState,
  getBlocksForDistrict,
  COMMON_CROPS,
  FPO_LEGAL_FORMS,
  PROMOTING_AGENCIES,
  NAME_OF_FUNDS,
  RESOURCE_INSTITUTIONS,
  COMMON_LICENSES,
  lookupPincodeAsync,
} from "../components/geoData"

const FPO_FORM_SECTIONS = [
  { id: "A", label: "Basics", title: "Basic identification", description: "Name, legal form, and where the FPO is registered." },
  { id: "B", label: "Support", title: "Agency and scheme", description: "Promoting agency, funding scheme, and institutional support." },
  { id: "C", label: "Contacts", title: "Contacts and leadership", description: "A reliable way to reach the FPO and its leadership." },
  { id: "D", label: "Members", title: "Membership", description: "Membership totals and women’s participation." },
  { id: "E", label: "Crops", title: "Crops and products", description: "Crops, products, and available produce quantities." },
  { id: "F", label: "Map pin", title: "Location and map pin", description: "Confirm the map point. A PIN code can look up coordinates." },
  { id: "G", label: "Operations", title: "Facilities and partnerships", description: "Processing capacity, contract farming, and markets." },
  { id: "I", label: "Review", title: "Notes and record status", description: "Add remarks and confirm whether this is sample or official data." },
] as const

const FORM_ERROR_SECTION: Record<string, string> = {
  fpoName: "A", district: "A", emailId: "C", womenMembers: "D", latitude: "F", longitude: "F",
}

export default function FPOManagement() {
  const { fpos } = useAdminStore()
  const auth = useAuthStore()

  // Role permissions
  const canEdit = hasPermission("canEditFPOs")
  const canDelete = hasPermission("canDeleteFPOs")
  const canVerify = hasPermission("canVerifyFPOs")
  const canExport = hasPermission("canExport")
  const canViewOwnDistrictOnly = hasPermission("canViewOwnDistrictOnly")
  const requiresApproval = hasPermission("requiresApproval")
  const userDistrict = auth.currentUser?.district

  // ── Filters & Search ────────────────────────────────────────────────
  const [search, setSearch] = useState("")
  const [sort, setSort] = useState<TableSort>({ column: "fpoName", direction: "asc" })
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState<number>(15)
  const [filterSource, setFilterSource] = useState<"all" | "official" | "sample">("official") // Exclude sample by default
  const [filterDistrict, setFilterDistrict] = useState(canViewOwnDistrictOnly && userDistrict ? userDistrict : "all")
  const [filterBlock, setFilterBlock] = useState("all")
  const [filterProcessing, setFilterProcessing] = useState<"all" | "yes" | "no">("all")
  const [filterPilot, setFilterPilot] = useState<"all" | "yes" | "no">("all")
  const [filterAgency, setFilterAgency] = useState("all")
  const [filterGps, setFilterGps] = useState<"all" | "valid" | "missing">("all")
  const [filterVerified, setFilterVerified] = useState("all")
  const [statusNotice, setStatusNotice] = useState<string | null>(null)

  // ── Modals & State ──────────────────────────────────────────────────
  const [showForm, setShowForm] = useState(false)
  const [activeFormSection, setActiveFormSection] = useState<string>("all")
  const [editingId, setEditingId] = useState<string | null>(null)
  const [formData, setFormData] = useState<Partial<FPORecord>>({})
  const [formErrors, setFormErrors] = useState<Record<string, string>>({})
  const [viewRecord, setViewRecord] = useState<FPORecord | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null)
  const [showSampleManager, setShowSampleManager] = useState(false)
  const [pincodeStatus, setPincodeStatus] = useState<{
    loading: boolean
    isFound: boolean
    message: string | null
  }>({ loading: false, isFound: false, message: null })
  const coreFieldsComplete = [
    Boolean(formData.fpoName?.trim()),
    Boolean(formData.district?.trim()),
    Number.isFinite(Number(formData.latitude)) && Number(formData.latitude) !== 0 &&
      Number.isFinite(Number(formData.longitude)) && Number(formData.longitude) !== 0,
  ].filter(Boolean).length
  const currentSectionIndex = FPO_FORM_SECTIONS.findIndex((section) => section.id === activeFormSection)

  // Districts and blocks lists
  const districts = useMemo(() => [...new Set(fpos.map((f) => f.district))].filter(Boolean).sort(), [fpos])
  const availableBlocksForFilter = useMemo(() => {
    if (filterDistrict === "all") return []
    return getBlocksForDistrict(filterDistrict)
  }, [filterDistrict])

  const availableDistrictsForForm = useMemo(() => {
    return getDistrictsForState(formData.stateName || "Chhattisgarh")
  }, [formData.stateName])

  const availableBlocksForForm = useMemo(() => {
    return getBlocksForDistrict(formData.district)
  }, [formData.district])

  // Pre-existing suggestions pool from saved records
  const savedCrops = useMemo(() => {
    const crops = fpos.flatMap((f) => f.majorCrops || [])
    return Array.from(new Set(crops))
  }, [fpos])

  const savedResourceInstitutions = useMemo(() => {
    return Array.from(new Set(fpos.map((f) => f.resourceInstitution).filter(Boolean)))
  }, [fpos])

  const savedFunds = useMemo(() => {
    return Array.from(new Set(fpos.map((f) => f.fundName).filter(Boolean))) as string[]
  }, [fpos])

  // ── Auto-calculate Turnover Growth ──────────────────────────────────
  const calculateGrowth = (fy2Str?: string | number, fy3Str?: string | number): string => {
    if (!fy2Str || !fy3Str) return ""
    const fy2 = parseFloat(String(fy2Str).replace(/[^0-9.-]/g, ""))
    const fy3 = parseFloat(String(fy3Str).replace(/[^0-9.-]/g, ""))
    if (isNaN(fy2) || isNaN(fy3) || fy2 <= 0) return ""
    return `${(((fy3 - fy2) / fy2) * 100).toFixed(1)}%`
  }

  // ── Filtering & Sorting ─────────────────────────────────────────────
  const filtered = useMemo(() => {
    let result = [...fpos]

    // Source Filter: Official vs Sample
    if (filterSource === "official") {
      result = result.filter((f) => !f.isSample)
    } else if (filterSource === "sample") {
      result = result.filter((f) => Boolean(f.isSample))
    }

    // Role district restriction
    if (canViewOwnDistrictOnly && userDistrict) {
      const uDist = userDistrict.toLowerCase()
      result = result.filter(
        (f) => f.district.toLowerCase().includes(uDist) || uDist.includes(f.district.toLowerCase())
      )
    } else if (filterDistrict !== "all") {
      result = result.filter((f) => f.district.toLowerCase() === filterDistrict.toLowerCase())
    }

    // Block filter
    if (filterBlock !== "all") {
      result = result.filter((f) => f.block && f.block.toLowerCase() === filterBlock.toLowerCase())
    }

    // Processing Facility filter
    if (filterProcessing !== "all") {
      const isYes = filterProcessing === "yes"
      result = result.filter((f) => {
        const val = f.hasProcessingFacility
        const match = val === "Yes" || val === true || /yes|हाँ|true|1/i.test(String(val))
        return isYes ? match : !match
      })
    }

    // Pilot Farming Willingness filter
    if (filterPilot !== "all") {
      const isYes = filterPilot === "yes"
      result = result.filter((f) => {
        const val = f.willingForContractFarming
        const match = val === "Yes" || val === true || /yes|हाँ|true|1/i.test(String(val))
        return isYes ? match : !match
      })
    }

    // Promoting Agency filter
    if (filterAgency !== "all") {
      result = result.filter((f) => f.promotingAgency && f.promotingAgency.toLowerCase() === filterAgency.toLowerCase())
    }

    // GPS Status filter
    if (filterGps === "valid") {
      result = result.filter((f) => f.latitude && f.longitude && f.latitude !== 0 && f.longitude !== 0)
    } else if (filterGps === "missing") {
      result = result.filter((f) => !f.latitude || !f.longitude || f.latitude === 0 || f.longitude === 0)
    }

    // Verification filter
    if (filterVerified !== "all") {
      result = result.filter((f) => (filterVerified === "yes" ? f.verified : !f.verified))
    }

    // Search query
    if (search.trim()) {
      const q = search.toLowerCase()
      result = result.filter(
        (f) =>
          f.fpoName.toLowerCase().includes(q) ||
          f.district.toLowerCase().includes(q) ||
          (f.block && f.block.toLowerCase().includes(q)) ||
          (f.village && f.village.toLowerCase().includes(q)) ||
          (f.brandName && f.brandName.toLowerCase().includes(q)) ||
          (f.registrationNumber && f.registrationNumber.toLowerCase().includes(q)) ||
          (f.ceoName && f.ceoName.toLowerCase().includes(q)) ||
          (f.promotingAgency && f.promotingAgency.toLowerCase().includes(q)) ||
          (f.majorCrops && f.majorCrops.some((c) => c.toLowerCase().includes(q)))
      )
    }

    // Sorting
    result.sort((a, b) => {
      const aVal = (a as unknown as Record<string, unknown>)[sort.column]
      const bVal = (b as unknown as Record<string, unknown>)[sort.column]
      if (typeof aVal === "number" && typeof bVal === "number") {
        return sort.direction === "asc" ? aVal - bVal : bVal - aVal
      }
      if (typeof aVal === "boolean" && typeof bVal === "boolean") {
        return sort.direction === "asc" ? (aVal === bVal ? 0 : aVal ? 1 : -1) : (aVal === bVal ? 0 : aVal ? -1 : 1)
      }
      const aStr = String(aVal ?? "")
      const bStr = String(bVal ?? "")
      const cmp = aStr.localeCompare(bStr, undefined, { numeric: true, sensitivity: "base" })
      return sort.direction === "asc" ? cmp : -cmp
    })

    return result
  }, [
    fpos,
    filterSource,
    search,
    sort,
    filterDistrict,
    filterBlock,
    filterProcessing,
    filterPilot,
    filterAgency,
    filterGps,
    filterVerified,
    canViewOwnDistrictOnly,
    userDistrict,
  ])

  // Summary Metrics computed dynamically from current filtered list
  const metrics = useMemo(() => {
    const total = filtered.length
    const officialCount = filtered.filter((f) => !f.isSample).length
    const sampleCount = filtered.filter((f) => f.isSample).length
    const totalMembers = filtered.reduce((acc, f) => acc + (f.members || 0), 0)
    const womenMembers = filtered.reduce((acc, f) => acc + (f.womenMembers || 0), 0)
    const womenPercent = totalMembers > 0 ? ((womenMembers / totalMembers) * 100).toFixed(1) : "0"
    const processingCount = filtered.filter(
      (f) => f.hasProcessingFacility === "Yes" || f.hasProcessingFacility === true
    ).length
    const pilotCount = filtered.filter(
      (f) => f.willingForContractFarming === "Yes" || f.willingForContractFarming === true
    ).length
    const validGpsCount = filtered.filter((f) => f.latitude && f.longitude && f.latitude !== 0).length

    return {
      total,
      officialCount,
      sampleCount,
      totalMembers,
      womenMembers,
      womenPercent,
      processingCount,
      pilotCount,
      validGpsCount,
    }
  }, [filtered])

  const totalPages = Math.ceil(filtered.length / pageSize) || 1
  const paged = filtered.slice(page * pageSize, (page + 1) * pageSize)

  const handleSort = (column: string) => {
    setSort((s) =>
      s.column === column
        ? { column, direction: s.direction === "asc" ? "desc" : "asc" }
        : { column, direction: "asc" }
    )
  }

  // ── Reset all filters ───────────────────────────────────────────────
  const handleResetFilters = () => {
    setSearch("")
    setFilterSource("official")
    setFilterDistrict(canViewOwnDistrictOnly && userDistrict ? userDistrict : "all")
    setFilterBlock("all")
    setFilterProcessing("all")
    setFilterPilot("all")
    setFilterAgency("all")
    setFilterGps("all")
    setFilterVerified("all")
    setPage(0)
  }

  // ── Open Create / Edit Form ─────────────────────────────────────────
  const handleNew = () => {
    if (!canEdit) return
    setEditingId(null)
    setFormErrors({})
    setPincodeStatus({ loading: false, isFound: false, message: null })
    setActiveFormSection("A")

    setFormData({
      stateName: "",
      district: canViewOwnDistrictOnly && userDistrict ? userDistrict : "",
      block: "",
      village: "",
      fpoName: "",
      legalForm: "",
      registrationNumber: "",
      registrationDate: "",
      fpoAddress: "",
      pincode: "",
      promotingAgency: "",
      otherPromotingAgency: "",
      fundName: "",
      resourceInstitution: "",
      cbboName: "",
      cbboContact: "",
      emailId: "",
      ceoName: "",
      ceoContact: "",
      alternativeContact: "",
      members: undefined,
      womenMembers: undefined,
      licenses: "",
      cropName: "",
      majorCrops: [],
      availableQuantityForSale: "",
      brandName: "",
      workingProductName: "",
      produceQuantity: "",
      latitude: undefined,
      longitude: undefined,
      hasProcessingFacility: undefined,
      willingForContractFarming: undefined,
      mainMarkets: "",
      turnoverFY1: "",
      turnoverFY2: "",
      turnoverFY3: "",
      netProfitLossFY3: "",
      turnoverGrowthPercent: "",
      remarks: "",
      isSample: undefined,
      recordSource: undefined,
      verified: !requiresApproval,
      healthScore: undefined,
      lifecycle: "",
      availability: "",
    })
    setShowForm(true)
  }

  const handleEdit = (record: FPORecord) => {
    if (!canEdit) return
    setEditingId(record.id)
    setFormErrors({})
    setActiveFormSection("A")

    if (record.pincode) {
      setPincodeStatus({
        loading: false,
        isFound: true,
        message: `📍 Pinned to PIN ${record.pincode} (${record.latitude?.toFixed(4)}°N, ${record.longitude?.toFixed(4)}°E)`,
      })
    } else {
      setPincodeStatus({ loading: false, isFound: false, message: null })
    }

    setFormData({
      ...record,
      cropName: record.cropName || (record.majorCrops ? record.majorCrops.join("; ") : ""),
      turnoverGrowthPercent:
        record.turnoverGrowthPercent || calculateGrowth(record.turnoverFY2, record.turnoverFY3),
    })
    setShowForm(true)
  }

  // ── Postal PIN Code Geocoding & Auto-Pin Handler ────────────────────
  const handlePincodeChange = async (raw: string) => {
    const cleaned = raw.replace(/\D/g, "").slice(0, 6)
    setFormData((d) => ({ ...d, pincode: cleaned, latitude: 0, longitude: 0 }))

    if (cleaned.length === 6) {
      setPincodeStatus({ loading: true, isFound: false, message: "Looking up postal coordinates..." })
      const info = await lookupPincodeAsync(cleaned)
      if (info) {
        const blocks = getBlocksForDistrict(info.district)
        setFormData((d) => {
          const block = blocks.length > 0 ? blocks[0] : d.block
          const address = d.fpoAddress || `${info.area}, ${info.district}`
          const resolved = resolveMarkerCoordinates({
            pincode: cleaned,
            village: d.village,
            block,
            address,
            district: info.district,
            state: info.state,
          })
          return {
            ...d,
            pincode: cleaned,
            stateName: info.state,
            district: info.district,
            block,
            latitude: resolved.lat,
            longitude: resolved.lng,
            fpoAddress: address,
          }
        })
        if (formErrors.district) setFormErrors((p) => ({ ...p, district: "" }))
        if (formErrors.latitude) setFormErrors((p) => ({ ...p, latitude: "" }))
        if (formErrors.longitude) setFormErrors((p) => ({ ...p, longitude: "" }))
        setPincodeStatus({
          loading: false,
          isFound: true,
          message: `📍 Pinned to ${info.area}, ${info.district} (${info.lat.toFixed(4)}°N, ${info.lng.toFixed(4)}°E)`,
        })
      } else {
        setPincodeStatus({
          loading: false,
          isFound: false,
          message: "PIN code not in directory. GPS coordinates can be entered manually.",
        })
      }
    } else {
      setPincodeStatus({ loading: false, isFound: false, message: null })
    }
  }

  // ── District Change: Auto-populate Geo Coordinates & Block List ────
  const handleDistrictChange = (dist: string) => {
    const blocks = getBlocksForDistrict(dist)
    setFormData((d) => {
      const block = blocks.length > 0 ? blocks[0] : ""
      const resolved = resolveMarkerCoordinates({
        pincode: d.pincode,
        village: d.village,
        block,
        address: d.fpoAddress,
        district: dist,
        state: d.stateName || "Chhattisgarh",
      })
      return { ...d, district: dist, block, latitude: resolved.lat, longitude: resolved.lng }
    })
    if (formErrors.district) {
      setFormErrors((prev) => ({ ...prev, district: "" }))
    }
  }

  // ── Validation & Save Handler ───────────────────────────────────────
  const validateForm = (): boolean => {
    const errors: Record<string, string> = {}

    if (!formData.fpoName?.trim()) {
      errors.fpoName = "FPO Name is required."
    } else if (formData.fpoName.trim().length < 3) {
      errors.fpoName = "FPO Name must be at least 3 characters."
    }

    if (!formData.district?.trim()) {
      errors.district = "District is required."
    }

    // Women members validation
    const totMem = Number(formData.members || 0)
    const womMem = Number(formData.womenMembers || 0)
    if (womMem > totMem) {
      errors.womenMembers = `Women members (${womMem}) cannot exceed total members (${totMem}).`
    }

    // Auto-resolve Latitude & Longitude if missing, zero, or unpopulated
    let currentLat = typeof formData.latitude === "number" ? formData.latitude : parseFloat(formData.latitude as any)
    let currentLng = typeof formData.longitude === "number" ? formData.longitude : parseFloat(formData.longitude as any)
    const currentPin = formData.pincode?.trim() || extractPincode(formData.fpoAddress) || extractPincode(formData.village)

    if (!currentLat || !currentLng || isNaN(currentLat) || isNaN(currentLng) || currentLat === 0 || currentLng === 0) {
      const resolved = resolveMarkerCoordinates({
        pincode: currentPin || undefined,
        address: formData.fpoAddress,
        village: formData.village,
        block: formData.block,
        district: formData.district,
        state: formData.stateName || "Chhattisgarh",
      })
      currentLat = resolved.lat
      currentLng = resolved.lng
      setFormData((prev) => ({
        ...prev,
        latitude: currentLat,
        longitude: currentLng,
        pincode: currentPin || prev.pincode,
      }))
    }

    // Latitude & Longitude validation
    if (currentLat === undefined || isNaN(currentLat)) {
      errors.latitude = "Valid GPS latitude is required."
    } else if (currentLat < -90 || currentLat > 90) {
      errors.latitude = "Latitude must be between -90 and 90."
    }

    if (currentLng === undefined || isNaN(currentLng)) {
      errors.longitude = "Valid GPS longitude is required."
    } else if (currentLng < -180 || currentLng > 180) {
      errors.longitude = "Longitude must be between -180 and 180."
    }

    // Email format
    if (formData.emailId && formData.emailId.trim()) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
      if (!emailRegex.test(formData.emailId.trim())) {
        errors.emailId = "Invalid email format (e.g. contact@fpo.org)."
      }
    }

    setFormErrors(errors)
    if (Object.keys(errors).length) {
      setActiveFormSection(FORM_ERROR_SECTION[Object.keys(errors)[0]] || "A")
    }
    return Object.keys(errors).length === 0
  }

  const handleSave = () => {
    if (!canEdit) {
      alert("You do not have permission to add or edit records.")
      return
    }

    if (!validateForm()) {
      return
    }

    // Ensure accurate Latitude, Longitude and Pincode are strictly resolved and persisted
    const extractedPin = (formData.pincode && formData.pincode.trim().length === 6)
      ? formData.pincode.trim()
      : extractPincode(formData.fpoAddress) || extractPincode(formData.village) || undefined

    let lat = typeof formData.latitude === "number" ? formData.latitude : parseFloat(formData.latitude as any)
    let lng = typeof formData.longitude === "number" ? formData.longitude : parseFloat(formData.longitude as any)

    if (!lat || !lng || isNaN(lat) || isNaN(lng) || lat === 0 || lng === 0) {
      const resolved = resolveMarkerCoordinates({
        pincode: extractedPin,
        address: formData.fpoAddress,
        village: formData.village,
        block: formData.block,
        district: formData.district,
        state: formData.stateName || "Chhattisgarh",
      })
      lat = resolved.lat
      lng = resolved.lng
    }

    // Auto-calculate growth if not present
    const growth = formData.turnoverGrowthPercent || calculateGrowth(formData.turnoverFY2, formData.turnoverFY3)

    const payload: Partial<FPORecord> = {
      ...formData,
      stateName: formData.stateName || "Chhattisgarh",
      turnoverGrowthPercent: growth,
      phone: formData.ceoContact || formData.cbboContact || formData.phone,
      contactDetails: formData.ceoContact || formData.cbboContact || formData.emailId || "",
      pincode: extractedPin,
      latitude: lat,
      longitude: lng,
      majorCrops:
        formData.majorCrops && formData.majorCrops.length > 0
          ? formData.majorCrops
          : (formData.cropName || "").split(/[;,]/).map((c) => c.trim()).filter(Boolean),
    }

    if (canViewOwnDistrictOnly && userDistrict) {
      payload.district = userDistrict
    }

    if (requiresApproval) {
      payload.verified = false
    }

    if (editingId) {
      updateFPO(editingId, payload)
      setStatusNotice(
        requiresApproval
          ? "Record updated and submitted for verification."
          : `FPO "${payload.fpoName}" updated successfully.`
      )
    } else {
      createFPO(payload as Omit<FPORecord, "id" | "createdAt" | "updatedAt" | "createdBy">)
      setStatusNotice(
        requiresApproval
          ? "New FPO created and submitted for verification."
          : `New FPO "${payload.fpoName}" created successfully.`
      )
    }

    setShowForm(false)
    setFormData({})
    setEditingId(null)
    setTimeout(() => setStatusNotice(null), 4000)
  }

  // ── Single Delete ───────────────────────────────────────────────────
  const confirmDeleteSingle = (record: FPORecord) => {
    if (!canDelete) return
    setDeleteTarget({ id: record.id, name: record.fpoName })
  }

  const handleExecuteDeleteSingle = () => {
    if (!deleteTarget) return
    deleteFPO(deleteTarget.id)
    setStatusNotice(`FPO "${deleteTarget.name}" deleted successfully.`)
    setDeleteTarget(null)
    setTimeout(() => setStatusNotice(null), 3000)
  }

  // ── Export CSV in Authoritative 38-Column Format ─────────────────────
  const handleExport = () => {
    if (!canExport) return
    const csv = exportFPOsCSV(filtered)
    downloadCSV(csv, `fpo-38col-records-${new Date().toISOString().slice(0, 10)}.csv`)
    setStatusNotice(`Exported ${filtered.length} FPOs in bilingual CSV with KG audit columns.`)
    setTimeout(() => setStatusNotice(null), 4000)
  }

  const SortIcon = ({ col }: { col: string }) => (
    <span className="admin-sort-icon">
      {sort.column === col ? (sort.direction === "asc" ? "↑" : "↓") : "↕"}
    </span>
  )

  // ── FORM MODAL VIEW (ORGANIZED INTO SECTIONS A THROUGH I) ───────────
  if (showForm) {
    return (
      <div className="admin-form-container">
        <div className="admin-form-header">
          <div>
            <h2>{editingId ? "Edit FPO record" : "Add an FPO"}</h2>
            <p className="admin-form-subtitle">
              Complete the essentials first. You can add the remaining registry details at any time.
            </p>
          </div>
          <button type="button" className="admin-btn admin-btn--ghost" onClick={() => setShowForm(false)}>
            ✕ Cancel
          </button>
        </div>

        <div className="fpo-form-progress" aria-live="polite">
          <div className="fpo-form-progress__copy">
            <strong>{coreFieldsComplete} of 3 essentials complete</strong>
            <span>FPO name, district, and a map location are needed to save.</span>
          </div>
          <div className="fpo-form-progress__track" role="progressbar" aria-label="Required FPO details completed" aria-valuemin={0} aria-valuemax={3} aria-valuenow={coreFieldsComplete}>
            <span style={{ width: `${(coreFieldsComplete / 3) * 100}%` }} />
          </div>
        </div>

        {Object.keys(formErrors).length > 0 && (
          <div className="fpo-form-error-summary" role="alert">
            <strong>Check {Object.keys(formErrors).length} field{Object.keys(formErrors).length === 1 ? "" : "s"} before saving.</strong>
            <span>The first section with an issue is selected below.</span>
          </div>
        )}

        {/* Section Navigation Tabs */}
        <div className="fpo-form-navigation">
          <div className="admin-form-section-tabs" role="group" aria-label="FPO form sections">
            <button
              type="button"
              aria-pressed={activeFormSection === "all"}
              className={`admin-form-section-tab ${activeFormSection === "all" ? "admin-form-section-tab--active" : ""}`}
              onClick={() => setActiveFormSection("all")}
            >Full form</button>
            {FPO_FORM_SECTIONS.map((tab, index) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={activeFormSection === tab.id}
                title={tab.title}
                className={`admin-form-section-tab ${activeFormSection === tab.id ? "admin-form-section-tab--active" : ""}`}
                onClick={() => setActiveFormSection(tab.id)}
              >
                <span className="fpo-form-section-number">{String(index + 1).padStart(2, "0")}</span>
                {tab.label}
              </button>
            ))}
          </div>
          {activeFormSection !== "all" && currentSectionIndex >= 0 && (
            <div className="fpo-form-section-summary">
              <div>
                <span>Section {currentSectionIndex + 1} of {FPO_FORM_SECTIONS.length}</span>
                <strong>{FPO_FORM_SECTIONS[currentSectionIndex].title}</strong>
                <p>{FPO_FORM_SECTIONS[currentSectionIndex].description}</p>
              </div>
              <span className="fpo-form-section-summary__optional">Other details can be added later</span>
            </div>
          )}
        </div>

        <div className="admin-form-grid" id="fpo-form-content">
          {/* SECTION A: BASIC INFORMATION */}
          {(activeFormSection === "all" || activeFormSection === "A") && (
            <div className="admin-field-group admin-field--full">
              <h3 className="admin-field-group__title">📋 Section A: Basic Identification & Location</h3>
              <div className="admin-field-group__grid">
                <div className="admin-field">
                  <label htmlFor="fpo-name" className="admin-field__label">
                    FPO Name (कृषक उत्पादक संगठन का नाम) <span className="admin-field__required">*</span>
                  </label>
                  <input
                    id="fpo-name"
                    name="fpoName"
                    value={formData.fpoName || ""}
                    onChange={(e) => {
                      setFormData((d) => ({ ...d, fpoName: e.target.value }))
                      if (formErrors.fpoName) setFormErrors((p) => ({ ...p, fpoName: "" }))
                    }}
                    placeholder="e.g. Balod Kisan Producer Company Ltd."
                    required
                    aria-required="true"
                    aria-invalid={Boolean(formErrors.fpoName)}
                    aria-describedby={formErrors.fpoName ? "fpo-name-error" : undefined}
                    className={`admin-input ${formErrors.fpoName ? "admin-input--error" : ""}`}
                  />
                  {formErrors.fpoName && <span className="admin-field__error" id="fpo-name-error">{formErrors.fpoName}</span>}
                </div>

                <SearchableSelect
                  label="District (ज़िला) *"
                  value={formData.district || ""}
                  options={availableDistrictsForForm}
                  onChange={handleDistrictChange}
                  required
                  placeholder="Select district..."
                  error={formErrors.district}
                  disabled={canViewOwnDistrictOnly && !!userDistrict}
                />

                <SearchableSelect
                  label="Block (विकासखंड)"
                  value={formData.block || ""}
                  options={availableBlocksForForm}
                  onChange={(val) => setFormData((d) => ({ ...d, block: val }))}
                  allowCustom
                  placeholder="Select or enter development block..."
                  hint="Loaded dynamically from verified district blocks"
                />

                <div className="admin-field">
                  <label className="admin-field__label">Village (ग्राम)</label>
                  <input
                    value={formData.village || ""}
                    onChange={(e) => setFormData((d) => ({ ...d, village: e.target.value }))}
                    placeholder="e.g. Gram Rasni, Tendua..."
                    className="admin-input"
                  />
                </div>

                <SearchableSelect
                  label="Legal Form of FPO (विधिक स्वरूप)"
                  value={formData.legalForm || ""}
                  options={FPO_LEGAL_FORMS}
                  onChange={(val) => setFormData((d) => ({ ...d, legalForm: val }))}
                  allowCustom
                  placeholder="Select Legal Form"
                />

                <div className="admin-field">
                  <label className="admin-field__label">Registration No. / CIN (पंजीयन/CIN क्रमांक)</label>
                  <input
                    value={formData.registrationNumber || ""}
                    onChange={(e) => setFormData((d) => ({ ...d, registrationNumber: e.target.value }))}
                    placeholder="e.g. CG/FPO/0012 or U01100CT2020PTC..."
                    className="admin-input"
                  />
                </div>

                <div className="admin-field">
                  <label className="admin-field__label">Registration Date (पंजीयन दिनांक)</label>
                  <input
                    type="date"
                    value={formData.registrationDate || ""}
                    onChange={(e) => setFormData((d) => ({ ...d, registrationDate: e.target.value }))}
                    className="admin-input"
                  />
                </div>

                <div className="admin-field admin-field--full">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <label className="admin-field__label">FPO Address with PIN Code (स्थायी पता)</label>
                    <span style={{ fontSize: "11px", color: "#16a34a", fontWeight: 600 }}>
                      ⚡ Auto-pins GPS coordinates on Map from Address PIN code
                    </span>
                  </div>
                  <input
                    value={formData.fpoAddress || ""}
                    onChange={(e) => {
                      const val = e.target.value
                      setFormData((d) => ({ ...d, fpoAddress: val }))
                      const match = val.match(/\b([1-9]\d{5})\b/)
                      if (match && (!formData.pincode || formData.pincode !== match[1])) {
                        handlePincodeChange(match[1])
                      }
                    }}
                    placeholder="Complete address including village, block, mandi gate, pin code (e.g. Gram Pipariya, Block Kawardha, 491995)..."
                    className="admin-input"
                  />
                </div>
              </div>
            </div>
          )}

          {/* SECTION B: AGENCY AND INSTITUTIONAL DETAILS */}
          {(activeFormSection === "all" || activeFormSection === "B") && (
            <div className="admin-field-group admin-field--full">
              <h3 className="admin-field-group__title">🏛️ Section B: Agency & Institutional Details</h3>
              <div className="admin-field-group__grid">
                <SearchableSelect
                  label="Promoting Agency (प्रवर्तक एजेंसी)"
                  value={formData.promotingAgency || ""}
                  options={PROMOTING_AGENCIES}
                  onChange={(val) => setFormData((d) => ({ ...d, promotingAgency: val }))}
                  allowCustom
                  placeholder="Select Promoting Agency"
                />

                {/* Conditional Other Agency Name */}
                {formData.promotingAgency === "Other" && (
                  <div className="admin-field">
                    <label className="admin-field__label">
                      If Others Promoting Agency, Specify Name (अन्य प्रवर्तक एजेंसी) *
                    </label>
                    <input
                      value={formData.otherPromotingAgency || ""}
                      onChange={(e) => setFormData((d) => ({ ...d, otherPromotingAgency: e.target.value }))}
                      placeholder="Specify custom promoting agency..."
                      className="admin-input"
                    />
                  </div>
                )}

                <SearchableSelect
                  label="Name of Fund (निधि/फंड का नाम)"
                  value={formData.fundName || ""}
                  options={Array.from(new Set([...NAME_OF_FUNDS, ...savedFunds]))}
                  onChange={(val) => setFormData((d) => ({ ...d, fundName: val }))}
                  allowCustom
                  placeholder="Select Scheme / Fund"
                />

                <SearchableSelect
                  label="Name of Resource Institution (संसाधन संस्थान का नाम)"
                  value={formData.resourceInstitution || ""}
                  options={Array.from(new Set([...RESOURCE_INSTITUTIONS, ...savedResourceInstitutions]))}
                  onChange={(val) => setFormData((d) => ({ ...d, resourceInstitution: val }))}
                  allowCustom
                  placeholder="Select Resource Institution"
                />

                <div className="admin-field">
                  <label className="admin-field__label">Name of CBBO/POPI (का नाम)</label>
                  <input
                    value={formData.cbboName || ""}
                    onChange={(e) => setFormData((d) => ({ ...d, cbboName: e.target.value }))}
                    placeholder="e.g. Madhya Bharat Consortium, SRLM Cluster..."
                    className="admin-input"
                  />
                </div>

                <div className="admin-field">
                  <label className="admin-field__label">CBBO/POPI Contact No. (संपर्क क्रमांक)</label>
                  <input
                    value={formData.cbboContact || ""}
                    onChange={(e) => setFormData((d) => ({ ...d, cbboContact: e.target.value }))}
                    placeholder="e.g. 0771-248101 or 9425200000"
                    className="admin-input"
                  />
                </div>
              </div>
            </div>
          )}

          {/* SECTION C: CONTACT INFORMATION */}
          {(activeFormSection === "all" || activeFormSection === "C") && (
            <div className="admin-field-group admin-field--full">
              <h3 className="admin-field-group__title">📞 Section C: Key Contacts & Leadership</h3>
              <div className="admin-field-group__grid">
                <div className="admin-field">
                  <label className="admin-field__label">Email ID (ई-मेल आईडी)</label>
                  <input
                    type="email"
                    value={formData.emailId || ""}
                    onChange={(e) => {
                      setFormData((d) => ({ ...d, emailId: e.target.value }))
                      if (formErrors.emailId) setFormErrors((p) => ({ ...p, emailId: "" }))
                    }}
                    placeholder="contact@cgfpo.org"
                    className={`admin-input ${formErrors.emailId ? "admin-input--error" : ""}`}
                  />
                  {formErrors.emailId && <span className="admin-field__error">{formErrors.emailId}</span>}
                </div>

                <div className="admin-field">
                  <label className="admin-field__label">CEO Name (मुख्य कार्यपालन अधिकारी का नाम)</label>
                  <input
                    value={formData.ceoName || ""}
                    onChange={(e) => setFormData((d) => ({ ...d, ceoName: e.target.value, officer: e.target.value }))}
                    placeholder="e.g. Rameshwar Mandavi"
                    className="admin-input"
                  />
                </div>

                <div className="admin-field">
                  <label className="admin-field__label">CEO Contact No. (मुख्य कार्यपालन अधिकारी का संपर्क)</label>
                  <input
                    value={formData.ceoContact || ""}
                    onChange={(e) =>
                      setFormData((d) => ({ ...d, ceoContact: e.target.value, phone: e.target.value }))
                    }
                    placeholder="+91-98261-00000"
                    className="admin-input"
                  />
                </div>

                <div className="admin-field">
                  <label className="admin-field__label">Alternative Contact No. (वैकल्पिक संपर्क क्रमांक)</label>
                  <input
                    value={formData.alternativeContact || ""}
                    onChange={(e) => setFormData((d) => ({ ...d, alternativeContact: e.target.value }))}
                    placeholder="+91-94060-00000"
                    className="admin-input"
                  />
                </div>
              </div>
            </div>
          )}

          {/* SECTION D: MEMBERSHIP */}
          {(activeFormSection === "all" || activeFormSection === "D") && (
            <div className="admin-field-group admin-field--full">
              <h3 className="admin-field-group__title">👥 Section D: Farmer Membership & Gender Representation</h3>
              <div className="admin-field-group__grid">
                <div className="admin-field">
                  <label className="admin-field__label">Total Members (कुल सदस्यों की संख्या)</label>
                  <input
                    type="number"
                    min="1"
                    value={formData.members ?? ""}
                    onChange={(e) => setFormData((d) => ({ ...d, members: e.target.value ? parseInt(e.target.value) : undefined }))}
                    placeholder="e.g. 1000"
                    className="admin-input"
                  />
                </div>

                <div className="admin-field">
                  <label className="admin-field__label">Women Members (महिला सदस्यों की संख्या)</label>
                  <input
                    type="number"
                    min="0"
                    value={formData.womenMembers ?? ""}
                    onChange={(e) => {
                      setFormData((d) => ({ ...d, womenMembers: e.target.value ? parseInt(e.target.value) : undefined }))
                      if (formErrors.womenMembers) setFormErrors((p) => ({ ...p, womenMembers: "" }))
                    }}
                    placeholder="e.g. 380"
                    className={`admin-input ${formErrors.womenMembers ? "admin-input--error" : ""}`}
                  />
                  {formErrors.womenMembers && (
                    <span className="admin-field__error">{formErrors.womenMembers}</span>
                  )}
                </div>

                {formData.members && formData.womenMembers !== undefined && formData.members > 0 && (
                  <div className="admin-field" style={{ justifyContent: "center" }}>
                    <label className="admin-field__label">Women Participation Ratio</label>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 6 }}>
                      <strong style={{ color: "#d97706", fontSize: 16 }}>
                        {((formData.womenMembers / formData.members) * 100).toFixed(1)}%
                      </strong>
                      <span style={{ fontSize: 12, color: "var(--muted)" }}>
                        ({formData.womenMembers} of {formData.members} members)
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION E: CROPS AND PRODUCTS */}
          {(activeFormSection === "all" || activeFormSection === "E") && (
            <div className="admin-field-group admin-field--full">
              <h3 className="admin-field-group__title">🌾 Section E: Crops, Products & Commercial Quantities</h3>
              <div className="admin-field-group__grid">
                <div className="admin-field admin-field--full">
                  <MultiSelectWithAdd
                    label="Crop Name / Major Crops (फसल का नाम)"
                    selected={formData.majorCrops || []}
                    options={COMMON_CROPS}
                    previousSuggestions={savedCrops}
                    onChange={(crops) => {
                      setFormData((d) => ({
                        ...d,
                        majorCrops: crops,
                        cropName: crops.join("; "),
                      }))
                    }}
                    placeholder="Select crops or type custom crop..."
                  />
                </div>

                <div className="admin-field">
                  <label className="admin-field__label">Working Product Name (कार्यरत उत्पाद/वस्तु का नाम)</label>
                  <input
                    value={formData.workingProductName || ""}
                    onChange={(e) => setFormData((d) => ({ ...d, workingProductName: e.target.value }))}
                    placeholder="e.g. Organic Kodo Flour, Cold-Pressed Mustard Oil..."
                    className="admin-input"
                  />
                </div>

                <div className="admin-field">
                  <label className="admin-field__label">Total Produce Quantity (उत्पादित मात्रा)</label>
                  <input
                    value={formData.produceQuantity || ""}
                    onChange={(e) => setFormData((d) => ({ ...d, produceQuantity: e.target.value }))}
                    placeholder="e.g. 1200000 KG"
                    className="admin-input"
                  />
                </div>

                <div className="admin-field admin-field--full">
                  <SearchableSelect
                    label="Licenses / Certifications (लाइसेंस विवरण)"
                    value={formData.licenses || ""}
                    options={COMMON_LICENSES}
                    onChange={(val) => setFormData((d) => ({ ...d, licenses: val }))}
                    allowCustom
                    placeholder="Select or enter licenses held..."
                  />
                </div>
              </div>
            </div>
          )}

          {/* SECTION F: LOCATION & GPS */}
          {(activeFormSection === "all" || activeFormSection === "F") && (
            <div className="admin-field-group admin-field--full">
              <h3 className="admin-field-group__title">📍 Section F: GPS Location Coordinates</h3>
              <div className="admin-field-group__grid">
                <div className="admin-field">
                  <label className="admin-field__label">
                    Postal PIN Code (6 Digits)
                    <span className="pincode-pin-badge">📌 Auto-Pin GPS</span>
                  </label>
                  <div className="pincode-input-row">
                    <input
                      type="text"
                      maxLength={6}
                      value={formData.pincode || ""}
                      onChange={(e) => handlePincodeChange(e.target.value)}
                      placeholder="e.g. 492001"
                      className={`admin-input ${pincodeStatus.isFound ? "admin-input--success" : ""}`}
                    />
                    {pincodeStatus.loading && <span className="pincode-spinner">⏳ Resolving...</span>}
                  </div>
                  {pincodeStatus.message && (
                    <span className={`admin-field__hint ${pincodeStatus.isFound ? "admin-field__hint--success" : ""}`}>
                      {pincodeStatus.message}
                    </span>
                  )}
                </div>

                <div className="admin-field">
                  <label className="admin-field__label">
                    GPS Latitude (अक्षांश) <span className="admin-field__required">*</span>
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    value={formData.latitude ?? ""}
                    onChange={(e) => {
                      setFormData((d) => ({ ...d, latitude: e.target.value ? parseFloat(e.target.value) : undefined }))
                      if (formErrors.latitude) setFormErrors((p) => ({ ...p, latitude: "" }))
                    }}
                    placeholder="e.g. 21.2514"
                    className={`admin-input ${formErrors.latitude ? "admin-input--error" : ""}`}
                  />
                  {formErrors.latitude && <span className="admin-field__error">{formErrors.latitude}</span>}
                </div>

                <div className="admin-field">
                  <label className="admin-field__label">
                    GPS Longitude (देशांतर) <span className="admin-field__required">*</span>
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    value={formData.longitude ?? ""}
                    onChange={(e) => {
                      setFormData((d) => ({ ...d, longitude: e.target.value ? parseFloat(e.target.value) : undefined }))
                      if (formErrors.longitude) setFormErrors((p) => ({ ...p, longitude: "" }))
                    }}
                    placeholder="e.g. 81.6296"
                    className={`admin-input ${formErrors.longitude ? "admin-input--error" : ""}`}
                  />
                  {formErrors.longitude && <span className="admin-field__error">{formErrors.longitude}</span>}
                </div>
              </div>
            </div>
          )}

          {/* SECTION G: FACILITIES AND BUSINESS OPPORTUNITIES */}
          {(activeFormSection === "all" || activeFormSection === "G") && (
            <div className="admin-field-group admin-field--full">
              <h3 className="admin-field-group__title">🏭 Section G: Facilities & Business Partnerships</h3>
              <div className="admin-field-group__grid">
                <div className="admin-field">
                  <label className="admin-field__label">Processing Facility (प्रसंस्करण सुविधा)</label>
                  <select
                    className="admin-input"
                    value={formData.hasProcessingFacility === "Yes" || formData.hasProcessingFacility === true ? "Yes" : formData.hasProcessingFacility === "No" || formData.hasProcessingFacility === false ? "No" : ""}
                    onChange={(e) => setFormData((d) => ({ ...d, hasProcessingFacility: e.target.value as "Yes" | "No" }))}
                  >
                    <option value="">Select Yes or No</option>
                    <option value="Yes">Yes (हाँ - Primary / Secondary Processing Available)</option>
                    <option value="No">No (नहीं - Raw Aggregation Only)</option>
                  </select>
                </div>

                <div className="admin-field">
                  <label className="admin-field__label">Willing for Pilot / Contract Farming (अनुबंध खेती हेतु इच्छुक)</label>
                  <select
                    className="admin-input"
                    value={formData.willingForContractFarming === "Yes" || formData.willingForContractFarming === true ? "Yes" : formData.willingForContractFarming === "No" || formData.willingForContractFarming === false ? "No" : ""}
                    onChange={(e) => setFormData((d) => ({ ...d, willingForContractFarming: e.target.value as "Yes" | "No" }))}
                  >
                    <option value="">Select Yes or No</option>
                    <option value="Yes">Yes (हाँ - Open for Pilot & Institutional Procurement)</option>
                    <option value="No">No (नहीं)</option>
                  </select>
                </div>

                <div className="admin-field admin-field--full">
                  <label className="admin-field__label">Main Markets (प्रमुख बाज़ार)</label>
                  <input
                    value={formData.mainMarkets || ""}
                    onChange={(e) => setFormData((d) => ({ ...d, mainMarkets: e.target.value }))}
                    placeholder="e.g. Raipur Mandi, Bilaspur APMC, e-NAM Portal, ITC Procurement..."
                    className="admin-input"
                  />
                </div>
              </div>
            </div>
          )}

          {/* SECTION I: ADDITIONAL INFORMATION & RECORD STATUS */}
          {(activeFormSection === "all" || activeFormSection === "I") && (
            <div className="admin-field-group admin-field--full">
              <h3 className="admin-field-group__title">📝 Section H: Remarks & Record Source Classification</h3>
              <div className="admin-field-group__grid">
                <div className="admin-field admin-field--full">
                  <label className="admin-field__label">Remarks (टिप्पणी)</label>
                  <textarea
                    rows={3}
                    value={formData.remarks || ""}
                    onChange={(e) => setFormData((d) => ({ ...d, remarks: e.target.value }))}
                    placeholder="Operational remarks, audit findings, grading notes..."
                    className="admin-input"
                  />
                </div>

                <div className="admin-field">
                  <label className="admin-field__label">Record Classification</label>
                  <select
                    className="admin-input"
                    value={formData.isSample === undefined ? "" : formData.isSample ? "sample" : "official"}
                    onChange={(e) => {
                      const isSamp = e.target.value === "sample"
                      setFormData((d) => ({
                        ...d,
                        isSample: isSamp,
                        recordSource: isSamp ? "sample" : "official",
                      }))
                    }}
                  >
                    <option value="official">🏛️ Official Verified Record</option>
                    <option value="sample">🧪 Sample / Demonstration Record</option>
                  </select>
                </div>

                <div className="admin-field admin-field--checkbox" style={{ alignSelf: "center", paddingTop: 18 }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={formData.verified || false}
                      onChange={(e) => setFormData((d) => ({ ...d, verified: e.target.checked }))}
                      disabled={requiresApproval}
                    />
                    <span>
                      <strong>Government-Verified Record</strong>
                      {requiresApproval && (
                        <small style={{ display: "block", color: "var(--muted)" }}>Requires Admin Approval</small>
                      )}
                    </span>
                  </label>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Form Actions */}
        <div className="admin-form-actions">
          <div className="fpo-form-step-actions">
            <button
              type="button"
              className="admin-btn admin-btn--ghost"
              disabled={currentSectionIndex <= 0}
              onClick={() => currentSectionIndex > 0 && setActiveFormSection(FPO_FORM_SECTIONS[currentSectionIndex - 1].id)}
            >Previous section</button>
            <button
              type="button"
              className="admin-btn admin-btn--ghost"
              disabled={currentSectionIndex < 0 || currentSectionIndex >= FPO_FORM_SECTIONS.length - 1}
              onClick={() => currentSectionIndex >= 0 && currentSectionIndex < FPO_FORM_SECTIONS.length - 1 && setActiveFormSection(FPO_FORM_SECTIONS[currentSectionIndex + 1].id)}
            >Next section <span aria-hidden="true">→</span></button>
          </div>
          <button type="button" className="admin-btn admin-btn--ghost" onClick={() => setShowForm(false)}>
            Cancel
          </button>
          {(activeFormSection === "all" || currentSectionIndex === FPO_FORM_SECTIONS.length - 1) && (
            <button type="button" className="admin-btn admin-btn--primary" onClick={handleSave}>
              {editingId ? "Save changes" : "Create FPO"}
            </button>
          )}
        </div>
      </div>
    )
  }

  // ── TABLE LIST VIEW ─────────────────────────────────────────────────
  return (
    <div className="admin-tab-content">
      {statusNotice && <div className="admin-alert admin-alert--success">{statusNotice}</div>}

      {/* Dynamic Summary Strip */}
      <div className="admin-results-info" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <span>Dataset:</span>
          <span
            className="admin-crop-tag"
            style={{
              backgroundColor: filterSource === "official" ? "#dcfce7" : filterSource === "sample" ? "#fef3c7" : "#e0e7ff",
              color: filterSource === "official" ? "#166534" : filterSource === "sample" ? "#92400e" : "#3730a3",
              fontWeight: 700,
            }}
          >
            {filterSource === "official"
              ? `🏛️ Official Records (${metrics.officialCount})`
              : filterSource === "sample"
              ? `🧪 Sample Data (${metrics.sampleCount})`
              : `All Records (${metrics.total})`}
          </span>
        </div>
        <div style={{ color: "var(--muted)" }}>·</div>
        <div>
          Members: <strong>{metrics.totalMembers.toLocaleString()}</strong>
        </div>
        <div style={{ color: "var(--muted)" }}>·</div>
        <div>
          Women: <strong style={{ color: "#d97706" }}>{metrics.womenMembers.toLocaleString()} ({metrics.womenPercent}%)</strong>
        </div>
        <div style={{ color: "var(--muted)" }}>·</div>
        <div>
          Processing: <strong>{metrics.processingCount}</strong>
        </div>
        <div style={{ color: "var(--muted)" }}>·</div>
        <div>
          Contract Farming: <strong>{metrics.pilotCount}</strong>
        </div>
        <div style={{ color: "var(--muted)" }}>·</div>
        <div>
          GPS Mapped: <strong>{metrics.validGpsCount} / {metrics.total}</strong>
        </div>
      </div>

      {/* Toolbar & Filters */}
      <div className="admin-toolbar" style={{ flexWrap: "wrap", gap: 10 }}>
        <div className="admin-toolbar__left" style={{ flexWrap: "wrap", gap: 8 }}>
          {/* Search Wrap */}
          <div className="admin-search-wrap">
            <span className="admin-search-icon">🔍</span>
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(0)
              }}
              placeholder="Search FPO name, district, crop, CEO, reg no..."
              className="admin-search-input"
            />
            {search && (
              <button className="admin-search-clear" onClick={() => setSearch("")}>
                ✕
              </button>
            )}
          </div>

          {/* Source Filter (Official vs Sample) */}
          <select
            value={filterSource}
            onChange={(e) => {
              setFilterSource(e.target.value as any)
              setPage(0)
            }}
            className="admin-filter-select"
            title="Filter by Official vs Demo/Sample source"
            style={{ fontWeight: 600 }}
          >
            <option value="official">🏛️ Official Records Only (Default)</option>
            <option value="sample">🧪 Sample / Demo Records Only</option>
            <option value="all">🌐 All Records (Combined)</option>
          </select>

          {/* District Filter */}
          {!canViewOwnDistrictOnly && (
            <select
              value={filterDistrict}
              onChange={(e) => {
                setFilterDistrict(e.target.value)
                setFilterBlock("all")
                setPage(0)
              }}
              className="admin-filter-select"
            >
              <option value="all">All Districts ({districts.length})</option>
              {districts.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          )}

          {/* Block Filter (Cascading) */}
          {filterDistrict !== "all" && availableBlocksForFilter.length > 0 && (
            <select
              value={filterBlock}
              onChange={(e) => {
                setFilterBlock(e.target.value)
                setPage(0)
              }}
              className="admin-filter-select"
            >
              <option value="all">All Blocks ({availableBlocksForFilter.length})</option>
              {availableBlocksForFilter.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          )}

          {/* Processing Facility Filter */}
          <select
            value={filterProcessing}
            onChange={(e) => {
              setFilterProcessing(e.target.value as any)
              setPage(0)
            }}
            className="admin-filter-select"
          >
            <option value="all">Processing: All</option>
            <option value="yes">🏭 Facility Available</option>
            <option value="no">No Facility</option>
          </select>

          {/* Pilot Farming Filter */}
          <select
            value={filterPilot}
            onChange={(e) => {
              setFilterPilot(e.target.value as any)
              setPage(0)
            }}
            className="admin-filter-select"
          >
            <option value="all">Contract Farming: All</option>
            <option value="yes">🤝 Willing for Pilot</option>
            <option value="no">Not Willing</option>
          </select>

          {/* GPS Status Filter */}
          <select
            value={filterGps}
            onChange={(e) => {
              setFilterGps(e.target.value as any)
              setPage(0)
            }}
            className="admin-filter-select"
          >
            <option value="all">GPS: All</option>
            <option value="valid">📍 Valid GPS</option>
            <option value="missing">⚠️ Missing GPS</option>
          </select>

          {/* Verification Status */}
          <select
            value={filterVerified}
            onChange={(e) => {
              setFilterVerified(e.target.value)
              setPage(0)
            }}
            className="admin-filter-select"
          >
            <option value="all">Verification: All</option>
            <option value="yes">✓ Verified Only</option>
            <option value="no">⏳ Pending Only</option>
          </select>

          <button className="admin-btn admin-btn--ghost" onClick={handleResetFilters} title="Reset all filters">
            ↺ Reset
          </button>
        </div>

        {/* Toolbar Right Actions */}
        <div className="admin-toolbar__right" style={{ gap: 8 }}>
          <button
            className="admin-btn admin-btn--ghost"
            onClick={() => setShowSampleManager(!showSampleManager)}
            title="Manage Demonstration Sample Records"
          >
            🧪 Sample Tools
          </button>

          {canExport && (
            <button className="admin-btn admin-btn--secondary" onClick={handleExport} title="Export in bilingual CSV with KG audit columns">
              📥 Export KG CSV
            </button>
          )}

          {canEdit && (
            <button className="admin-btn admin-btn--primary" onClick={handleNew}>
              ➕ Add FPO
            </button>
          )}
        </div>
      </div>

      {/* Sample Tools Dropdown / Drawer */}
      {showSampleManager && (
        <div
          style={{
            padding: "12px 16px",
            background: "#fffbeb",
            border: "1px solid #fde68a",
            borderRadius: 8,
            marginBottom: 12,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <div>
            <strong style={{ color: "#92400e" }}>🧪 Demonstration Sample Data Management</strong>
            <p style={{ margin: 0, fontSize: 12, color: "#78350f" }}>
              Old records are retained as sample records. Official imports are kept separate and will not be overwritten.
            </p>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              className="admin-btn admin-btn--ghost"
              style={{ backgroundColor: "#fef3c7", color: "#92400e" }}
              onClick={() => {
                if (confirm("Reset demonstration sample records? Your imported official records will remain intact.")) {
                  resetSampleData()
                  setStatusNotice("Demonstration sample records reloaded.")
                  setTimeout(() => setStatusNotice(null), 3000)
                }
              }}
            >
              🔄 Reload Sample Data
            </button>
            <button
              className="admin-btn admin-btn--ghost"
              style={{ backgroundColor: "#fee2e2", color: "#b91c1c" }}
              onClick={() => {
                if (confirm("Clear all demonstration sample records from view? Official records will not be deleted.")) {
                  clearSampleData()
                  setStatusNotice("Sample records cleared.")
                  setTimeout(() => setStatusNotice(null), 3000)
                }
              }}
            >
              🗑️ Clear Sample Data
            </button>
          </div>
        </div>
      )}

      {/* Data Table */}
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th onClick={() => handleSort("fpoName")} className="admin-th--sortable">
                FPO Name & Brand <SortIcon col="fpoName" />
              </th>
              <th onClick={() => handleSort("district")} className="admin-th--sortable">
                District / Block <SortIcon col="district" />
              </th>
              <th>Village</th>
              <th>Legal Form</th>
              <th onClick={() => handleSort("registrationNumber")} className="admin-th--sortable">
                Reg No. / CIN <SortIcon col="registrationNumber" />
              </th>
              <th>Promoting Agency</th>
              <th>CEO Contact</th>
              <th onClick={() => handleSort("members")} className="admin-th--sortable">
                Members (Total / Women) <SortIcon col="members" />
              </th>
              <th>Crop Name & Products</th>
              <th>Processing</th>
              <th>Contract Farming</th>
              <th>FY3 Turnover</th>
              <th>GPS Status</th>
              <th>Record Status</th>
              <th style={{ textAlign: "center" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {paged.length === 0 ? (
              <tr>
                <td colSpan={15} className="admin-empty">
                  No FPO records match current filters
                </td>
              </tr>
            ) : (
              paged.map((record) => {
                const isProcYes = record.hasProcessingFacility === "Yes" || record.hasProcessingFacility === true
                const isPilotYes = record.willingForContractFarming === "Yes" || record.willingForContractFarming === true
                const hasValidGps = record.latitude && record.longitude && record.latitude !== 0

                return (
                  <tr key={record.id} className={record.verified ? "" : "admin-row--unverified"}>
                    {/* 1. FPO Name & Brand */}
                    <td className="admin-td--name">
                      <button
                        type="button"
                        className="admin-link-title"
                        onClick={() => setViewRecord(record)}
                        title="Click to view full 38-field details"
                      >
                        {record.fpoName}
                      </button>
                      {record.brandName && (
                        <span style={{ display: "block", fontSize: 11, color: "var(--muted)" }}>
                          🏷️ {record.brandName}
                        </span>
                      )}
                    </td>

                    {/* 2. District / Block */}
                    <td>
                      <strong>{record.district}</strong>
                      {record.block && (
                        <span style={{ display: "block", fontSize: 11, color: "var(--muted)" }}>
                          📍 {record.block}
                        </span>
                      )}
                    </td>

                    {/* 3. Village */}
                    <td>{record.village || "—"}</td>

                    {/* 4. Legal Form */}
                    <td style={{ fontSize: 12 }}>{record.legalForm || "Farmer Producer Company"}</td>

                    {/* 5. Reg No / CIN */}
                    <td className="admin-td--mono" style={{ fontSize: 11 }}>
                      {record.registrationNumber || "—"}
                    </td>

                    {/* 6. Promoting Agency */}
                    <td>
                      <span className="admin-crop-tag" style={{ backgroundColor: "#f0fdf4", color: "#166534" }}>
                        {record.promotingAgency || "NABARD"}
                      </span>
                    </td>

                    {/* 7. CEO Contact */}
                    <td>
                      <span style={{ fontWeight: 600 }}>{record.ceoName || record.officer || "—"}</span>
                      {(record.ceoContact || record.phone) && (
                        <span style={{ display: "block", fontSize: 11, fontFamily: "monospace", color: "var(--muted)" }}>
                          {record.ceoContact || record.phone}
                        </span>
                      )}
                    </td>

                    {/* 8. Members */}
                    <td>
                      <strong>{record.members?.toLocaleString() || "—"}</strong>
                      {record.womenMembers !== undefined && (
                        <span style={{ display: "block", fontSize: 11, color: "#d97706" }}>
                          👩 {record.womenMembers} ({record.members ? ((record.womenMembers / record.members) * 100).toFixed(0) : 0}%)
                        </span>
                      )}
                    </td>

                    {/* 9. Crop Name */}
                    <td>
                      <div className="admin-crops">
                        {(record.majorCrops || []).slice(0, 2).map((c) => (
                          <span key={c} className="admin-crop-tag">
                            <CropIcon crop={c} size={13} /> {c}
                          </span>
                        ))}
                        {(record.majorCrops || []).length > 2 && (
                          <span className="admin-crop-more">+{(record.majorCrops || []).length - 2}</span>
                        )}
                      </div>
                    </td>

                    {/* 10. Processing Facility */}
                    <td>
                      <span
                        className="admin-crop-tag"
                        style={{
                          backgroundColor: isProcYes ? "#e0f2fe" : "#f1f5f9",
                          color: isProcYes ? "#0369a1" : "#64748b",
                        }}
                      >
                        {isProcYes ? "✓ Yes" : "— No"}
                      </span>
                    </td>

                    {/* 11. Contract Farming */}
                    <td>
                      <span
                        className="admin-crop-tag"
                        style={{
                          backgroundColor: isPilotYes ? "#f3e8ff" : "#f1f5f9",
                          color: isPilotYes ? "#7e22ce" : "#64748b",
                        }}
                      >
                        {isPilotYes ? "✓ Willing" : "— No"}
                      </span>
                    </td>

                    {/* 12. FY3 Turnover */}
                    <td>
                      <strong style={{ fontSize: 12 }}>
                        {record.turnoverFY3 || record.turnover || "—"}
                      </strong>
                      {record.turnoverGrowthPercent && (
                        <span style={{ display: "block", fontSize: 11, color: "#16a34a" }}>
                          ▲ {record.turnoverGrowthPercent}
                        </span>
                      )}
                    </td>

                    {/* 13. GPS Status */}
                    <td>
                      <span
                        className="admin-crop-tag"
                        style={{
                          backgroundColor: hasValidGps ? "#dcfce7" : "#fee2e2",
                          color: hasValidGps ? "#166534" : "#991b1b",
                        }}
                        title={hasValidGps ? `${record.latitude}, ${record.longitude}` : "Missing coordinates"}
                      >
                        {hasValidGps ? "📍 Plotted" : "⚠️ Missing"}
                      </span>
                    </td>

                    {/* 14. Record Status: Official vs Sample */}
                    <td>
                      <span
                        className="admin-crop-tag"
                        style={{
                          backgroundColor: record.isSample ? "#fef3c7" : "#dcfce7",
                          color: record.isSample ? "#92400e" : "#166534",
                          border: `1px solid ${record.isSample ? "#fde68a" : "#bbf7d0"}`,
                          fontWeight: 600,
                        }}
                      >
                        {record.isSample ? "🧪 Sample" : "🏛️ Official"}
                      </span>
                    </td>

                    {/* 15. Actions */}
                    <td>
                      <div className="admin-actions">
                        <button
                          type="button"
                          className="admin-action-btn"
                          title="View all 38 fields"
                          onClick={() => setViewRecord(record)}
                        >
                          👁️
                        </button>

                        {canEdit && (
                          <button
                            type="button"
                            className="admin-action-btn"
                            title="Edit FPO"
                            onClick={() => handleEdit(record)}
                          >
                            ✏️
                          </button>
                        )}

                        {canVerify && (
                          <button
                            type="button"
                            className={`admin-action-btn ${record.verified ? "admin-action-btn--verify-active" : ""}`}
                            title={record.verified ? "Unverify record" : "Verify record"}
                            onClick={() => verifyFPO(record.id, !record.verified)}
                          >
                            {record.verified ? "✓" : "⏳"}
                          </button>
                        )}

                        {canDelete && (
                          <button
                            type="button"
                            className="admin-action-btn admin-action-btn--delete"
                            title="Delete FPO"
                            onClick={() => confirmDeleteSingle(record)}
                          >
                            🗑️
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="admin-pagination">
        <div className="admin-pagination__info">
          Page <strong>{page + 1}</strong> of <strong>{totalPages}</strong> ({filtered.length} total records)
        </div>
        <div className="admin-pagination__controls">
          <button
            className="admin-btn admin-btn--ghost admin-btn--sm"
            onClick={() => setPage(0)}
            disabled={page === 0}
          >
            ««
          </button>
          <button
            className="admin-btn admin-btn--ghost admin-btn--sm"
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
          >
            ‹ Prev
          </button>
          <button
            className="admin-btn admin-btn--ghost admin-btn--sm"
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            disabled={page >= totalPages - 1}
          >
            Next ›
          </button>
          <button
            className="admin-btn admin-btn--ghost admin-btn--sm"
            onClick={() => setPage(totalPages - 1)}
            disabled={page >= totalPages - 1}
          >
            »»
          </button>
        </div>
      </div>

      {/* View Details Modal */}
      <RecordDetailsModal
        isOpen={!!viewRecord}
        onClose={() => setViewRecord(null)}
        record={viewRecord}
        type="fpo"
        onEdit={() => {
          if (viewRecord) handleEdit(viewRecord)
        }}
      />

      {/* Delete Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={!!deleteTarget}
        title="Delete FPO Record"
        entityType="FPO"
        names={deleteTarget ? [deleteTarget.name] : []}
        count={1}
        onConfirm={handleExecuteDeleteSingle}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  )
}
