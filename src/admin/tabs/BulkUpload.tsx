// ── Bulk Upload Tab ─────────────────────────────────────────────────
// Multi-step CSV upload with column mapping, validation, duplicate detection,
// error preview, inline editing, and confirmed import.

import { useState, useRef, useMemo } from "react"
import { useAdminStore, bulkImportFPOs, bulkImportAPUs } from "../adminStore"
import {
  parseCSV,
  autoMapColumns,
  processUploadData,
  rowsToFPORecords,
  rowsToAPURecords,
  downloadCSV,
  getFPOTemplate,
  getAPUTemplate,
} from "../csvParser"
import type { BulkUploadRow, ColumnMapping } from "../adminTypes"

type UploadStep = "upload" | "mapping" | "preview" | "done"

const FPO_FIELDS = [
  { key: "", label: "— Skip —" },
  { key: "fpoName", label: "FPO Name *" },
  { key: "stateName", label: "State Name *" },
  { key: "district", label: "District *" },
  { key: "programmeName", label: "Programme Name" },
  { key: "resourceInstitution", label: "Resource Institution" },
  { key: "legalForm", label: "Legal Form" },
  { key: "registrationNumber", label: "Registration Number" },
  { key: "registrationDate", label: "Registration Date" },
  { key: "fpoAddress", label: "FPO Address" },
  { key: "contactDetails", label: "Contact Details" },
  { key: "majorCrops", label: "Major Crops" },
  { key: "latitude", label: "Latitude" },
  { key: "longitude", label: "Longitude" },
  { key: "members", label: "Members" },
  { key: "healthScore", label: "Health Score" },
  { key: "officer", label: "Officer" },
  { key: "phone", label: "Phone" },
]

const APU_FIELDS = [
  { key: "", label: "— Skip —" },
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
  const [headers, setHeaders] = useState<string[]>([])
  const [rawRows, setRawRows] = useState<string[][]>([])
  const [columnMappings, setColumnMappings] = useState<ColumnMapping[]>([])
  const [previewRows, setPreviewRows] = useState<BulkUploadRow[]>([])
  const [importCount, setImportCount] = useState(0)
  const [previewFilter, setPreviewFilter] = useState<"all" | "errors" | "duplicates" | "valid">("all")

  // ── Step 1: File Upload ───────────────────────────────────────────
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setFileName(file.name)
    const reader = new FileReader()
    reader.onload = (ev) => {
      const text = ev.target?.result as string
      const { headers: h, rows } = parseCSV(text)
      setHeaders(h)
      setRawRows(rows)
      const mappings = autoMapColumns(h, uploadType)
      setColumnMappings(mappings)
      setStep("mapping")
    }
    reader.readAsText(file)
  }

  // ── Step 2: Column Mapping ────────────────────────────────────────
  const handleMappingChange = (index: number, targetField: string) => {
    setColumnMappings((prev) =>
      prev.map((cm, i) =>
        i === index ? { ...cm, targetField, matched: targetField !== "" } : cm
      )
    )
  }

  const handleProceedToPreview = () => {
    const validated = processUploadData(rawRows, columnMappings, uploadType, fpos, apus)
    setPreviewRows(validated)
    setStep("preview")
  }

  const mappedCount = columnMappings.filter((c) => c.matched).length
  const fields = uploadType === "fpo" ? FPO_FIELDS : APU_FIELDS

  // ── Step 3: Preview & Edit ────────────────────────────────────────
  const filteredPreview = useMemo(() => {
    switch (previewFilter) {
      case "errors":
        return previewRows.filter((r) => r.errors.some((e) => e.severity === "error"))
      case "duplicates":
        return previewRows.filter((r) => r.isDuplicate)
      case "valid":
        return previewRows.filter(
          (r) => !r.isDuplicate && !r.errors.some((e) => e.severity === "error")
        )
      default:
        return previewRows
    }
  }, [previewRows, previewFilter])

  const errorCount = previewRows.filter((r) => r.errors.some((e) => e.severity === "error")).length
  const dupeCount = previewRows.filter((r) => r.isDuplicate).length
  const validCount = previewRows.filter(
    (r) => !r.isDuplicate && !r.errors.some((e) => e.severity === "error")
  ).length
  const selectedCount = previewRows.filter((r) => r.selected).length

  const handleToggleRow = (rowIndex: number) => {
    setPreviewRows((prev) =>
      prev.map((r) =>
        r.rowIndex === rowIndex ? { ...r, selected: !r.selected } : r
      )
    )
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
      prev.map((r) =>
        r.rowIndex === rowIndex
          ? { ...r, data: { ...r.data, [field]: value } }
          : r
      )
    )
  }

  const handleImport = () => {
    const selected = previewRows.filter((r) => r.selected)
    let count = 0
    if (uploadType === "fpo") {
      const records = rowsToFPORecords(previewRows)
      count = bulkImportFPOs(records)
    } else {
      const records = rowsToAPURecords(previewRows)
      count = bulkImportAPUs(records)
    }
    setImportCount(count)
    setStep("done")
  }

  const handleReset = () => {
    setStep("upload")
    setFileName("")
    setHeaders([])
    setRawRows([])
    setColumnMappings([])
    setPreviewRows([])
    setImportCount(0)
    if (fileRef.current) fileRef.current.value = ""
  }

  const handleDownloadTemplate = () => {
    const csv = uploadType === "fpo" ? getFPOTemplate() : getAPUTemplate()
    downloadCSV(csv, `${uploadType}-template.csv`)
  }

  // ── Render ────────────────────────────────────────────────────────
  return (
    <div className="admin-tab-content">
      {/* Progress Steps */}
      <div className="upload-steps">
        {["upload", "mapping", "preview", "done"].map((s, i) => (
          <div
            key={s}
            className={`upload-step ${
              step === s ? "upload-step--active" : ""
            } ${
              ["upload", "mapping", "preview", "done"].indexOf(step) > i
                ? "upload-step--done"
                : ""
            }`}
          >
            <span className="upload-step__num">{i + 1}</span>
            <span className="upload-step__label">
              {s === "upload" ? "Upload File" : s === "mapping" ? "Map Columns" : s === "preview" ? "Preview & Validate" : "Done"}
            </span>
          </div>
        ))}
      </div>

      {/* ── Step 1: Upload ───────────────────────────────────────── */}
      {step === "upload" && (
        <div className="upload-zone-wrapper">
          <div className="upload-type-toggle">
            <button
              className={`upload-type-btn ${uploadType === "fpo" ? "upload-type-btn--active" : ""}`}
              onClick={() => setUploadType("fpo")}
            >
              🌿 FPO Records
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
            <h3>Drop CSV/Excel file here or click to browse</h3>
            <p>Supports .csv files with header row. Max 5,000 rows.</p>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={handleFileSelect}
              style={{ display: "none" }}
            />
          </div>

          <div className="upload-template-bar">
            <span>Need a template?</span>
            <button className="admin-btn admin-btn--secondary" onClick={handleDownloadTemplate}>
              📥 Download {uploadType.toUpperCase()} Template CSV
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
              {rawRows.length} data rows detected · {mappedCount} of {headers.length} columns mapped
            </p>
          </div>

          <div className="mapping-grid">
            {columnMappings.map((cm, i) => (
              <div key={i} className={`mapping-row ${cm.matched ? "mapping-row--matched" : ""}`}>
                <div className="mapping-source">
                  <span className="mapping-source__label">CSV Column:</span>
                  <strong>{cm.sourceColumn}</strong>
                  <small className="mapping-source__preview">
                    Preview: {rawRows[0]?.[i] || "—"}
                  </small>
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
              Preview Data →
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
              <span>Valid</span>
            </div>
            <div className="preview-stat preview-stat--error">
              <strong>{errorCount}</strong>
              <span>Errors</span>
            </div>
            <div className="preview-stat preview-stat--dupe">
              <strong>{dupeCount}</strong>
              <span>Duplicates</span>
            </div>
            <div className="preview-stat preview-stat--selected">
              <strong>{selectedCount}</strong>
              <span>Selected</span>
            </div>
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
            <button
              className={`preview-filter-btn preview-filter-btn--error ${previewFilter === "errors" ? "preview-filter-btn--active" : ""}`}
              onClick={() => setPreviewFilter("errors")}
            >
              ✗ Errors ({errorCount})
            </button>
            <button
              className={`preview-filter-btn preview-filter-btn--dupe ${previewFilter === "duplicates" ? "preview-filter-btn--active" : ""}`}
              onClick={() => setPreviewFilter("duplicates")}
            >
              ⊘ Duplicates ({dupeCount})
            </button>
            <div style={{ flex: 1 }} />
            <label className="preview-select-all">
              <input
                type="checkbox"
                checked={selectedCount === validCount && validCount > 0}
                onChange={(e) => handleToggleAll(e.target.checked)}
              />
              Select all valid
            </label>
          </div>

          <div className="admin-table-wrap" style={{ maxHeight: 400 }}>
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
                  <th>Status</th>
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
                              onChange={(e) =>
                                handleEditCell(row.rowIndex, cm.targetField, e.target.value)
                              }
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
                      {row.isDuplicate && (
                        <span className="preview-badge preview-badge--dupe" title={`Duplicate of: ${row.duplicateOf}`}>
                          ⊘ Duplicate
                        </span>
                      )}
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
              onClick={handleImport}
              disabled={selectedCount === 0}
            >
              📥 Import {selectedCount} Records
            </button>
          </div>
        </div>
      )}

      {/* ── Step 4: Done ─────────────────────────────────────────── */}
      {step === "done" && (
        <div className="upload-done">
          <div className="upload-done__icon">✅</div>
          <h2>Import Complete!</h2>
          <p>
            Successfully imported <strong>{importCount}</strong> {uploadType.toUpperCase()} records.
            They are now live on the public dashboard and map.
          </p>
          <button className="admin-btn admin-btn--primary" onClick={handleReset}>
            Upload Another File
          </button>
        </div>
      )}
    </div>
  )
}
