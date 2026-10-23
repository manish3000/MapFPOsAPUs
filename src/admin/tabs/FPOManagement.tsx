// ── FPO Management Tab ──────────────────────────────────────────────
// Comprehensive FPO administration with searchable dropdowns, tag-based crop picker,
// autocomplete reuse, dynamic validation, view details modal, and individual & bulk operations.

import { useState, useMemo } from "react"
import {
  useAdminStore,
  createFPO,
  updateFPO,
  deleteFPO,
  verifyFPO,
  bulkDeleteFPOs,
  bulkVerifyFPOs,
  exportFPOsCSV,
} from "../adminStore"
import { useAuthStore, hasPermission } from "../authStore"
import { downloadCSV } from "../csvParser"
import type { FPORecord, TableSort } from "../adminTypes"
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
  FPO_LEGAL_FORMS,
  RESOURCE_INSTITUTIONS,
  PROGRAMME_NAMES,
  LIFECYCLE_OPTIONS,
  AVAILABILITY_OPTIONS,
  lookupPincode,
  lookupPincodeAsync,
  type PincodeInfo,
} from "../components/geoData"

const PAGE_SIZE = 15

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

  // Table view & filter states
  const [search, setSearch] = useState("")
  const [sort, setSort] = useState<TableSort>({ column: "fpoName", direction: "asc" })
  const [page, setPage] = useState(0)
  const [filterDistrict, setFilterDistrict] = useState(canViewOwnDistrictOnly && userDistrict ? userDistrict : "all")
  const [filterVerified, setFilterVerified] = useState("all")
  const [statusNotice, setStatusNotice] = useState<string | null>(null)

  // Selection states for bulk actions
  const [selectedIds, setSelectedIds] = useState<string[]>([])

  // Modal states
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [formData, setFormData] = useState<Partial<FPORecord>>({})
  const [formErrors, setFormErrors] = useState<Record<string, string>>({})
  const [customLegalForm, setCustomLegalForm] = useState("")
  const [customRI, setCustomRI] = useState("")
  const [customProgramme, setCustomProgramme] = useState("")

  const [viewRecord, setViewRecord] = useState<FPORecord | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null)
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false)
  const [pincodeStatus, setPincodeStatus] = useState<{
    loading: boolean
    isFound: boolean
    message: string | null
  }>({ loading: false, isFound: false, message: null })

  // ── Pre-existing suggestions pool from saved records ────────────────
  const savedResourceInstitutions = useMemo(() => {
    return Array.from(new Set(fpos.map((f) => f.resourceInstitution).filter(Boolean)))
  }, [fpos])

  const savedProgrammes = useMemo(() => {
    return Array.from(new Set(fpos.map((f) => f.programmeName).filter(Boolean)))
  }, [fpos])

  const savedOfficers = useMemo(() => {
    return Array.from(new Set(fpos.map((f) => f.officer).filter(Boolean))) as string[]
  }, [fpos])

  const savedCrops = useMemo(() => {
    const crops = fpos.flatMap((f) => f.majorCrops || [])
    return Array.from(new Set(crops))
  }, [fpos])

  const savedAddresses = useMemo(() => {
    return Array.from(new Set(fpos.map((f) => f.fpoAddress).filter(Boolean)))
  }, [fpos])

  // ── Filtering & Sorting ─────────────────────────────────────────────
  const filtered = useMemo(() => {
    let result = [...fpos]

    if (canViewOwnDistrictOnly && userDistrict) {
      const uDist = userDistrict.toLowerCase()
      result = result.filter(
        (f) =>
          f.district.toLowerCase().includes(uDist) ||
          uDist.includes(f.district.toLowerCase())
      )
    } else if (filterDistrict !== "all") {
      result = result.filter((f) => f.district === filterDistrict)
    }

    if (search.trim()) {
      const q = search.toLowerCase()
      result = result.filter(
        (f) =>
          f.fpoName.toLowerCase().includes(q) ||
          f.district.toLowerCase().includes(q) ||
          f.stateName.toLowerCase().includes(q) ||
          f.pincode?.includes(q) ||
          f.registrationNumber?.toLowerCase().includes(q) ||
          f.resourceInstitution?.toLowerCase().includes(q) ||
          f.majorCrops.some((c) => c.toLowerCase().includes(q))
      )
    }

    if (filterVerified !== "all") {
      result = result.filter((f) => (filterVerified === "yes" ? f.verified : !f.verified))
    }

    result.sort((a, b) => {
      const aVal = String((a as unknown as Record<string, unknown>)[sort.column] ?? "")
      const bVal = String((b as unknown as Record<string, unknown>)[sort.column] ?? "")
      const cmp = aVal.localeCompare(bVal)
      return sort.direction === "asc" ? cmp : -cmp
    })

    return result
  }, [fpos, search, sort, filterDistrict, filterVerified, canViewOwnDistrictOnly, userDistrict])

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE)
  const paged = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  const districts = useMemo(() => [...new Set(fpos.map((f) => f.district))].sort(), [fpos])

  // Districts for current form state
  const availableDistrictsForForm = useMemo(() => {
    return getDistrictsForState(formData.stateName || "Chhattisgarh")
  }, [formData.stateName])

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
    setCustomLegalForm("")
    setCustomRI("")
    setCustomProgramme("")
    setPincodeStatus({ loading: false, isFound: false, message: null })
    setFormData({
      stateName: "Chhattisgarh",
      district: canViewOwnDistrictOnly && userDistrict ? userDistrict : "Raipur (State Capital)",
      pincode: "",
      programmeName: "Central Sector Scheme (CSS 10,000 FPOs)",
      resourceInstitution: "NABARD",
      fpoName: "",
      legalForm: "Farmer Producer Company",
      registrationNumber: `CG/FPO/${String(Math.floor(Math.random() * 899 + 100))}`,
      registrationDate: new Date().toISOString().slice(0, 10),
      fpoAddress: "",
      contactDetails: "+91-98",
      majorCrops: ["Paddy", "Wheat"],
      latitude: 21.2514,
      longitude: 81.6296,
      verified: requiresApproval ? false : true,
      healthScore: 75,
      lifecycle: "Active",
      availability: "Available",
      turnover: "₹50 - ₹100 Lakh",
      members: 1000,
    })
    setShowForm(true)
  }

  const handleEdit = (record: FPORecord) => {
    if (!canEdit) return
    setEditingId(record.id)
    setFormErrors({})

    const isCustomLF = !FPO_LEGAL_FORMS.includes(record.legalForm)
    const isCustomRI = !RESOURCE_INSTITUTIONS.includes(record.resourceInstitution)
    const isCustomProg = !PROGRAMME_NAMES.includes(record.programmeName)

    setCustomLegalForm(isCustomLF ? record.legalForm : "")
    setCustomRI(isCustomRI ? record.resourceInstitution : "")
    setCustomProgramme(isCustomProg ? record.programmeName : "")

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
      legalForm: isCustomLF ? "Other" : record.legalForm,
      resourceInstitution: isCustomRI ? "Other" : record.resourceInstitution,
      programmeName: isCustomProg ? "Other" : record.programmeName,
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
          stateName: info.state,
          district: info.district,
          latitude: info.lat,
          longitude: info.lng,
          fpoAddress: d.fpoAddress || `${info.area}, ${info.district}`,
        }))
        if (formErrors.stateName) setFormErrors((p) => ({ ...p, stateName: "" }))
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
      latitude: coords ? coords.lat : d.latitude || 21.25,
      longitude: coords ? coords.lng : d.longitude || 81.63,
    }))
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

    if (!formData.stateName?.trim()) {
      errors.stateName = "State is required."
    }

    if (!formData.district?.trim()) {
      errors.district = "District is required."
    }

    // Duplicate Name check in same district (ignoring current record if editing)
    const duplicateName = fpos.find(
      (f) =>
        f.id !== editingId &&
        f.fpoName.trim().toLowerCase() === formData.fpoName?.trim().toLowerCase() &&
        f.district.trim().toLowerCase() === formData.district?.trim().toLowerCase()
    )
    if (duplicateName) {
      errors.fpoName = `An FPO named "${formData.fpoName}" already exists in ${formData.district}.`
    }

    // Duplicate Registration Number check
    if (formData.registrationNumber?.trim()) {
      const duplicateReg = fpos.find(
        (f) =>
          f.id !== editingId &&
          f.registrationNumber.trim().toLowerCase() === formData.registrationNumber?.trim().toLowerCase()
      )
      if (duplicateReg) {
        errors.registrationNumber = `Registration number "${formData.registrationNumber}" is already registered to "${duplicateReg.fpoName}".`
      }
    }

    // Latitude & Longitude validation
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
      errors.majorCrops = "Select or add at least one major crop."
    }

    // Contact details / phone validation
    const contact = formData.contactDetails || formData.phone || ""
    if (contact.trim()) {
      const cleanContact = contact.replace(/[\s\-\+]/g, "")
      // Check if it's email or reasonable phone digits
      const isEmail = contact.includes("@") && contact.includes(".")
      const isDigits = /^\d{7,14}$/.test(cleanContact)
      if (!isEmail && !isDigits) {
        errors.contactDetails = "Enter a valid phone number (e.g. +91-98765-43210) or email address."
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

    // Finalize custom legal form, RI, programme values
    const finalLegalForm =
      formData.legalForm === "Other" && customLegalForm.trim()
        ? customLegalForm.trim()
        : formData.legalForm || "Farmer Producer Company"

    const finalRI =
      formData.resourceInstitution === "Other" && customRI.trim()
        ? customRI.trim()
        : formData.resourceInstitution || "NABARD"

    const finalProg =
      formData.programmeName === "Other" && customProgramme.trim()
        ? customProgramme.trim()
        : formData.programmeName || "Central Sector Scheme (CSS 10,000 FPOs)"

    const payload: Partial<FPORecord> = {
      ...formData,
      legalForm: finalLegalForm,
      resourceInstitution: finalRI,
      programmeName: finalProg,
      phone: formData.phone || formData.contactDetails,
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
          ? "Record updated and submitted to Pending queue for Admin verification."
          : `FPO "${payload.fpoName}" updated successfully.`
      )
    } else {
      createFPO(payload as Omit<FPORecord, "id" | "createdAt" | "updatedAt" | "createdBy">)
      setStatusNotice(
        requiresApproval
          ? "New FPO created and submitted to Pending queue for Admin verification."
          : `New FPO "${payload.fpoName}" added to dashboard and map.`
      )
    }

    setShowForm(false)
    setFormData({})
    setEditingId(null)
    setTimeout(() => setStatusNotice(null), 4000)
  }

  // ── Single & Bulk Delete ────────────────────────────────────────────
  const confirmDeleteSingle = (record: FPORecord) => {
    if (!canDelete) return
    setDeleteTarget({ id: record.id, name: record.fpoName })
  }

  const handleExecuteDeleteSingle = () => {
    if (!deleteTarget) return
    deleteFPO(deleteTarget.id)
    setSelectedIds((prev) => prev.filter((id) => id !== deleteTarget.id))
    setStatusNotice(`FPO "${deleteTarget.name}" deleted successfully.`)
    setDeleteTarget(null)
    setTimeout(() => setStatusNotice(null), 3000)
  }

  const handleExecuteBulkDelete = () => {
    if (selectedIds.length === 0) return
    const count = bulkDeleteFPOs(selectedIds)
    setStatusNotice(`Bulk deleted ${count} FPO records.`)
    setSelectedIds([])
    setShowBulkDeleteConfirm(false)
    setTimeout(() => setStatusNotice(null), 3500)
  }

  const handleBulkVerify = (verified: boolean) => {
    if (selectedIds.length === 0 || !canVerify) return
    const count = bulkVerifyFPOs(selectedIds, verified)
    setStatusNotice(`Bulk ${verified ? "verified" : "marked pending"} ${count} FPO records.`)
    setSelectedIds([])
    setTimeout(() => setStatusNotice(null), 3500)
  }

  const handleExport = () => {
    if (!canExport) return
    const csv = exportFPOsCSV()
    downloadCSV(csv, `fpo-records-${new Date().toISOString().slice(0, 10)}.csv`)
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
            <h2>{editingId ? "Edit FPO Record" : "Add New Farmer Producer Organization (FPO)"}</h2>
            <p className="admin-form-subtitle">
              All entries are saved directly to the database and update the live map, KPIs, and Smart Matchmaker.
            </p>
          </div>
          <button className="admin-btn admin-btn--ghost" onClick={() => setShowForm(false)}>
            ✕ Cancel
          </button>
        </div>

        <div className="admin-form-grid">
          {/* Section A: Basic Identification */}
          <div className="admin-field-group admin-field--full">
            <h3 className="admin-field-group__title">🌾 FPO Identification</h3>
            <div className="admin-field-group__grid">
              <div className="admin-field">
                <label className="admin-field__label">
                  FPO Name <span className="admin-field__required">*</span>
                </label>
                <input
                  value={formData.fpoName || ""}
                  onChange={(e) => {
                    setFormData((d) => ({ ...d, fpoName: e.target.value }))
                    if (formErrors.fpoName) setFormErrors((p) => ({ ...p, fpoName: "" }))
                  }}
                  placeholder="e.g. Balod Kisan Producer Company Ltd."
                  className={`admin-input ${formErrors.fpoName ? "admin-input--error" : ""}`}
                />
                {formErrors.fpoName && <span className="admin-field__error">{formErrors.fpoName}</span>}
              </div>

              <SearchableSelect
                label="Legal Form"
                value={formData.legalForm || "Farmer Producer Company"}
                options={FPO_LEGAL_FORMS}
                onChange={(val) => setFormData((d) => ({ ...d, legalForm: val }))}
                allowCustom
                placeholder="Select Legal Form"
              />

              {formData.legalForm === "Other" && (
                <div className="admin-field">
                  <label className="admin-field__label">Specify Custom Legal Form *</label>
                  <input
                    value={customLegalForm}
                    onChange={(e) => setCustomLegalForm(e.target.value)}
                    placeholder="Enter custom legal structure..."
                    className="admin-input"
                  />
                </div>
              )}

              <AutocompleteInput
                label="Registration Number"
                value={formData.registrationNumber || ""}
                onChange={(val) => {
                  setFormData((d) => ({ ...d, registrationNumber: val }))
                  if (formErrors.registrationNumber) setFormErrors((p) => ({ ...p, registrationNumber: "" }))
                }}
                suggestions={fpos.map((f) => f.registrationNumber)}
                placeholder="e.g. CG/FPO/0088 or CIN U01100..."
                error={formErrors.registrationNumber}
                hint="Unique government/MCA registration number"
              />

              <div className="admin-field">
                <label className="admin-field__label">Registration Date</label>
                <input
                  type="date"
                  value={formData.registrationDate || ""}
                  onChange={(e) => setFormData((d) => ({ ...d, registrationDate: e.target.value }))}
                  className="admin-input"
                />
              </div>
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
                    placeholder="e.g. 492001 or 494001"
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
                label="State Name"
                value={formData.stateName || "Chhattisgarh"}
                options={INDIAN_STATES}
                onChange={(val) => {
                  setFormData((d) => ({ ...d, stateName: val, district: "" }))
                }}
                required
                placeholder="Select State"
                error={formErrors.stateName}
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
                  placeholder="e.g. 21.2514"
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
                  placeholder="e.g. 81.6296"
                  className={`admin-input ${formErrors.longitude ? "admin-input--error" : ""}`}
                />
                {formErrors.longitude && <span className="admin-field__error">{formErrors.longitude}</span>}
              </div>

              <div className="admin-field admin-field--full">
                <AutocompleteInput
                  label="Registered Address / Village / Block"
                  value={formData.fpoAddress || ""}
                  onChange={(val) => setFormData((d) => ({ ...d, fpoAddress: val }))}
                  suggestions={savedAddresses}
                  placeholder="Full office address, Village, Gram Panchayat, Block..."
                />
              </div>
            </div>
          </div>

          {/* Section C: Institutional Sponsorship & Programme */}
          <div className="admin-field-group admin-field--full">
            <h3 className="admin-field-group__title">🏛️ Scheme & Resource Institution</h3>
            <div className="admin-field-group__grid">
              <SearchableSelect
                label="Resource Institution (RI / CBBO)"
                value={formData.resourceInstitution || ""}
                options={Array.from(new Set([...RESOURCE_INSTITUTIONS, ...savedResourceInstitutions]))}
                onChange={(val) => setFormData((d) => ({ ...d, resourceInstitution: val }))}
                allowCustom
                placeholder="Select or search RI..."
                hint="e.g. NABARD, SFAC, NCDC or type custom CBBO"
              />

              {formData.resourceInstitution === "Other" && (
                <div className="admin-field">
                  <label className="admin-field__label">Specify Resource Institution *</label>
                  <input
                    value={customRI}
                    onChange={(e) => setCustomRI(e.target.value)}
                    placeholder="Enter implementing agency name..."
                    className="admin-input"
                  />
                </div>
              )}

              <SearchableSelect
                label="Programme Name"
                value={formData.programmeName || ""}
                options={Array.from(new Set([...PROGRAMME_NAMES, ...savedProgrammes]))}
                onChange={(val) => setFormData((d) => ({ ...d, programmeName: val }))}
                allowCustom
                placeholder="Select Programme Scheme..."
              />

              {formData.programmeName === "Other" && (
                <div className="admin-field">
                  <label className="admin-field__label">Specify Custom Programme *</label>
                  <input
                    value={customProgramme}
                    onChange={(e) => setCustomProgramme(e.target.value)}
                    placeholder="Enter scheme name..."
                    className="admin-input"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Section D: Crops & Agricultural Commodities (Multiple with Add Another) */}
          <div className="admin-field-group admin-field--full">
            <h3 className="admin-field-group__title">🌾 Major Crops & Agricultural Commodities</h3>
            <MultiSelectWithAdd
              label="Major Crops Produced"
              selected={formData.majorCrops || []}
              options={COMMON_CROPS}
              previousSuggestions={savedCrops}
              onChange={(crops) => {
                setFormData((d) => ({ ...d, majorCrops: crops }))
                if (formErrors.majorCrops) setFormErrors((p) => ({ ...p, majorCrops: "" }))
              }}
              required
              placeholder="Select from popular crops or click '+ Add another' to type a custom crop..."
              addPromptText="Type custom crop and press Enter..."
              error={formErrors.majorCrops}
              hint="Multiple selections supported. Used by Smart Matchmaker to connect FPOs with processing plants."
            />
          </div>

          {/* Section E: Operations & Contacts */}
          <div className="admin-field-group admin-field--full">
            <h3 className="admin-field-group__title">👤 Contact & Operations</h3>
            <div className="admin-field-group__grid">
              <AutocompleteInput
                label="Officer / Board Member / Lead Contact"
                value={formData.officer || ""}
                onChange={(val) => setFormData((d) => ({ ...d, officer: val }))}
                suggestions={savedOfficers}
                placeholder="Officer full name"
              />

              <div className="admin-field">
                <label className="admin-field__label">Contact Phone / Email</label>
                <input
                  value={formData.contactDetails || formData.phone || ""}
                  onChange={(e) => {
                    setFormData((d) => ({ ...d, contactDetails: e.target.value, phone: e.target.value }))
                    if (formErrors.contactDetails) setFormErrors((p) => ({ ...p, contactDetails: "" }))
                  }}
                  placeholder="+91-XXXXX-XXXXX or email@fpo.org"
                  className={`admin-input ${formErrors.contactDetails ? "admin-input--error" : ""}`}
                />
                {formErrors.contactDetails && (
                  <span className="admin-field__error">{formErrors.contactDetails}</span>
                )}
              </div>

              <div className="admin-field">
                <label className="admin-field__label">Farmer Members Mobilized</label>
                <input
                  type="number"
                  value={formData.members ?? ""}
                  onChange={(e) => setFormData((d) => ({ ...d, members: parseInt(e.target.value) || 0 }))}
                  placeholder="e.g. 1200"
                  className="admin-input"
                />
              </div>

              <div className="admin-field">
                <label className="admin-field__label">Annual Turnover Range</label>
                <input
                  value={formData.turnover || ""}
                  onChange={(e) => setFormData((d) => ({ ...d, turnover: e.target.value }))}
                  placeholder="e.g. ₹50 - ₹100 Lakh"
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
                label="Produce Availability"
                value={formData.availability || "Available"}
                options={AVAILABILITY_OPTIONS}
                onChange={(val) => setFormData((d) => ({ ...d, availability: val }))}
              />

              <div className="admin-field">
                <label className="admin-field__label">FPO Health Score (0 - 100)</label>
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
            {editingId ? "💾 Save Changes" : "➕ Create FPO Record"}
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
              placeholder="Search FPO name, district, crop, reg no..."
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
              ➕ Add FPO
            </button>
          )}
        </div>
      </div>

      {/* Sticky Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="admin-bulk-bar">
          <div className="admin-bulk-bar__info">
            <span className="admin-bulk-badge">{selectedIds.length}</span>
            <span>FPO record{selectedIds.length > 1 ? "s" : ""} selected</span>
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
        Showing <strong>{paged.length}</strong> of <strong>{filtered.length}</strong> FPO records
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
              <th onClick={() => handleSort("fpoName")} className="admin-th--sortable">
                FPO Name <SortIcon col="fpoName" />
              </th>
              <th onClick={() => handleSort("stateName")} className="admin-th--sortable">
                State <SortIcon col="stateName" />
              </th>
              <th onClick={() => handleSort("district")} className="admin-th--sortable">
                District <SortIcon col="district" />
              </th>
              <th>Major Crops</th>
              <th onClick={() => handleSort("registrationNumber")} className="admin-th--sortable">
                Reg No <SortIcon col="registrationNumber" />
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
                <td colSpan={9} className="admin-empty">
                  No FPO records found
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
                        {record.fpoName}
                      </button>
                    </td>
                    <td>{record.stateName}</td>
                    <td>
                      <strong>{record.district}</strong>
                      {record.pincode && (
                        <span className="admin-pin-badge" title={`Postal PIN: ${record.pincode}`}>
                          PIN {record.pincode}
                        </span>
                      )}
                    </td>
                    <td>
                      <div className="admin-crops">
                        {record.majorCrops && record.majorCrops.slice(0, 3).map((c) => (
                          <span key={c} className="admin-crop-tag">
                            {c}
                          </span>
                        ))}
                        {record.majorCrops && record.majorCrops.length > 3 && (
                          <span className="admin-crop-more">+{record.majorCrops.length - 3}</span>
                        )}
                      </div>
                    </td>
                    <td className="admin-td--mono">{record.registrationNumber || "–"}</td>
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
                          onClick={() => verifyFPO(record.id, !record.verified)}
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
        type="fpo"
        onClose={() => setViewRecord(null)}
        onEdit={() => {
          if (viewRecord) handleEdit(viewRecord)
        }}
      />

      {/* Single Delete Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={!!deleteTarget}
        title="Confirm FPO Deletion"
        entityType="FPO"
        names={deleteTarget ? [deleteTarget.name] : []}
        count={1}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleExecuteDeleteSingle}
      />

      {/* Bulk Delete Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={showBulkDeleteConfirm}
        title="Confirm Bulk FPO Deletion"
        entityType="FPO"
        count={selectedIds.length}
        names={fpos.filter((f) => selectedIds.includes(f.id)).map((f) => f.fpoName)}
        onClose={() => setShowBulkDeleteConfirm(false)}
        onConfirm={handleExecuteBulkDelete}
      />
    </div>
  )
}
