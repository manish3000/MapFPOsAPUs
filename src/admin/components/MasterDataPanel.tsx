import { useEffect, useState } from "react"
import { masterApi } from "../../lib/apiClient"
import { refreshAdminRecords, refreshAuditLogs } from "../adminStore"
import BulkWorkbookPreview, { type WorkbookValidation } from "./BulkWorkbookPreview"

function downloadImportAudit(summary: Record<string, unknown>) {
  const rows: string[][] = [["Record type", "Status", "Excel row", "Record ID", "Details"]]
  for (const group of ["fpos", "details"] as const) {
    const counts = summary[group] as Record<string, unknown> | undefined
    for (const status of ["inserted", "updated", "unchanged", "skipped", "conflicting"] as const) {
      rows.push([group === "fpos" ? "FPO" : "Crop/product", status, "", "", String(counts?.[status] ?? 0)])
    }
  }
  const validation = summary.validation as WorkbookValidation | undefined
  for (const item of validation?.rejected_rows ?? []) {
    rows.push(["Row", "rejected", String(item.row), String(item.fpo_id ?? item.detail_id ?? ""), (item.errors ?? []).map(error => `${error.field}: ${error.message}`).join("; ")])
  }
  for (const item of validation?.warnings ?? []) {
    rows.push(["Row", "warning", String(item.row), String(item.fpo_id ?? item.detail_id ?? ""), (item.warnings ?? []).map(warning => `${warning.field}: ${warning.message}`).join("; ")])
  }
  const verification = summary.post_import_verification as Record<string, unknown> | undefined
  if (verification) rows.push(["Verification", verification.passed ? "passed" : "failed", "", "", JSON.stringify(verification)])
  const csv = rows.map(row => row.map(value => `"${value.replace(/"/g, '""')}"`).join(",")).join("\r\n")
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }))
  const link = document.createElement("a")
  link.href = url; link.download = "fpo-apu-import-audit.csv"; link.click(); URL.revokeObjectURL(url)
}

export default function MasterDataPanel({ mode, selectedFile }: { mode: "import" | "review"; selectedFile?: File | null }) {
  const [file, setFile] = useState<File | null>(selectedFile ?? null)
  const [summary, setSummary] = useState<Record<string, unknown> | null>(null)
  const [items, setItems] = useState<Record<string, unknown>[]>([])
  const [history, setHistory] = useState<Record<string, unknown>[]>([])
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [approved, setApproved] = useState(false)
  const [query, setQuery] = useState("")
  const [status, setStatus] = useState("pending")
  const [category, setCategory] = useState("all")
  const [page, setPage] = useState(0)
  const [tab, setTab] = useState("Issues")
  const [evidence, setEvidence] = useState<Record<string, unknown>[]>([])
  useEffect(() => {
    setFile(selectedFile || null); setSummary(null); setError(""); setApproved(false)
  }, [selectedFile])
  async function reload() {
    try { const [issues, imports] = await Promise.all([masterApi.quality(), masterApi.imports()]); setItems(issues.items); setHistory(imports.items); setError("") }
    catch (error) { setError(error instanceof Error ? error.message : "Could not load master data") }
  }
  useEffect(() => { if (mode === "review") void reload() }, [mode])
  useEffect(() => { if (tab !== "Issues") void masterApi.evidence(tab).then(result => setEvidence(result.items)).catch(error => setError(String(error))) }, [tab])
  async function importFile(dryRun: boolean) {
    if (!file || busy) return
    if (!dryRun && (!approved || !summary?.approval_token)) { setError("Preview this file and approve the reviewed changes before importing."); return }
    setBusy(true); setError("")
    if (dryRun) setApproved(false)
    try {
      const result = await masterApi.import(file, dryRun, dryRun ? undefined : { approved, previewToken: String(summary!.approval_token) })
      setSummary(result)
      if (!dryRun) {
        setApproved(false)
        try { await refreshAdminRecords(true, { throwOnError: true }); await refreshAuditLogs() }
        catch { setError("The import was committed, but the dashboard refresh failed. Refresh the page to load the saved records; do not repeat the import.") }
      }
    }
    catch (error) { setError(error instanceof Error ? error.message : "Import failed") }
    finally { setBusy(false) }
  }
  async function review(item: Record<string, unknown>, nextStatus: string) {
    const note = window.prompt("Record your review decision and supporting evidence:", "")
    if (!note?.trim()) return
    setBusy(true)
    try { await masterApi.review(String(item.id), nextStatus, note); await reload(); await refreshAdminRecords(true) }
    catch (error) { setError(error instanceof Error ? error.message : "Review failed") }
    finally { setBusy(false) }
  }
  const visible = items.filter(item => (status === "all" || item.status === status) && (category === "all" || item.category === category) && JSON.stringify(item).toLowerCase().includes(query.toLowerCase()))
  const result = summary || (history[0]?.summary as Record<string, unknown> | undefined)
  const validation = summary?.validation as WorkbookValidation | undefined
  const canApply = Boolean(file && !busy && approved && summary?.dry_run === true && summary.approval_token && validation && validation.accepted_rows > 0)
  return <section className="admin-field-group" style={{ marginBottom: 24 }}><h2>{mode === "import" ? "Bulk Excel upload: FPOs, crops & products" : "Master data quality and review"}</h2><p className="crop-detail-note">Automatic mapping · Stable IDs · KG quantities · Admin approval before saving</p>
    {error && <p className="rbac-message rbac-error" role="alert">{error}</p>}
    {mode === "import" && <>
      <label className="admin-field">FPO workbook (.xlsx)
        <span style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span className="admin-btn admin-btn--secondary" style={{ position: "relative", overflow: "hidden" }}>
            {file ? "Change workbook" : "Choose workbook"}
            <input type="file" accept=".xlsx" aria-label="Choose or change master workbook" disabled={busy}
              style={{ position: "absolute", inset: 0, opacity: 0, width: "100%", height: "100%", cursor: busy ? "wait" : "pointer" }}
              onChange={event => {
                const nextFile = event.currentTarget.files?.[0]
                event.currentTarget.value = ""
                if (!nextFile) return
                setFile(nextFile); setSummary(null); setError(""); setApproved(false)
              }} />
          </span>
          <span role="status" style={{ overflowWrap: "anywhere" }}>{file ? file.name : "No workbook selected"}</span>
        </span>
      </label>
      <div className="admin-form-actions"><button className="admin-btn admin-btn--secondary" disabled={!file || busy} onClick={() => void importFile(true)}>{busy ? "Processing…" : "Preview import"}</button></div>
      {validation && <BulkWorkbookPreview validation={validation} changes={summary?.changes as Parameters<typeof BulkWorkbookPreview>[0]["changes"]} />}
      {summary?.dry_run === true && <div className="bulk-admin-approval">
        <label><input type="checkbox" checked={approved} disabled={busy || !validation?.accepted_rows} onChange={event => setApproved(event.target.checked)} /> I have reviewed the changes, rejected rows and warnings, and approve importing the accepted rows.</label>
        <button type="button" className="admin-btn admin-btn--primary" disabled={!canApply} onClick={() => void importFile(false)}>{busy ? "Importing…" : "Approve & import accepted rows"}</button>
      </div>}
      {summary?.dry_run === false && <p role="status">Import committed. The registry, forms, map, filters and analytics use the refreshed database records.</p>}
      <p className="crop-detail-note">Preview changes are rolled back. Approval applies only to this file and reviewed plan for 30 minutes. Import saves all accepted records together; a failure rolls back the transaction.</p></>}
    {result && <div><h3>{summary?.dry_run ? "Import preview" : "Latest migration summary"}</h3>{result.unique_fpos != null && <p>{String(result.unique_fpos)} unique FPOs, matched by registration number, FPO name and district. Original master IDs and crop rows are retained.</p>}<table className="admin-table"><thead><tr><th>Records</th>{["Inserted", "Updated", "Unchanged", "Skipped", "Conflicting"].map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>{["fpos", "details"].map(key => <tr key={key}><td>{key === "fpos" ? "FPOs" : "Crop / products"}</td>{["inserted", "updated", "unchanged", "skipped", "conflicting"].map(field => <td key={field}>{String((result[key] as Record<string, unknown> | undefined)?.[field] ?? 0)}</td>)}</tr>)}</tbody></table><p className="crop-detail-note">Approved nonblank values update matching records. Blank and N/A cells preserve existing data; unresolved identity conflicts are excluded. Pending identity matches: {String(result.pending_identity_matches ?? 0)}.</p>{Boolean(result.post_import_verification) && <p role="status">Database verification: {((result.post_import_verification as Record<string, unknown>).passed) ? "passed" : "failed"}.</p>}<button className="admin-btn admin-btn--secondary" onClick={() => downloadImportAudit(result)}>Download audit report (CSV)</button> <button className="admin-btn admin-btn--ghost" onClick={() => { const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: "application/json" })); const link = document.createElement("a"); link.href = url; link.download = "master-migration-summary.json"; link.click(); URL.revokeObjectURL(url) }}>Download full summary (JSON)</button></div>}
    {mode === "review" && <><div className="admin-form-actions">{["Issues", "Data Quality", "Audit Log", "Source Additional"].map(name => <button key={name} className="admin-btn admin-btn--secondary" aria-pressed={tab === name} onClick={() => { setTab(name); setPage(0) }}>{name}</button>)}</div>{tab === "Issues" ? <><div className="admin-field-group__grid"><input className="admin-input" placeholder="Search FPO, field or source issue…" aria-label="Search data quality issues" value={query} onChange={event => { setQuery(event.target.value); setPage(0) }} /><select className="admin-input" aria-label="Issue status" value={status} onChange={event => { setStatus(event.target.value); setPage(0) }}>{["pending", "resolved", "rejected", "all"].map(value => <option key={value}>{value}</option>)}</select><select className="admin-input" aria-label="Issue category" value={category} onChange={event => { setCategory(event.target.value); setPage(0) }}>{["all", ...new Set(items.map(item => String(item.category)))].map(value => <option key={value}>{value}</option>)}</select></div><p>{visible.length} records</p>{visible.slice(page * 20, (page + 1) * 20).map(item => <article className="crop-detail-card" key={String(item.id)}><header><strong>{String(item.category).replace(/_/g, " ")}</strong><small>{String(item.fpo_id || item.detail_row_id || "Pending identity")} · {String(item.status)}</small></header><p>{String(item.message)}</p><details><summary>Source evidence and conflicting values</summary><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 12 }}>{JSON.stringify(item.payload, null, 2)}</pre></details>{item.status === "pending" && <div className="admin-form-actions"><button className="admin-btn admin-btn--secondary" disabled={busy || item.category === "pending_identity"} onClick={() => void review(item, "resolved")}>Resolve with note</button><button className="admin-btn admin-btn--ghost" disabled={busy} onClick={() => void review(item, "rejected")}>Reject with note</button></div>}</article>)}</> : <div style={{ overflowX: "auto" }}>{evidence.slice(page * 20, (page + 1) * 20).map((row, index) => <pre className="crop-detail-card" style={{ whiteSpace: "pre-wrap" }} key={index}>Row {String(row.row)}: {JSON.stringify(row.cells)}</pre>)}</div>}<div className="admin-form-actions"><button disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page + 1}</span><button disabled={(page + 1) * 20 >= (tab === "Issues" ? visible.length : evidence.length)} onClick={() => setPage(page + 1)}>Next</button><button disabled={busy} onClick={() => void reload()}>Refresh</button></div></>}
  </section>
}
