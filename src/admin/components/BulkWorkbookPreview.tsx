export interface WorkbookIssue {
  row: number
  fpo_id?: string
  detail_id?: string
  data: Record<string, unknown>
  errors?: { field: string; message: string }[]
  warnings?: { field: string; message: string }[]
}
export interface WorkbookValidation {
  total_rows: number
  accepted_rows: number
  rejected_rows: WorkbookIssue[]
  warnings: WorkbookIssue[]
  preview: { row: number; data: Record<string, unknown> }[]
  column_mappings: { source: string; target: string; field: string }[]
}

export function rejectedRowsCsv(rows: WorkbookIssue[]): string {
  const headers = Array.from(new Set(rows.flatMap(row => Object.keys(row.data))))
  const cell = (value: unknown) => {
    const text = String(value ?? "")
    return `"${(/^[\s]*[=+@-]/.test(text) ? "'" + text : text).replace(/"/g, '""')}"`
  }
  return "\uFEFF" + [
    ["Excel row", ...headers, "Validation errors"].map(cell).join(","),
    ...rows.map(row => [row.row, ...headers.map(header => row.data[header]), (row.errors || []).map(error => `${error.field}: ${error.message}`).join("; ")].map(cell).join(",")),
  ].join("\r\n")
}

function downloadRejected(rows: WorkbookIssue[]) {
  const url = URL.createObjectURL(new Blob([rejectedRowsCsv(rows)], { type: "text/csv;charset=utf-8" }))
  const link = document.createElement("a")
  link.href = url; link.download = "bulk-upload-rejected-rows.csv"; link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function BulkWorkbookPreview({ validation, changes }: { validation: WorkbookValidation; changes?: { entity: string; id: string; fields: Record<string, { existing: unknown; incoming: unknown }> }[] }) {
  const columns = ["FPO Name", "District", "Crop", "Working Product Name", "Available Quantity (kg)", "Produce Quantity (kg)", "Processing Facility (Y/N)", "Willing for Pilot / Contract Farming (Y/N)", "Status"]
  return <div className="bulk-workbook-preview">
    <div className="preview-summary" aria-live="polite">
      <div className="preview-stat"><strong>{validation.total_rows}</strong><span>Source rows</span></div>
      <div className="preview-stat preview-stat--valid"><strong>{validation.accepted_rows}</strong><span>Accepted crop rows</span></div>
      <div className="preview-stat"><strong>{validation.rejected_rows.length}</strong><span>Rejected rows</span></div>
      <div className="preview-stat"><strong>{validation.warnings.length}</strong><span>Rows with warnings</span></div>
    </div>
    <p>Only accepted rows will be imported. Blank and N/A cells preserve existing values. Crops and products stay linked to their FPO; quantities are stored in KG.</p>
    <details><summary>Automatic column mapping ({validation.column_mappings.length} columns)</summary><div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Excel column</th><th>Mapped field</th></tr></thead><tbody>{validation.column_mappings.map((mapping, index) => <tr key={index}><td>{mapping.source}</td><td>{mapping.field}</td></tr>)}</tbody></table></div></details>
    <h3>Standardized upload preview</h3>
    <p className="crop-detail-note">Showing the first {validation.preview.length} accepted rows. All {validation.accepted_rows} accepted rows are included in the import plan.</p>
    <div className="admin-table-wrap" style={{ maxHeight: 360 }}><table className="admin-table admin-table--compact"><thead><tr><th>Excel row</th>{columns.map(column => <th key={column}>{column}</th>)}</tr></thead><tbody>{validation.preview.map(row => <tr key={row.row}><td>{row.row}</td>{columns.map(column => <td key={column}>{String(row.data[column] ?? "—")}</td>)}</tr>)}</tbody></table></div>
    {Boolean(changes?.length) && <details><summary>Review changes to existing records ({changes!.length})</summary><div className="admin-table-wrap" style={{ maxHeight: 320 }}><table className="admin-table"><thead><tr><th>Record</th><th>Field</th><th>Current value</th><th>Incoming value</th></tr></thead><tbody>{changes!.flatMap(change => Object.entries(change.fields).filter(([field]) => field !== "source_data").map(([field, value]) => <tr key={`${change.entity}-${change.id}-${field}`}><td>{change.entity} {change.id}</td><td>{field}</td><td>{String(value.existing ?? "—")}</td><td>{String(value.incoming ?? "—")}</td></tr>))}</tbody></table></div></details>}
    {validation.rejected_rows.length > 0 && <details open><summary>Rejected rows ({validation.rejected_rows.length})</summary><button type="button" className="admin-btn admin-btn--secondary" onClick={() => downloadRejected(validation.rejected_rows)}>Download rejected rows with errors</button><div className="admin-table-wrap" style={{ maxHeight: 260 }}><table className="admin-table"><thead><tr><th>Excel row</th><th>FPO</th><th>Errors</th></tr></thead><tbody>{validation.rejected_rows.map((row, index) => <tr key={index}><td>{row.row}</td><td>{String(row.data["FPO Name"] || row.fpo_id || "—")}</td><td>{row.errors?.map(error => `${error.field}: ${error.message}`).join("; ")}</td></tr>)}</tbody></table></div></details>}
    {validation.warnings.length > 0 && <details><summary>Validation warnings ({validation.warnings.length} rows)</summary><ul>{validation.warnings.map((row, index) => <li key={index}>Row {row.row}: {row.warnings?.map(warning => `${warning.field}: ${warning.message}`).join("; ")}</li>)}</ul></details>}
  </div>
}
