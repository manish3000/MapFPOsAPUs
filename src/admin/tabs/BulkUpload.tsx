// ── Bulk Upload Tab ─────────────────────────────────────────────────
// Multi-step CSV/Excel upload with 38-column bilingual mapping, validation,
// duplicate detection, error preview, import strategy, error report export,
// and confirmed database import.

import { useState, useRef, useMemo } from "react"
import MasterDataPanel from "../components/MasterDataPanel"
import { useAdminStore, refreshAdminRecords, toApi } from "../adminStore"
import { bulkApi } from "../../lib/apiClient"
import rawFpoCsv from "../../../cleaned_FPO_data.csv?raw"
import {
  parseCSV,
  parseFile,
  autoMapColumns,
  processUploadData,
  rowsToFPORecords,
  rowsToAPURecords,
  downloadCSV,
  getBilingualFPOTemplate,
  getAPUTemplate,
  exportErrorReport,
} from "../csvParser"
import type { BulkUploadRow, ColumnMapping, ExtractionAudit } from "../adminTypes"

type UploadStep = "upload" | "mapping" | "preview" | "confirm" | "done"

const FPO_FIELDS = [
  { key: "activityOrProductFocus", label: "Name of Work / Activity Focus" },
  { key: "companyStatus", label: "Company Status" },
  { key: "", label: "— Skip Column —" },
  { key: "sNo", label: "1. S No. (क्र.सं.)" },
  { key: "district", label: "2. District (ज़िला) *" },
  { key: "block", label: "3. Block (विकासखंड)" },
  { key: "village", label: "4. Village (ग्राम)" },
  { key: "fpoName", label: "5. FPO Name (कृषक उत्पादक संगठन का नाम) *" },
  { key: "legalForm", label: "6. Legal Form of FPO (विधिक स्वरूप)" },
  { key: "registrationNumber", label: "7. Registration No. / CIN (पंजीयन/CIN क्रमांक)" },
  { key: "registrationDate", label: "8. Registration Date (पंजीयन दिनांक)" },
  { key: "fpoAddress", label: "9. Address of FPO with PIN (स्थायी पता)" },
  { key: "promotingAgency", label: "10. Promoting Agency (प्रवर्तक एजेंसी)" },
  { key: "otherPromotingAgency", label: "11. If Others Promoting Agency, Specify Name" },
  { key: "fundName", label: "12. Name of Fund (निधि/फंड का नाम)" },
  { key: "resourceInstitution", label: "13. Name of Resource Institution (संसाधन संस्थान)" },
  { key: "cbboName", label: "14. Name of CBBO/POPI (का नाम)" },
  { key: "cbboContact", label: "15. CBBO/POPI Contact No." },
  { key: "emailId", label: "16. Email ID (ई-मेल आईडी)" },
  { key: "ceoName", label: "17. CEO Name (मुख्य कार्यपालन अधिकारी का नाम)" },
  { key: "ceoContact", label: "18. CEO Contact No." },
  { key: "alternativeContact", label: "19. Alternative Contact No." },
  { key: "members", label: "20. No. of Members (कुल सदस्यों की संख्या)" },
  { key: "womenMembers", label: "21. Women Members (महिला सदस्यों की संख्या)" },
  { key: "licenses", label: "22. Licenses (लाइसेंस विवरण)" },
  { key: "cropName", label: "23. Crop Name (फसल का नाम)" },
  { key: "availableQuantityForSale", label: "24. Available Quantity for Sale (विक्रय योग्य मात्रा)" },
  { key: "brandName", label: "25. Brand Name (ब्रांड का नाम)" },
  { key: "workingProductName", label: "26. Working Product Name (कार्यरत उत्पाद)" },
  { key: "produceQuantity", label: "27. Produce Quantity (उत्पादित मात्रा)" },
  { key: "latitude", label: "28. GPS Latitude (अक्षांश)" },
  { key: "longitude", label: "29. GPS Longitude (देशांतर)" },
  { key: "hasProcessingFacility", label: "30. Processing Facility (Y/N)" },
  { key: "willingForContractFarming", label: "31. Willing for Pilot / Contract Farming (Y/N)" },
  { key: "mainMarkets", label: "32. Main Markets (प्रमुख बाज़ार)" },
  { key: "turnoverFY1", label: "33. Annual Turnover FY1 (₹)" },
  { key: "turnoverFY2", label: "34. Annual Turnover FY2 (₹)" },
  { key: "turnoverFY3", label: "35. Annual Turnover FY3 (₹)" },
  { key: "netProfitLossFY3", label: "36. Net Profit/Loss FY3 (₹)" },
  { key: "turnoverGrowthPercent", label: "37. Turnover Growth FY2–FY3 (%)" },
  { key: "remarks", label: "38. Remarks (टिप्पणी)" },
]

const APU_FIELDS = [
  { key: "", label: "— Skip Column —" },
  { key: "apuName", label: "APU Name *" },
  { key: "state", label: "State *" },
  { key: "district", label: "District *" },
  { key: "address", label: "Address" },
  { key: "contactDetails", label: "Contact Details" },
  { key: "industryType", label: "Industry Type" },
  { key: "majorCrops", label: "Major Crops" },
  { key: "rawMaterialRequirements", label: "Raw Material Requirements" },
  { key: "processingCapacity", label: "Processing Capacity" },
  { key: "procurementQuantity", label: "Procurement Quantity" },
  { key: "latitude", label: "Latitude" },
  { key: "longitude", label: "Longitude" },
  { key: "healthScore", label: "Health Score" },
  { key: "officer", label: "Officer" },
  { key: "phone", label: "Phone" },
]

export default function BulkUpload() {
  const { fpos, apus } = useAdminStore()
  const fileRef = useRef<HTMLInputElement>(null)

  const [step, setStep] = useState<UploadStep>("upload")
  const [uploadType, setUploadType] = useState<"fpo" | "apu">("fpo")
  const [fileName, setFileName] = useState("")
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [cropWorkbook, setCropWorkbook] = useState<File | null>(null)
  const [isProcessingFile, setIsProcessingFile] = useState(false)
  const [headers, setHeaders] = useState<string[]>([])
  const [rawRows, setRawRows] = useState<string[][]>([])
  const [columnMappings, setColumnMappings] = useState<ColumnMapping[]>([])
  const [previewRows, setPreviewRows] = useState<BulkUploadRow[]>([])
  const [extractionAudit, setExtractionAudit] = useState<ExtractionAudit[]>([])
  const [importStrategy, setImportStrategy] = useState<"insert_all" | "update_existing" | "skip_duplicates">(
    "update_existing"
  )
  const [importResult, setImportResult] = useState<{ inserted: number; updated: number; skipped: number; cropRows?: number }>({
    inserted: 0,
    updated: 0,
    skipped: 0,
  })
  const [previewFilter, setPreviewFilter] = useState<"all" | "errors" | "duplicates" | "multicrop" | "valid">("all")

  // ── Quick Load Authoritative Official File ────────────────────────
  const handleQuickLoadOfficialCSV = () => {
    setCropWorkbook(null)
    const defaultName = "cleaned_FPO_data.csv (229 source FPO entries)"
    setFileName(defaultName)
    setUploadType("fpo")
    setImportStrategy("update_existing")
    setIsProcessingFile(true)
    try {
      const { headers: h, rows } = parseCSV(rawFpoCsv)
      setHeaders(h)
      setRawRows(rows)
      const mappings = autoMapColumns(h, "fpo")
      setColumnMappings(mappings)
      const validated = processUploadData(rows, mappings, "fpo", fpos, apus)
      setPreviewRows(validated)
      setStep("preview")
    } catch (err) {
      console.error("Failed to quick load file:", err)
      alert("Failed to quick load file.")
    } finally {
      setIsProcessingFile(false)
    }
  }

  // ── Step 1: File Upload (CSV & Excel) ─────────────────────────────
  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setFileName(file.name)
    setSelectedFile(file)
    setIsProcessingFile(true)
    try {
      const { headers: h, rows } = await parseFile(file)
      if (uploadType === "fpo" && /\.xlsx$/i.test(file.name) && h.includes("FPO ID") && h.includes("Detail Row ID")) {
        setCropWorkbook(file)
        setStep("upload")
        return
      }
      setCropWorkbook(null)
      setHeaders(h)
      setRawRows(rows)
      const mappings = autoMapColumns(h, uploadType)
      setColumnMappings(mappings)
      setStep("mapping")
    } catch (err) {
      console.error("Failed to parse file:", err)
      alert("Could not parse file. Please verify it is a valid CSV or Excel (.xlsx) file.")
    } finally {
      setIsProcessingFile(false)
    }
  }

  // ── Step 2: Column Mapping ────────────────────────────────────────
  const handleMappingChange = (index: number, targetField: string) => {
    setColumnMappings((prev) =>
      prev.map((cm, i) => (i === index ? { ...cm, targetField, matched: targetField !== "" } : cm))
    )
  }

  const handleProceedToPreview = () => {
    const validated = processUploadData(rawRows, columnMappings, uploadType, fpos, apus)
    setPreviewRows(validated)
    setStep("preview")
    if (selectedFile) {
      void bulkApi.preview(selectedFile, uploadType)
        .then((result) => setExtractionAudit(result.extraction || []))
        .catch((error) => {
          console.error("Backend extraction preview failed:", error)
          setExtractionAudit([])
        })
    }
  }

  const mappedCount = columnMappings.filter((c) => c.matched).length
  const fields = uploadType === "fpo" ? FPO_FIELDS : APU_FIELDS

  // ── Step 3: Preview & Filter ──────────────────────────────────────
  const filteredPreview = useMemo(() => {
    switch (previewFilter) {
      case "errors":
        return previewRows.filter((r) => r.errors.some((e) => e.severity === "error"))
      case "duplicates":
        return previewRows.filter((r) => r.isDuplicate && !r.isMultiCropVariation)
      case "multicrop":
        return previewRows.filter((r) => r.isMultiCropVariation)
      case "valid":
        return previewRows.filter((r) => !r.isDuplicate && !r.errors.some((e) => e.severity === "error"))
      default:
        return previewRows
    }
  }, [previewRows, previewFilter])

  const errorCount = previewRows.filter((r) => r.errors.some((e) => e.severity === "error")).length
  const dupeCount = previewRows.filter((r) => r.isDuplicate && !r.isMultiCropVariation).length
  const multiCropCount = previewRows.filter((r) => r.isMultiCropVariation).length
  const validCount = previewRows.filter((r) => !r.isDuplicate && !r.errors.some((e) => e.severity === "error")).length
  const selectedCount = previewRows.filter((r) => r.selected).length

  const handleToggleRow = (rowIndex: number) => {
    setPreviewRows((prev) => prev.map((r) => {
      if (r.rowIndex !== rowIndex || r.errors.some((error) => error.severity === "error")) return r
      return { ...r, selected: !r.selected }
    }))
  }

  const handleToggleAll = (selected: boolean) => {
    setPreviewRows((prev) =>
      prev.map((r) => ({
        ...r,
        selected: r.errors.some((e) => e.severity === "error") ? false : selected,
      }))
    )
  }

  const handleEditCell = (rowIndex: number, field: string, value: string) => {
    setPreviewRows((prev) =>
      prev.map((r) => (r.rowIndex === rowIndex ? { ...r, data: { ...r.data, [field]: value } } : r))
    )
  }

  const handleEditExtraction = (row: number, field: "mobile_numbers" | "pin_codes", value: string) => {
    const values = value.split(/[;,]/).map((item) => item.trim()).filter(Boolean)
    setExtractionAudit((previous) => previous.map((audit) => audit.row === row ? { ...audit, [field]: values } : audit))
    const targetField = field === "pin_codes" ? "pincode" : "phone"
    setPreviewRows((previous) => previous.map((item) => {
      if (item.rowIndex !== row) return item
      const data = { ...item.data, [targetField]: field === "pin_codes" ? (values[0] || "") : values.join(", ") }
      if (field === "mobile_numbers") {
        if (values.length) data.ceoContact = values.join(", ")
        if (!data.contactDetails) data.contactDetails = values.join(", ")
      }
      return { ...item, data }
    }))
  }

  // Download Error Report CSV
  const handleDownloadErrorReport = () => {
    const errorCsv = exportErrorReport(previewRows)
    downloadCSV(errorCsv, `upload-errors-${new Date().toISOString().slice(0, 10)}.csv`)
  }

  // ── Step 4: Execute Confirmed Import ──────────────────────────────
  const handleExecuteImport = async () => {
    const records = uploadType === "fpo" ? rowsToFPORecords(previewRows) : rowsToAPURecords(previewRows)
    if (records.length === 0) return
    const apiRecords = records.map(record => toApi(record as unknown as Record<string, unknown>))
    const headers = Array.from(new Set(apiRecords.flatMap(record => Object.keys(record))))
    const escapeCsv = (value: unknown) => `"${String(Array.isArray(value) ? value.join(";") : value && typeof value === "object" ? JSON.stringify(value) : value ?? "").replace(/"/g, '""')}"`
    const csv = [headers.join(","), ...apiRecords.map(record => headers.map(header => escapeCsv(record[header])).join(","))].join("\n")
    const file = new File([csv], `${uploadType}-import.csv`, { type: "text/csv" })
    setIsProcessingFile(true)
    try {
      const result = uploadType === "fpo"
        ? await bulkApi.importFPOs(file, importStrategy === "update_existing" ? "update" : "insert")
        : await bulkApi.importAPUs(file, "insert")
      setImportResult({ inserted: Number(result.inserted || 0), updated: Number(result.updated || 0), skipped: Number(result.skipped || 0) + (Array.isArray(result.errors) ? result.errors.length : 0), cropRows: Number((result.crop_details as { inserted?: number } | undefined)?.inserted || 0) })
      if (Array.isArray(result.errors) && result.errors.length) console.warn("Some import rows were rejected by the server", result.errors)
      await refreshAdminRecords(true)
      setStep("done")
    } catch (error) {
      alert(error instanceof Error ? error.message : "The server could not import this file.")
    } finally { setIsProcessingFile(false) }
  }

  const handleReset = () => {
    setCropWorkbook(null)
    setStep("upload")
    setFileName("")
    setSelectedFile(null)
    setHeaders([])
    setRawRows([])
    setColumnMappings([])
    setPreviewRows([])
    setExtractionAudit([])
    setImportResult({ inserted: 0, updated: 0, skipped: 0 })
    if (fileRef.current) fileRef.current.value = ""
  }

  const handleDownloadTemplate = () => {
    const csv = uploadType === "fpo" ? getBilingualFPOTemplate() : getAPUTemplate()
    downloadCSV(csv, `${uploadType}-38col-template.csv`)
  }

  // ── Render ────────────────────────────────────────────────────────
  return (
    <div className="admin-tab-content">
      <MasterDataPanel mode="import" selectedFile={cropWorkbook} />
      {cropWorkbook && <p role="status">Detected FPO crop workbook: {cropWorkbook.name}. Use Preview import above, then Apply previewed import to save the FPOs and their crop rows.</p>}
      {/* Progress Steps Indicator */}
      <div className="upload-steps">
        {["upload", "mapping", "preview", "confirm", "done"].map((s, i) => (
          <div
            key={s}
            className={`upload-step ${step === s ? "upload-step--active" : ""} ${
              ["upload", "mapping", "preview", "confirm", "done"].indexOf(step) > i ? "upload-step--done" : ""
            }`}
          >
            <span className="upload-step__num">{i + 1}</span>
            <span className="upload-step__label">
              {s === "upload"
                ? "1. Upload File"
                : s === "mapping"
                ? "2. 38-Col Mapping"
                : s === "preview"
                ? "3. Preview & Validation"
                : s === "confirm"
                ? "4. Safe Confirmation"
                : "5. Complete"}
            </span>
          </div>
        ))}
      </div>

      {/* ── Step 1: Upload (CSV & Excel) ─────────────────────────── */}
      {step === "upload" && (
        <div className="upload-zone-wrapper">
          <div className="upload-type-toggle">
            <button
              className={`upload-type-btn ${uploadType === "fpo" ? "upload-type-btn--active" : ""}`}
              onClick={() => setUploadType("fpo")}
            >
              🌿 FPO 38-Column Registry
            </button>
            <button
              className={`upload-type-btn ${uploadType === "apu" ? "upload-type-btn--active" : ""}`}
              onClick={() => setUploadType("apu")}
            >
              🏭 APU Records
            </button>
          </div>

          <div
            className="upload-zone"
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              const file = e.dataTransfer.files[0]
              if (file && fileRef.current) {
                const dt = new DataTransfer()
                dt.items.add(file)
                fileRef.current.files = dt.files
                fileRef.current.dispatchEvent(new Event("change", { bubbles: true }))
              }
            }}
          >
            <div className="upload-zone__icon">📄</div>
            <h3>Drop CSV or Excel (.xlsx / .xls) file here or click to browse</h3>
            <p>
              Directly supports the new <strong>38-column bilingual CSV / Excel file</strong> with Hindi headers & title row.
            </p>
            {isProcessingFile && <p style={{ color: "var(--primary)", fontWeight: 600 }}>Reading file contents...</p>}
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={handleFileSelect}
              style={{ display: "none" }}
            />
          </div>

          {/* Quick-Load Authoritative District-Wise CSV Card */}
          <div
            style={{
              marginTop: "1.25rem",
              padding: "16px 20px",
              background: "#f0fdf4",
              border: "1.5px solid #86efac",
              borderRadius: "10px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "16px",
              flexWrap: "wrap",
            }}
          >
            <div style={{ flex: 1, minWidth: "260px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
                <span style={{ fontSize: "16px" }}>⚡</span>
                <strong style={{ color: "#14532d", fontSize: "14px" }}>
                  Quick Load Current FPO Registry
                </strong>
                <span
                  style={{
                    fontSize: "10px",
                    fontWeight: 700,
                    background: "#bbf7d0",
                    color: "#166534",
                    padding: "2px 8px",
                    borderRadius: "12px",
                  }}
                >
                  229 FPO Entries · 40 Columns
                </span>
              </div>
              <p style={{ margin: 0, fontSize: "12px", color: "#166534", lineHeight: 1.4 }}>
                Instant one-click parse and validation of <strong>cleaned_FPO_data.csv</strong> with source-aware multi-crop grouping, automatic RFC 4180 multiline handling, and coordinate mapping.
              </p>
            </div>
            <button
              type="button"
              className="admin-btn admin-btn--primary"
              onClick={handleQuickLoadOfficialCSV}
              style={{ background: "#16a34a", borderColor: "#15803d", fontWeight: 700, padding: "8px 16px" }}
            >
              ⚡ Load & Inspect File
            </button>
          </div>

          <div className="upload-template-bar">
            <span>Need the official 38-column bilingual schema template?</span>
            <button className="admin-btn admin-btn--secondary" onClick={handleDownloadTemplate}>
              📥 Download 38-Column Bilingual Template CSV
            </button>
          </div>
        </div>
      )}

      {/* ── Step 2: Column Mapping ───────────────────────────────── */}
      {step === "mapping" && (
        <div className="mapping-container">
          <div className="mapping-header">
            <h3>📋 Map Columns — {fileName}</h3>
            <p>
              {rawRows.length} data rows detected · {mappedCount} of {headers.length} columns auto-mapped to 38-field schema
            </p>
          </div>

          <div className="mapping-grid">
            {columnMappings.map((cm, i) => (
              <div key={i} className={`mapping-row ${cm.matched ? "mapping-row--matched" : ""}`}>
                <div className="mapping-source">
                  <span className="mapping-source__label">File Column:</span>
                  <strong>{cm.sourceColumn}</strong>
                  <small className="mapping-source__preview">Preview: {rawRows[0]?.[i] || "—"}</small>
                </div>
                <span className="mapping-arrow">→</span>
                <select
                  className="mapping-select"
                  value={cm.targetField}
                  onChange={(e) => handleMappingChange(i, e.target.value)}
                >
                  {fields.map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
                </select>
                <span className={`mapping-status ${cm.matched ? "mapping-status--ok" : "mapping-status--skip"}`}>
                  {cm.matched ? "✓" : "—"}
                </span>
              </div>
            ))}
          </div>

          <div className="mapping-actions">
            <button className="admin-btn admin-btn--ghost" onClick={handleReset}>
              ← Back
            </button>
            <button className="admin-btn admin-btn--primary" onClick={handleProceedToPreview}>
              Preview & Validate Data ({rawRows.length} rows) →
            </button>
          </div>
        </div>
      )}

      {/* ── Step 3: Preview & Validate ───────────────────────────── */}
      {step === "preview" && (
        <div className="preview-container">
          <div className="preview-summary">
            <div className="preview-stat preview-stat--valid">
              <strong>{validCount}</strong>
              <span>Valid Rows</span>
            </div>
            <div className="preview-stat preview-stat--error">
              <strong>{errorCount}</strong>
              <span>Validation Errors</span>
            </div>
            <div className="preview-stat preview-stat--dupe">
              <strong>{dupeCount}</strong>
              <span>Duplicate Candidates</span>
            </div>
            <div className="preview-stat preview-stat--selected">
              <strong>{selectedCount}</strong>
              <span>Selected for Import</span>
            </div>
          </div>

          {extractionAudit.length > 0 && (
            <div
              style={{
                marginBottom: 12,
                padding: "12px 16px",
                background: "#f0fdf4",
                border: "1px solid #86efac",
                borderRadius: 8,
              }}
            >
              <strong style={{ color: "#166534", fontSize: 13 }}>
                Automatic contact & PIN extraction
              </strong>
              <p style={{ margin: "4px 0 8px", fontSize: 12, color: "#166534" }}>
                Original source text is retained. Extracted values are highlighted below before import.
              </p>
              <div className="admin-table-wrap" style={{ maxHeight: 180 }}>
                <table className="admin-table admin-table--compact">
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>Original source text</th>
                      <th>Mobile numbers</th>
                      <th>PIN codes</th>
                      <th>Review warnings</th>
                    </tr>
                  </thead>
                  <tbody>
                    {extractionAudit.map((audit) => (
                      <tr key={audit.row}>
                        <td className="admin-td--mono">{audit.row}</td>
                        <td style={{ maxWidth: 360, whiteSpace: "normal", fontSize: 11 }}>
                          {Object.entries(audit.original).map(([column, value]) => (
                            <div key={column}><strong>{column}:</strong> {value}</div>
                          ))}
                        </td>
                        <td style={{ color: audit.mobile_numbers.length ? "#166534" : undefined, fontWeight: audit.mobile_numbers.length ? 700 : undefined }}>
                          <input aria-label={`Extracted mobile numbers for row ${audit.row}`} value={audit.mobile_numbers.join(", ")} onChange={(event) => handleEditExtraction(audit.row, "mobile_numbers", event.target.value)} />
                        </td>
                        <td style={{ color: audit.pin_codes.length ? "#166534" : undefined, fontWeight: audit.pin_codes.length ? 700 : undefined }}>
                          <input aria-label={`Extracted PIN codes for row ${audit.row}`} value={audit.pin_codes.join(", ")} onChange={(event) => handleEditExtraction(audit.row, "pin_codes", event.target.value)} />
                        </td>
                        <td>
                          {audit.warnings.length
                            ? audit.warnings.map((warning) => (
                              <span key={warning} className="preview-badge preview-badge--warn">⚠ {warning}</span>
                            ))
                            : <span className="preview-badge preview-badge--ok">✓ Verified format</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Import Strategy Selector */}
          <div
            style={{
              padding: "12px 16px",
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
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
              <strong style={{ fontSize: 13 }}>Import & Duplicate Resolution Strategy:</strong>
              <div style={{ display: "flex", gap: 16, marginTop: 6 }}>
                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, cursor: "pointer" }}>
                  <input
                    type="radio"
                    name="strategy"
                    value="update_existing"
                    checked={importStrategy === "update_existing"}
                    onChange={() => setImportStrategy("update_existing")}
                  />
                  <span>Update matching existing records (Recommended)</span>
                </label>

                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, cursor: "pointer" }}>
                  <input
                    type="radio"
                    name="strategy"
                    value="skip_duplicates"
                    checked={importStrategy === "skip_duplicates"}
                    onChange={() => setImportStrategy("skip_duplicates")}
                  />
                  <span>Skip duplicate records</span>
                </label>

                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, cursor: "pointer" }}>
                  <input
                    type="radio"
                    name="strategy"
                    value="insert_all"
                    checked={importStrategy === "insert_all"}
                    onChange={() => setImportStrategy("insert_all")}
                  />
                  <span>Insert all as new records</span>
                </label>
              </div>
            </div>

            {errorCount > 0 && (
              <button
                type="button"
                className="admin-btn admin-btn--secondary admin-btn--sm"
                onClick={handleDownloadErrorReport}
              >
                📥 Download Error Report (CSV)
              </button>
            )}
          </div>

          <div className="preview-filters">
            <button
              className={`preview-filter-btn ${previewFilter === "all" ? "preview-filter-btn--active" : ""}`}
              onClick={() => setPreviewFilter("all")}
            >
              All ({previewRows.length})
            </button>
            <button
              className={`preview-filter-btn preview-filter-btn--valid ${previewFilter === "valid" ? "preview-filter-btn--active" : ""}`}
              onClick={() => setPreviewFilter("valid")}
            >
              ✓ Valid ({validCount})
            </button>
            {multiCropCount > 0 && (
              <button
                className={`preview-filter-btn ${previewFilter === "multicrop" ? "preview-filter-btn--active" : ""}`}
                style={{
                  background: previewFilter === "multicrop" ? "#4f46e5" : "#e0e7ff",
                  color: previewFilter === "multicrop" ? "#ffffff" : "#3730a3",
                  borderColor: "#c7d2fe",
                  fontWeight: 600,
                }}
                onClick={() => setPreviewFilter("multicrop")}
                title="Crop variations within the same FPO that are automatically combined into unified records"
              >
                🌾 Multi-Crop Merged ({multiCropCount})
              </button>
            )}
            <button
              className={`preview-filter-btn preview-filter-btn--error ${previewFilter === "errors" ? "preview-filter-btn--active" : ""}`}
              onClick={() => setPreviewFilter("errors")}
            >
              ✗ Errors ({errorCount})
            </button>
            {dupeCount > 0 && (
              <button
                className={`preview-filter-btn preview-filter-btn--dupe ${previewFilter === "duplicates" ? "preview-filter-btn--active" : ""}`}
                onClick={() => setPreviewFilter("duplicates")}
              >
                ⊘ Database Duplicates ({dupeCount})
              </button>
            )}
            <div style={{ flex: 1 }} />
            <label className="preview-select-all">
              <input
                type="checkbox"
                checked={selectedCount === previewRows.length && previewRows.length > 0}
                onChange={(e) => handleToggleAll(e.target.checked)}
              />
              Select all
            </label>
          </div>

          <div className="admin-table-wrap" style={{ maxHeight: 380 }}>
            <table className="admin-table admin-table--compact">
              <thead>
                <tr>
                  <th style={{ width: 40 }}>✓</th>
                  <th style={{ width: 50 }}>Row</th>
                  {columnMappings
                    .filter((cm) => cm.matched)
                    .map((cm) => (
                      <th key={cm.targetField}>{cm.targetField}</th>
                    ))}
                  <th>Validation Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredPreview.map((row) => (
                  <tr
                    key={row.rowIndex}
                    className={`
                      ${row.isDuplicate ? "admin-row--duplicate" : ""}
                      ${row.errors.some((e) => e.severity === "error") ? "admin-row--error" : ""}
                    `}
                  >
                    <td>
                      <input
                        type="checkbox"
                        checked={row.selected}
                        onChange={() => handleToggleRow(row.rowIndex)}
                        disabled={row.errors.some((e) => e.severity === "error")}
                      />
                    </td>
                    <td className="admin-td--mono">{row.rowIndex}</td>
                    {columnMappings
                      .filter((cm) => cm.matched)
                      .map((cm) => {
                        const hasError = row.errors.some((e) => e.field === cm.targetField && e.severity === "error")
                        const hasWarning = row.errors.some((e) => e.field === cm.targetField && e.severity === "warning")
                        return (
                          <td
                            key={cm.targetField}
                            className={`${hasError ? "admin-td--err" : ""} ${hasWarning ? "admin-td--warn" : ""}`}
                          >
                            <input
                              className="preview-cell-input"
                              value={row.data[cm.targetField] || ""}
                              onChange={(e) => handleEditCell(row.rowIndex, cm.targetField, e.target.value)}
                              title={
                                row.errors
                                  .filter((e) => e.field === cm.targetField)
                                  .map((e) => e.message)
                                  .join("; ") || undefined
                              }
                            />
                          </td>
                        )
                      })}
                    <td>
                      {row.isMultiCropVariation ? (
                        <span
                          className="preview-badge"
                          style={{
                            background: "#e0e7ff",
                            color: "#3730a3",
                            border: "1px solid #c7d2fe",
                            fontWeight: 700,
                          }}
                          title={`Additional crop variation for "${row.duplicateOf}". This row's crop (${row.data.cropName || "Crop"}) will be consolidated into the single FPO record.`}
                        >
                          🌾 Multi-Crop Variation: {row.data.cropName || "Merged"}
                        </span>
                      ) : row.isDuplicate ? (
                        <span className="preview-badge preview-badge--dupe" title={`Duplicate of existing database record: ${row.duplicateOf}`}>
                          ⊘ DB Duplicate: {row.duplicateOf}
                        </span>
                      ) : null}
                      {row.errors
                        .filter((e) => e.severity === "error")
                        .map((e, i) => (
                          <span key={i} className="preview-badge preview-badge--err">
                            ✗ {e.message}
                          </span>
                        ))}
                      {row.errors
                        .filter((e) => e.severity === "warning")
                        .map((e, i) => (
                          <span key={i} className="preview-badge preview-badge--warn">
                            ⚠ {e.message}
                          </span>
                        ))}
                      {!row.isDuplicate && row.errors.length === 0 && (
                        <span className="preview-badge preview-badge--ok">✓ Valid</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="preview-actions">
            <button className="admin-btn admin-btn--ghost" onClick={() => setStep("mapping")}>
              ← Back to Mapping
            </button>
            <button className="admin-btn admin-btn--ghost" onClick={handleReset}>
              Cancel
            </button>
            <button
              className="admin-btn admin-btn--primary"
              onClick={() => setStep("confirm")}
              disabled={selectedCount === 0}
            >
              Proceed to Confirmation ({selectedCount} Selected) →
            </button>
          </div>
        </div>
      )}

      {/* ── Step 4: Safe Confirmation ────────────────────────────── */}
      {step === "confirm" && (
        <div className="upload-done" style={{ maxWidth: 540 }}>
          <div className="upload-done__icon" style={{ fontSize: 36 }}>
            🛡️
          </div>
          <h2>Confirm Bulk Import</h2>
          <p style={{ textAlign: "left", lineHeight: 1.6, fontSize: 13, background: "#f8fafc", padding: 14, borderRadius: 8 }}>
            • Total records selected: <strong>{selectedCount}</strong>
            <br />
            • Strategy:{" "}
            <strong>
              {importStrategy === "update_existing"
                ? "Update matching existing records"
                : importStrategy === "skip_duplicates"
                ? "Skip duplicate records"
                : "Insert all as new records"}
            </strong>
            <br />
            • Existing sample demonstration records will <strong>remain preserved</strong> and marked as sample data.
            <br />
            • Newly imported records will be classified as <strong>official imported records</strong>.
          </p>

          <div style={{ display: "flex", gap: 12, justifyContent: "center", marginTop: 20 }}>
            <button className="admin-btn admin-btn--ghost" onClick={() => setStep("preview")}>
              ← Back to Preview
            </button>
            <button className="admin-btn admin-btn--primary" onClick={handleExecuteImport}>
              ✓ Confirm & Execute Import
            </button>
          </div>
        </div>
      )}

      {/* ── Step 5: Done ─────────────────────────────────────────── */}
      {step === "done" && (
        <div className="upload-done">
          <div className="upload-done__icon">✅</div>
          <h2>Import Successful!</h2>
          <p>
            The database has been updated with the 38-column official schema:
            <br />
            <strong>{importResult.inserted}</strong> records inserted as new official records.
            <br />
            <strong>{importResult.updated}</strong> existing records updated.
            <br />
            {uploadType === "fpo" && <><strong>{importResult.cropRows || 0}</strong> crop/product rows saved under their FPO.<br /></>}
            <strong>{importResult.skipped}</strong> duplicates skipped.
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", marginTop: 16 }}>
            <button className="admin-btn admin-btn--primary" onClick={handleReset}>
              Upload Another File
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
