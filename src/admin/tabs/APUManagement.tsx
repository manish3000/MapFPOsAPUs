// ── APU Management Tab ──────────────────────────────────────────────
// Comprehensive APU administration with searchable dropdowns, tag-based crop & product pickers,
// autocomplete reuse, dynamic validation, view details modal, and individual & bulk operations.

import { useState, useMemo } from "react"
import {
  useAdminStore,
  createAPU,
  updateAPU,
  deleteAPU,
  verifyAPU,
  bulkDeleteAPUs,
  bulkVerifyAPUs,
  exportAPUsCSV,
} from "../adminStore"
import { useAuthStore, hasPermission } from "../authStore"
import { downloadCSV } from "../csvParser"
import type { APURecord, TableSort } from "../adminTypes"
import SearchableSelect from "../components/SearchableSelect"
import MultiSelectWithAdd from "../components/MultiSelectWithAdd"
import AutocompleteInput from "../components/AutocompleteInput"
import DeleteConfirmModal from "../components/DeleteConfirmModal"
import RecordDetailsModal from "../components/RecordDetailsModal"
import {
  INDIAN_STATES,
  getDistrictsForState,
  DISTRICT_COORDINATES,
  COMMON_CROPS,
  COMMON_APU_PRODUCTS,
  INDUSTRY_TYPES,
  LIFECYCLE_OPTIONS,
  AVAILABILITY_OPTIONS,
  lookupPincode,
  lookupPincodeAsync,
  type PincodeInfo,
} from "../components/geoData"

const PAGE_SIZE = 15

export default function APUManagement() {
  const { apus } = useAdminStore()
  const auth = useAuthStore()

  // Role permissions
  const canEdit = hasPermission("canEditAPUs")
  const canDelete = hasPermission("canDeleteAPUs")
  const canVerify = hasPermission("canVerifyAPUs")
  const canExport = hasPermission("canExport")
  const canViewOwnDistrictOnly = hasPermission("canViewOwnDistrictOnly")
  const requiresApproval = hasPermission("requiresApproval")
  const userDistrict = auth.currentUser?.district

  // Table view & filter states
  const [search, setSearch] = useState("")
  const [sort, setSort] = useState<TableSort>({ column: "apuName", direction: "asc" })
  const [page, setPage] = useState(0)
  const [filterDistrict, setFilterDistrict] = useState(canViewOwnDistrictOnly && userDistrict ? userDistrict : "all")
  const [filterIndustry, setFilterIndustry] = useState("all")
  const [filterVerified, setFilterVerified] = useState("all")
  const [statusNotice, setStatusNotice] = useState<string | null>(null)

  // Selection states for bulk actions
  const [selectedIds, setSelectedIds] = useState<string[]>([])

  // Modal states
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [formData, setFormData] = useState<Partial<APURecord>>({})
  const [formErrors, setFormErrors] = useState<Record<string, string>>({})
  const [customIndustry, setCustomIndustry] = useState("")

  const [viewRecord, setViewRecord] = useState<APURecord | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null)
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false)
  const [pincodeStatus, setPincodeStatus] = useState<{
    loading: boolean
    isFound: boolean
    message: string | null
  }>({ loading: false, isFound: false, message: null })

  // ── Pre-existing suggestions pool from saved records ────────────────
  const savedIndustryTypes = useMemo(() => {
    return Array.from(new Set(apus.map((a) => a.industryType).filter(Boolean)))
  }, [apus])

  const savedOfficers = useMemo(() => {
    return Array.from(new Set(apus.map((a) => a.officer).filter(Boolean))) as string[]
  }, [apus])

  const savedCrops = useMemo(() => {
    const crops = apus.flatMap((a) => a.majorCrops || [])
    return Array.from(new Set(crops))
  }, [apus])

  const savedAddresses = useMemo(() => {
    return Array.from(new Set(apus.map((a) => a.address).filter(Boolean)))
  }, [apus])

  const savedCapacities = useMemo(() => {
    return [
      "500 MT/season",
      "1,000 MT/year",
      "2,500 MT/year",
      "5,000 MT/season",
      "10,000 MT/year",
      ...Array.from(new Set(apus.map((a) => a.processingCapacity).filter(Boolean))),
    ]
  }, [apus])

  // ── Filtering & Sorting ─────────────────────────────────────────────
  const filtered = useMemo(() => {
    let result = [...apus]

    if (canViewOwnDistrictOnly && userDistrict) {
      const uDist = userDistrict.toLowerCase()
      result = result.filter(
        (a) =>
          a.district.toLowerCase().includes(uDist) ||
          uDist.includes(a.district.toLowerCase())
      )
    } else if (filterDistrict !== "all") {
      result = result.filter((a) => a.district === filterDistrict)
    }

    if (filterIndustry !== "all") {
      result = result.filter((a) => a.industryType === filterIndustry)
    }

    if (search.trim()) {
      const q = search.toLowerCase()
      result = result.filter(
        (a) =>
          a.apuName.toLowerCase().includes(q) ||
          a.district.toLowerCase().includes(q) ||
          a.state.toLowerCase().includes(q) ||
          a.pincode?.includes(q) ||
          a.industryType.toLowerCase().includes(q) ||
          a.majorCrops.some((c) => c.toLowerCase().includes(q)) ||
          a.rawMaterialRequirements.toLowerCase().includes(q)
      )
    }

    if (filterVerified !== "all") {
      result = result.filter((a) => (filterVerified === "yes" ? a.verified : !a.verified))
    }

    result.sort((a, b) => {
      const aVal = String((a as unknown as Record<string, unknown>)[sort.column] ?? "")
      const bVal = String((b as unknown as Record<string, unknown>)[sort.column] ?? "")
      const cmp = aVal.localeCompare(bVal)
      return sort.direction === "asc" ? cmp : -cmp
    })

    return result
  }, [apus, search, sort, filterDistrict, filterIndustry, filterVerified, canViewOwnDistrictOnly, userDistrict])

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE)
  const paged = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  const districts = useMemo(() => [...new Set(apus.map((a) => a.district))].sort(), [apus])
  const industryList = useMemo(() => [...new Set(apus.map((a) => a.industryType))].sort(), [apus])

  // Districts for current form state
  const availableDistrictsForForm = useMemo(() => {
    return getDistrictsForState(formData.state || "Chhattisgarh")
  }, [formData.state])

  // ── Selection Handlers ──────────────────────────────────────────────
  const allPageIds = paged.map((r) => r.id)
  const isAllPageSelected = allPageIds.length > 0 && allPageIds.every((id) => selectedIds.includes(id))

  const toggleSelectAllPage = () => {
    if (isAllPageSelected) {
      setSelectedIds(selectedIds.filter((id) => !allPageIds.includes(id)))
    } else {
      const set = new Set([...selectedIds, ...allPageIds])
      setSelectedIds(Array.from(set))
    }
  }

  const toggleSelectRow = (id: string) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter((item) => item !== id))
    } else {
      setSelectedIds([...selectedIds, id])
    }
  }

  const handleSort = (column: string) => {
    setSort((s) =>
      s.column === column
        ? { column, direction: s.direction === "asc" ? "desc" : "asc" }
        : { column, direction: "asc" }
    )
  }

  // ── Open Create / Edit Form ─────────────────────────────────────────
  const handleNew = () => {
    if (!canEdit) return
    setEditingId(null)
    setFormErrors({})
    setCustomIndustry("")
    setPincodeStatus({ loading: false, isFound: false, message: null })
    setFormData({
      state: "Chhattisgarh",
      district: canViewOwnDistrictOnly && userDistrict ? userDistrict : "Bilaspur",
      pincode: "",
      industryType: "Rice Milling & Processing",
      apuName: "",
      address: "",
      contactDetails: "+91-98",
      majorCrops: ["Paddy", "Rice"],
      rawMaterialRequirements: "Paddy (Common & Fine Variety)",
      processingCapacity: "2,500 MT/year",
      procurementQuantity: "2,000 MT",
      latitude: 22.0796,
      longitude: 82.1391,
      verified: requiresApproval ? false : true,
      healthScore: 78,
      lifecycle: "Active",
      availability: "Available",
      turnover: "₹1.5 - ₹3.0 Cr",
    })
    setShowForm(true)
  }

  const handleEdit = (record: APURecord) => {
    if (!canEdit) return
    setEditingId(record.id)
    setFormErrors({})

    const isCustomInd = !INDUSTRY_TYPES.includes(record.industryType)
    setCustomIndustry(isCustomInd ? record.industryType : "")

    if (record.pincode) {
      setPincodeStatus({
        loading: false,
        isFound: true,
        message: `📍 Pinned to PIN ${record.pincode} (${record.latitude.toFixed(4)}°N, ${record.longitude.toFixed(4)}°E)`,
      })
    } else {
      setPincodeStatus({ loading: false, isFound: false, message: null })
    }

    setFormData({
      ...record,
      industryType: isCustomInd ? "Other" : record.industryType,
    })
    setShowForm(true)
  }

  // ── Postal PIN Code Geocoding & Auto-Pin Handler ────────────────────
  const handlePincodeChange = async (raw: string) => {
    const cleaned = raw.replace(/\D/g, "").slice(0, 6)
    setFormData((d) => ({ ...d, pincode: cleaned }))

    if (cleaned.length === 6) {
      setPincodeStatus({ loading: true, isFound: false, message: "Looking up postal coordinates..." })
      const info = await lookupPincodeAsync(cleaned)
      if (info) {
        setFormData((d) => ({
          ...d,
          pincode: cleaned,
          state: info.state,
          district: info.district,
          latitude: info.lat,
          longitude: info.lng,
          address: d.address || `${info.area}, ${info.district}`,
        }))
        if (formErrors.state) setFormErrors((p) => ({ ...p, state: "" }))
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
          message: "PIN code not in local directory. Coordinates can be fine-tuned manually.",
        })
      }
    } else {
      setPincodeStatus({ loading: false, isFound: false, message: null })
    }
  }

  // ── District Change: Auto-populate Geo Coordinates ──────────────────
  const handleDistrictChange = (dist: string) => {
    const coords = DISTRICT_COORDINATES[dist]
    setFormData((d) => ({
      ...d,
      district: dist,
      latitude: coords ? coords.lat : d.latitude || 22.08,
      longitude: coords ? coords.lng : d.longitude || 82.14,
    }))
    if (formErrors.district) {
      setFormErrors((prev) => ({ ...prev, district: "" }))
    }
  }

  // ── Validation & Save Handler ───────────────────────────────────────
  const validateForm = (): boolean => {
    const errors: Record<string, string> = {}

    if (!formData.apuName?.trim()) {
      errors.apuName = "APU Name is required."
    } else if (formData.apuName.trim().length < 3) {
      errors.apuName = "APU Name must be at least 3 characters."
    }

    if (!formData.state?.trim()) {
      errors.state = "State is required."
    }

    if (!formData.district?.trim()) {
      errors.district = "District is required."
    }

    // Duplicate check
    const duplicate = apus.find(
      (a) =>
        a.id !== editingId &&
        a.apuName.trim().toLowerCase() === formData.apuName?.trim().toLowerCase() &&
        a.district.trim().toLowerCase() === formData.district?.trim().toLowerCase()
    )
    if (duplicate) {
      errors.apuName = `An APU named "${formData.apuName}" already exists in ${formData.district}.`
    }

    // Coordinates validation
    if (formData.latitude === undefined || isNaN(formData.latitude)) {
      errors.latitude = "Valid latitude is required."
    } else if (formData.latitude < -90 || formData.latitude > 90) {
      errors.latitude = "Latitude must be between -90 and 90."
    }

    if (formData.longitude === undefined || isNaN(formData.longitude)) {
      errors.longitude = "Valid longitude is required."
    } else if (formData.longitude < -180 || formData.longitude > 180) {
      errors.longitude = "Longitude must be between -180 and 180."
    }

    // Crops validation
    if (!formData.majorCrops || formData.majorCrops.length === 0) {
      errors.majorCrops = "Select or add at least one crop / commodity."
    }

    // Contact details / phone validation
    const contact = formData.contactDetails || formData.phone || ""
    if (contact.trim()) {
      const cleanContact = contact.replace(/[\s\-\+]/g, "")
      const isEmail = contact.includes("@") && contact.includes(".")
      const isDigits = /^\d{7,14}$/.test(cleanContact)
      if (!isEmail && !isDigits) {
        errors.contactDetails = "Enter a valid phone number or email address."
      }
    }

    setFormErrors(errors)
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

    const finalIndustry =
      formData.industryType === "Other" && customIndustry.trim()
        ? customIndustry.trim()
        : formData.industryType || "Agro Processing (General)"

    const payload: Partial<APURecord> = {
      ...formData,
      industryType: finalIndustry,
      rawMaterialRequirements: formData.rawMaterialRequirements || (formData.majorCrops || []).join(", "),
      processingCapacity: formData.processingCapacity || "1,000 MT/year",
      procurementQuantity: formData.procurementQuantity || "800 MT",
      phone: formData.phone || formData.contactDetails,
    }

    if (canViewOwnDistrictOnly && userDistrict) {
      payload.district = userDistrict
    }

    if (requiresApproval) {
      payload.verified = false
    }

    if (editingId) {
      updateAPU(editingId, payload)
      setStatusNotice(
        requiresApproval
          ? "APU record updated and submitted to Pending queue for Admin verification."
          : `APU "${payload.apuName}" updated successfully.`
      )
    } else {
      createAPU(payload as Omit<APURecord, "id" | "createdAt" | "updatedAt" | "createdBy">)
      setStatusNotice(
        requiresApproval
          ? "New APU created and submitted to Pending queue for Admin verification."
          : `New APU "${payload.apuName}" added to dashboard and map.`
      )
    }

    setShowForm(false)
    setFormData({})
    setEditingId(null)
    setTimeout(() => setStatusNotice(null), 4000)
  }

  // ── Single & Bulk Delete ────────────────────────────────────────────
  const confirmDeleteSingle = (record: APURecord) => {
    if (!canDelete) return
    setDeleteTarget({ id: record.id, name: record.apuName })
  }

  const handleExecuteDeleteSingle = () => {
    if (!deleteTarget) return
    deleteAPU(deleteTarget.id)
    setSelectedIds((prev) => prev.filter((id) => id !== deleteTarget.id))
    setStatusNotice(`APU "${deleteTarget.name}" deleted successfully.`)
    setDeleteTarget(null)
    setTimeout(() => setStatusNotice(null), 3000)
  }

  const handleExecuteBulkDelete = () => {
    if (selectedIds.length === 0) return
    const count = bulkDeleteAPUs(selectedIds)
    setStatusNotice(`Bulk deleted ${count} APU records.`)
    setSelectedIds([])
    setShowBulkDeleteConfirm(false)
    setTimeout(() => setStatusNotice(null), 3500)
  }

  const handleBulkVerify = (verified: boolean) => {
    if (selectedIds.length === 0 || !canVerify) return
    const count = bulkVerifyAPUs(selectedIds, verified)
    setStatusNotice(`Bulk ${verified ? "verified" : "marked pending"} ${count} APU records.`)
    setSelectedIds([])
    setTimeout(() => setStatusNotice(null), 3500)
  }

  const handleExport = () => {
    if (!canExport) return
    const csv = exportAPUsCSV()
    downloadCSV(csv, `apu-records-${new Date().toISOString().slice(0, 10)}.csv`)
  }

  const SortIcon = ({ col }: { col: string }) => (
    <span className="admin-sort-icon">
      {sort.column === col ? (sort.direction === "asc" ? "↑" : "↓") : "↕"}
    </span>
  )

  // ── FORM MODAL VIEW ─────────────────────────────────────────────────
  if (showForm) {
    return (
      <div className="admin-form-container">
        <div className="admin-form-header">
          <div>
            <h2>{editingId ? "Edit APU Record" : "Add New Agro Processing Unit (APU)"}</h2>
            <p className="admin-form-subtitle">
              All entries are saved directly to the database and update the live map, KPIs, and Smart Matchmaker.
            </p>
          </div>
          <button className="admin-btn admin-btn--ghost" onClick={() => setShowForm(false)}>
            ✕ Cancel
          </button>
        </div>

        <div className="admin-form-grid">
          {/* Section A: Basic Identification & Industry */}
          <div className="admin-field-group admin-field--full">
            <h3 className="admin-field-group__title">🏭 Processing Plant Identification</h3>
            <div className="admin-field-group__grid">
              <div className="admin-field">
                <label className="admin-field__label">
                  APU Name <span className="admin-field__required">*</span>
                </label>
                <input
                  value={formData.apuName || ""}
                  onChange={(e) => {
                    setFormData((d) => ({ ...d, apuName: e.target.value }))
                    if (formErrors.apuName) setFormErrors((p) => ({ ...p, apuName: "" }))
                  }}
                  placeholder="e.g. Bilaspur Modern Agro Processing Unit"
                  className={`admin-input ${formErrors.apuName ? "admin-input--error" : ""}`}
                />
                {formErrors.apuName && <span className="admin-field__error">{formErrors.apuName}</span>}
              </div>

              <SearchableSelect
                label="Industry Type"
                value={formData.industryType || "Rice Milling & Processing"}
                options={Array.from(new Set([...INDUSTRY_TYPES, ...savedIndustryTypes]))}
                onChange={(val) => setFormData((d) => ({ ...d, industryType: val }))}
                allowCustom
                placeholder="Select or search Industry..."
                hint="e.g. Rice Milling, Oil Extraction, Spice Grinding, Cold Chain"
              />

              {formData.industryType === "Other" && (
                <div className="admin-field">
                  <label className="admin-field__label">Specify Custom Industry Type *</label>
                  <input
                    value={customIndustry}
                    onChange={(e) => setCustomIndustry(e.target.value)}
                    placeholder="Enter industry specialization..."
                    className="admin-input"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Section B: Geographical Location */}
          <div className="admin-field-group admin-field--full">
            <h3 className="admin-field-group__title">📍 State, District & Postal Location</h3>
            <div className="admin-field-group__grid">
              {/* Postal PIN Code with Auto-Pinning */}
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
                    placeholder="e.g. 495001 or 492001"
                    className={`admin-input ${pincodeStatus.isFound ? "admin-input--success" : ""}`}
                  />
                  {pincodeStatus.loading && <span className="pincode-spinner">⏳ Resolving...</span>}
                </div>
                {pincodeStatus.message ? (
                  <span className={`admin-field__hint ${pincodeStatus.isFound ? "admin-field__hint--success" : ""}`}>
                    {pincodeStatus.message}
                  </span>
                ) : (
                  <small className="admin-field__hint">Enter 6-digit PIN code to auto-resolve District & GPS pin</small>
                )}
              </div>

              <SearchableSelect
                label="State"
                value={formData.state || "Chhattisgarh"}
                options={INDIAN_STATES}
                onChange={(val) => {
                  setFormData((d) => ({ ...d, state: val, district: "" }))
                }}
                required
                placeholder="Select State"
                error={formErrors.state}
              />

              <SearchableSelect
                label="District"
                value={formData.district || ""}
                options={availableDistrictsForForm}
                onChange={handleDistrictChange}
                required
                placeholder="Search & select district..."
                error={formErrors.district}
                hint="Auto-filled from PIN code or district centroid"
                disabled={canViewOwnDistrictOnly && !!userDistrict}
              />

              <div className="admin-field">
                <label className="admin-field__label">
                  Latitude <span className="admin-field__required">*</span>
                </label>
                <input
                  type="number"
                  step="0.0001"
                  value={formData.latitude ?? ""}
                  onChange={(e) => {
                    setFormData((d) => ({ ...d, latitude: parseFloat(e.target.value) || 0 }))
                    if (formErrors.latitude) setFormErrors((p) => ({ ...p, latitude: "" }))
                  }}
                  placeholder="e.g. 22.0796"
                  className={`admin-input ${formErrors.latitude ? "admin-input--error" : ""}`}
                />
                {formErrors.latitude && <span className="admin-field__error">{formErrors.latitude}</span>}
                <small className="admin-field__hint">Auto-filled from district centroid</small>
              </div>

              <div className="admin-field">
                <label className="admin-field__label">
                  Longitude <span className="admin-field__required">*</span>
                </label>
                <input
                  type="number"
                  step="0.0001"
                  value={formData.longitude ?? ""}
                  onChange={(e) => {
                    setFormData((d) => ({ ...d, longitude: parseFloat(e.target.value) || 0 }))
                    if (formErrors.longitude) setFormErrors((p) => ({ ...p, longitude: "" }))
                  }}
                  placeholder="e.g. 82.1391"
                  className={`admin-input ${formErrors.longitude ? "admin-input--error" : ""}`}
                />
                {formErrors.longitude && <span className="admin-field__error">{formErrors.longitude}</span>}
              </div>

              <div className="admin-field admin-field--full">
                <AutocompleteInput
                  label="Factory / Plant Address"
                  value={formData.address || ""}
                  onChange={(val) => setFormData((d) => ({ ...d, address: val }))}
                  suggestions={savedAddresses}
                  placeholder="Industrial Area, Sector, Plot No, Highway..."
                />
              </div>
            </div>
          </div>

          {/* Section C: Raw Materials & Crops (Multiple with Add Another) */}
          <div className="admin-field-group admin-field--full">
            <h3 className="admin-field-group__title">🌾 Major Crops & Raw Materials Required</h3>
            <MultiSelectWithAdd
              label="Major Crops Procured & Processed"
              selected={formData.majorCrops || []}
              options={COMMON_CROPS}
              previousSuggestions={savedCrops}
              onChange={(crops) => {
                setFormData((d) => ({
                  ...d,
                  majorCrops: crops,
                  rawMaterialRequirements: crops.join(", "),
                }))
                if (formErrors.majorCrops) setFormErrors((p) => ({ ...p, majorCrops: "" }))
              }}
              required
              placeholder="Select crops required by plant or click '+ Add another' to add a custom crop..."
              addPromptText="Type raw crop material..."
              error={formErrors.majorCrops}
              hint="Smart Matchmaker pairs this APU with FPOs growing these exact crops."
            />

            <div className="admin-field" style={{ marginTop: 12 }}>
              <label className="admin-field__label">Raw Material Specifications</label>
              <input
                value={formData.rawMaterialRequirements || ""}
                onChange={(e) => setFormData((d) => ({ ...d, rawMaterialRequirements: e.target.value }))}
                placeholder="e.g. Moisture < 12%, Non-GMO, Organic Certified..."
                className="admin-input"
              />
            </div>
          </div>

          {/* Section D: Processing Capacity & Output */}
          <div className="admin-field-group admin-field--full">
            <h3 className="admin-field-group__title">⚙️ Processing Capacity & Output</h3>
            <div className="admin-field-group__grid">
              <AutocompleteInput
                label="Annual / Seasonal Processing Capacity"
                value={formData.processingCapacity || ""}
                onChange={(val) => setFormData((d) => ({ ...d, processingCapacity: val }))}
                suggestions={savedCapacities}
                placeholder="e.g. 2,500 MT/year or 500 MT/season"
                hint="Used to calculate procurement demand for matching FPOs"
              />

              <div className="admin-field">
                <label className="admin-field__label">Procurement Target Quantity</label>
                <input
                  value={formData.procurementQuantity || ""}
                  onChange={(e) => setFormData((d) => ({ ...d, procurementQuantity: e.target.value }))}
                  placeholder="e.g. 2,000 MT"
                  className="admin-input"
                />
              </div>

              <div className="admin-field">
                <label className="admin-field__label">Annual Plant Turnover</label>
                <input
                  value={formData.turnover || ""}
                  onChange={(e) => setFormData((d) => ({ ...d, turnover: e.target.value }))}
                  placeholder="e.g. ₹2.5 - ₹5.0 Cr"
                  className="admin-input"
                />
              </div>

              <SearchableSelect
                label="Lifecycle Status"
                value={formData.lifecycle || "Active"}
                options={LIFECYCLE_OPTIONS}
                onChange={(val) => setFormData((d) => ({ ...d, lifecycle: val }))}
              />

              <SearchableSelect
                label="Procurement Availability"
                value={formData.availability || "Available"}
                options={AVAILABILITY_OPTIONS}
                onChange={(val) => setFormData((d) => ({ ...d, availability: val }))}
              />

              <div className="admin-field">
                <label className="admin-field__label">Health Score (0 - 100)</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={formData.healthScore ?? 75}
                  onChange={(e) =>
                    setFormData((d) => ({ ...d, healthScore: Math.min(100, Math.max(0, parseInt(e.target.value) || 0)) }))
                  }
                  className="admin-input"
                />
              </div>
            </div>
          </div>

          {/* Section E: Plant Contacts & Verification */}
          <div className="admin-field-group admin-field--full">
            <h3 className="admin-field-group__title">👤 Plant Manager & Contact</h3>
            <div className="admin-field-group__grid">
              <AutocompleteInput
                label="Plant Manager / Nodal Contact Person"
                value={formData.officer || ""}
                onChange={(val) => setFormData((d) => ({ ...d, officer: val }))}
                suggestions={savedOfficers}
                placeholder="Manager full name"
              />

              <div className="admin-field">
                <label className="admin-field__label">Contact Phone / Email</label>
                <input
                  value={formData.contactDetails || formData.phone || ""}
                  onChange={(e) => {
                    setFormData((d) => ({ ...d, contactDetails: e.target.value, phone: e.target.value }))
                    if (formErrors.contactDetails) setFormErrors((p) => ({ ...p, contactDetails: "" }))
                  }}
                  placeholder="+91-XXXXX-XXXXX or manager@plant.com"
                  className={`admin-input ${formErrors.contactDetails ? "admin-input--error" : ""}`}
                />
                {formErrors.contactDetails && (
                  <span className="admin-field__error">{formErrors.contactDetails}</span>
                )}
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
                    <strong>Government-Verified APU Unit</strong>
                    {requiresApproval && <small style={{ display: "block", color: "var(--muted)" }}>Requires Admin Approval</small>}
                  </span>
                </label>
              </div>
            </div>
          </div>
        </div>

        <div className="admin-form-actions">
          <button className="admin-btn admin-btn--ghost" onClick={() => setShowForm(false)}>
            Cancel
          </button>
          <button className="admin-btn admin-btn--primary" onClick={handleSave}>
            {editingId ? "💾 Save Changes" : "➕ Create APU Record"}
          </button>
        </div>
      </div>
    )
  }

  // ── TABLE LIST VIEW ─────────────────────────────────────────────────
  return (
    <div className="admin-tab-content">
      {statusNotice && <div className="admin-alert admin-alert--success">{statusNotice}</div>}

      {/* Toolbar */}
      <div className="admin-toolbar">
        <div className="admin-toolbar__left">
          <div className="admin-search-wrap">
            <span className="admin-search-icon">🔍</span>
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(0)
              }}
              placeholder="Search APU name, district, crop, industry..."
              className="admin-search-input"
            />
            {search && (
              <button className="admin-search-clear" onClick={() => setSearch("")}>
                ✕
              </button>
            )}
          </div>

          {!canViewOwnDistrictOnly && (
            <select
              value={filterDistrict}
              onChange={(e) => {
                setFilterDistrict(e.target.value)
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

          <select
            value={filterIndustry}
            onChange={(e) => {
              setFilterIndustry(e.target.value)
              setPage(0)
            }}
            className="admin-filter-select"
          >
            <option value="all">All Industries ({industryList.length})</option>
            {industryList.map((ind) => (
              <option key={ind} value={ind}>
                {ind}
              </option>
            ))}
          </select>

          <select
            value={filterVerified}
            onChange={(e) => {
              setFilterVerified(e.target.value)
              setPage(0)
            }}
            className="admin-filter-select"
          >
            <option value="all">All Status</option>
            <option value="yes">✓ Verified Only</option>
            <option value="no">⏳ Pending Only</option>
          </select>
        </div>

        <div className="admin-toolbar__right">
          {canExport && (
            <button className="admin-btn admin-btn--secondary" onClick={handleExport}>
              📥 Export CSV
            </button>
          )}
          {canEdit && (
            <button className="admin-btn admin-btn--primary" onClick={handleNew}>
              ➕ Add APU
            </button>
          )}
        </div>
      </div>

      {/* Sticky Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="admin-bulk-bar">
          <div className="admin-bulk-bar__info">
            <span className="admin-bulk-badge">{selectedIds.length}</span>
            <span>APU record{selectedIds.length > 1 ? "s" : ""} selected</span>
          </div>

          <div className="admin-bulk-bar__actions">
            {canVerify && (
              <>
                <button
                  type="button"
                  className="admin-btn admin-btn--sm admin-btn--secondary"
                  onClick={() => handleBulkVerify(true)}
                >
                  ✓ Verify Selected
                </button>
                <button
                  type="button"
                  className="admin-btn admin-btn--sm admin-btn--ghost"
                  onClick={() => handleBulkVerify(false)}
                >
                  ⏳ Set as Pending
                </button>
              </>
            )}

            {canDelete && (
              <button
                type="button"
                className="admin-btn admin-btn--sm admin-btn--danger"
                onClick={() => setShowBulkDeleteConfirm(true)}
              >
                🗑️ Delete Selected ({selectedIds.length})
              </button>
            )}

            <button
              type="button"
              className="admin-btn admin-btn--sm admin-btn--ghost"
              onClick={() => setSelectedIds([])}
            >
              ✕ Deselect
            </button>
          </div>
        </div>
      )}

      {/* Results info */}
      <div className="admin-results-info">
        Showing <strong>{paged.length}</strong> of <strong>{filtered.length}</strong> APU records
        {search && (
          <>
            {" "}for "<em>{search}</em>"
          </>
        )}
      </div>

      {/* Data Table */}
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th style={{ width: 40, textAlign: "center" }}>
                <input
                  type="checkbox"
                  checked={isAllPageSelected}
                  onChange={toggleSelectAllPage}
                  title="Select all records on this page"
                />
              </th>
              <th onClick={() => handleSort("apuName")} className="admin-th--sortable">
                APU Name <SortIcon col="apuName" />
              </th>
              <th onClick={() => handleSort("state")} className="admin-th--sortable">
                State <SortIcon col="state" />
              </th>
              <th onClick={() => handleSort("district")} className="admin-th--sortable">
                District <SortIcon col="district" />
              </th>
              <th>Industry Type</th>
              <th>Major Crops</th>
              <th onClick={() => handleSort("processingCapacity")} className="admin-th--sortable">
                Capacity <SortIcon col="processingCapacity" />
              </th>
              <th onClick={() => handleSort("healthScore")} className="admin-th--sortable">
                Score <SortIcon col="healthScore" />
              </th>
              <th>Verified</th>
              <th style={{ textAlign: "center" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {paged.length === 0 ? (
              <tr>
                <td colSpan={10} className="admin-empty">
                  No APU records found
                </td>
              </tr>
            ) : (
              paged.map((record) => {
                const isSelected = selectedIds.includes(record.id)
                return (
                  <tr
                    key={record.id}
                    className={`${record.verified ? "" : "admin-row--unverified"} ${
                      isSelected ? "admin-row--selected" : ""
                    }`}
                  >
                    <td style={{ textAlign: "center" }}>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectRow(record.id)}
                      />
                    </td>
                    <td className="admin-td--name">
                      <button
                        type="button"
                        className="admin-link-title"
                        onClick={() => setViewRecord(record)}
                        title="Click to view full record details"
                      >
                        {record.apuName}
                      </button>
                    </td>
                    <td>{record.state}</td>
                    <td>
                      <strong>{record.district}</strong>
                      {record.pincode && (
                        <span className="admin-pin-badge" title={`Postal PIN: ${record.pincode}`}>
                          PIN {record.pincode}
                        </span>
                      )}
                    </td>
                    <td>
                      <span className="admin-industry-badge">{record.industryType}</span>
                    </td>
                    <td>
                      <div className="admin-crops">
                        {record.majorCrops && record.majorCrops.slice(0, 3).map((c) => (
                          <span key={c} className="admin-crop-tag admin-crop-tag--apu">
                            {c}
                          </span>
                        ))}
                        {record.majorCrops && record.majorCrops.length > 3 && (
                          <span className="admin-crop-more">+{record.majorCrops.length - 3}</span>
                        )}
                      </div>
                    </td>
                    <td className="admin-td--mono">{record.processingCapacity}</td>
                    <td>
                      <span
                        className={`admin-score ${
                          (record.healthScore || 0) >= 80
                            ? "admin-score--high"
                            : (record.healthScore || 0) >= 60
                            ? "admin-score--mid"
                            : "admin-score--low"
                        }`}
                      >
                        {record.healthScore || "–"}
                      </span>
                    </td>
                    <td>
                      {canVerify ? (
                        <button
                          className={`admin-verify-btn ${
                            record.verified ? "admin-verify-btn--yes" : "admin-verify-btn--no"
                          }`}
                          onClick={() => verifyAPU(record.id, !record.verified)}
                          title={record.verified ? "Click to set unverified" : "Click to verify record"}
                        >
                          {record.verified ? "✓ Verified" : "⏳ Pending"}
                        </button>
                      ) : (
                        <span
                          className={`admin-verify-btn ${
                            record.verified ? "admin-verify-btn--yes" : "admin-verify-btn--no"
                          }`}
                          style={{ cursor: "default", opacity: 0.85 }}
                        >
                          {record.verified ? "✓ Verified" : "⏳ Pending"}
                        </span>
                      )}
                    </td>
                    <td>
                      <div className="admin-actions">
                        <button
                          className="admin-action-btn admin-action-btn--view"
                          onClick={() => setViewRecord(record)}
                          title="View Details"
                        >
                          👁️
                        </button>
                        {canEdit && (
                          <button
                            className="admin-action-btn admin-action-btn--edit"
                            onClick={() => handleEdit(record)}
                            title="Edit Record"
                          >
                            ✏️
                          </button>
                        )}
                        {canDelete && (
                          <button
                            className="admin-action-btn admin-action-btn--delete"
                            onClick={() => confirmDeleteSingle(record)}
                            title="Delete Record"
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
      {totalPages > 1 && (
        <div className="admin-pagination">
          <button className="admin-page-btn" disabled={page === 0} onClick={() => setPage(0)}>
            «
          </button>
          <button className="admin-page-btn" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            ‹
          </button>
          <span className="admin-page-info">
            Page {page + 1} of {totalPages}
          </span>
          <button
            className="admin-page-btn"
            disabled={page >= totalPages - 1}
            onClick={() => setPage((p) => p + 1)}
          >
            ›
          </button>
          <button
            className="admin-page-btn"
            disabled={page >= totalPages - 1}
            onClick={() => setPage(totalPages - 1)}
          >
            »
          </button>
        </div>
      )}

      {/* Record Details Modal */}
      <RecordDetailsModal
        isOpen={!!viewRecord}
        record={viewRecord}
        type="apu"
        onClose={() => setViewRecord(null)}
        onEdit={() => {
          if (viewRecord) handleEdit(viewRecord)
        }}
      />

      {/* Single Delete Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={!!deleteTarget}
        title="Confirm APU Deletion"
        entityType="APU"
        names={deleteTarget ? [deleteTarget.name] : []}
        count={1}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleExecuteDeleteSingle}
      />

      {/* Bulk Delete Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={showBulkDeleteConfirm}
        title="Confirm Bulk APU Deletion"
        entityType="APU"
        count={selectedIds.length}
        names={apus.filter((a) => selectedIds.includes(a.id)).map((a) => a.apuName)}
        onClose={() => setShowBulkDeleteConfirm(false)}
        onConfirm={handleExecuteBulkDelete}
      />
    </div>
  )
}
