import { useEffect, useState } from "react"
import { masterApi } from "../../lib/apiClient"
import { refreshAdminRecords, refreshAuditLogs } from "../adminStore"

export default function MasterDataPanel({ mode, selectedFile }: { mode: "import" | "review"; selectedFile?: File | null }) {
  const [file, setFile] = useState<File | null>(null)
  const [summary, setSummary] = useState<Record<string, unknown> | null>(null)
  const [items, setItems] = useState<Record<string, unknown>[]>([])
  const [history, setHistory] = useState<Record<string, unknown>[]>([])
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState("")
  const [status, setStatus] = useState("pending")
  const [category, setCategory] = useState("all")
  const [page, setPage] = useState(0)
  const [tab, setTab] = useState("Issues")
  const [evidence, setEvidence] = useState<Record<string, unknown>[]>([])
  useEffect(() => {
    setFile(selectedFile || null); setSummary(null); setError("")
  }, [selectedFile])
  async function reload() {
    try { const [issues, imports] = await Promise.all([masterApi.quality(), masterApi.imports()]); setItems(issues.items); setHistory(imports.items); setError("") }
    catch (error) { setError(error instanceof Error ? error.message : "Could not load master data") }
  }
  useEffect(() => { void reload() }, [])
  useEffect(() => { if (tab !== "Issues") void masterApi.evidence(tab).then(result => setEvidence(result.items)).catch(error => setError(String(error))) }, [tab])
  async function importFile(dryRun: boolean) {
    if (!file) return
    setBusy(true); setError("")
    try { const result = await masterApi.import(file, dryRun); setSummary(result); if (!dryRun) { await refreshAdminRecords(true); await refreshAuditLogs(); await reload() } }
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
  return <section className="admin-field-group" style={{ marginBottom: 24 }}><h2>{mode === "import" ? "Cleaned FPO master import" : "Master data quality and review"}</h2><p className="crop-detail-note">FPO Master → Crop Product Details · Stable IDs · KG quantities · Existing values protected</p>
    {error && <p className="rbac-message rbac-error" role="alert">{error}</p>}
    {mode === "import" && <><label className="admin-field">Cleaned master workbook (.xlsx)<input type="file" accept=".xlsx" disabled={busy} onChange={event => { setFile(event.target.files?.[0] || null); setSummary(null) }} /></label><div className="admin-form-actions"><button className="admin-btn admin-btn--secondary" disabled={!file || busy} onClick={() => void importFile(true)}>{busy ? "Processing…" : "Preview import"}</button><button className="admin-btn admin-btn--primary" disabled={!file || busy || !summary || summary.dry_run !== true || Boolean(summary.already_imported)} onClick={() => void importFile(false)}>Apply previewed import</button></div><p className="crop-detail-note">Preview rolls back its transaction. Apply creates a backup and commits all records together. Repeating an identical workbook leaves the database unchanged.</p></>}
    {summary?.already_imported === true && <p role="status">This workbook was already imported. No records were changed.</p>}{result && <div><h3>{summary?.dry_run ? "Import preview" : "Latest migration summary"}</h3>{result.unique_fpos != null && <p>{String(result.unique_fpos)} unique FPOs, grouped by registration number and FPO name. Original master IDs and crop rows are retained.</p>}<table className="admin-table"><thead><tr><th>Records</th>{["Inserted", "Updated", "Unchanged", "Skipped", "Conflicting"].map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>{["fpos", "details"].map(key => <tr key={key}><td>{key === "fpos" ? "FPOs" : "Crop / products"}</td>{["inserted", "updated", "unchanged", "skipped", "conflicting"].map(field => <td key={field}>{String((result[key] as Record<string, unknown> | undefined)?.[field] ?? 0)}</td>)}</tr>)}</tbody></table><p className="crop-detail-note">Conflicts can also occur on updated records; populated existing values are retained. Pending identity matches: {String(result.pending_identity_matches ?? 0)}.</p><button className="admin-btn admin-btn--ghost" onClick={() => { const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: "application/json" })); const link = document.createElement("a"); link.href = url; link.download = "master-migration-summary.json"; link.click(); URL.revokeObjectURL(url) }}>Download summary</button></div>}
    {mode === "review" && <><div className="admin-form-actions">{["Issues", "Data Quality", "Audit Log", "Source Additional"].map(name => <button key={name} className="admin-btn admin-btn--secondary" aria-pressed={tab === name} onClick={() => { setTab(name); setPage(0) }}>{name}</button>)}</div>{tab === "Issues" ? <><div className="admin-field-group__grid"><input className="admin-input" placeholder="Search FPO, field or source issue…" aria-label="Search data quality issues" value={query} onChange={event => { setQuery(event.target.value); setPage(0) }} /><select className="admin-input" aria-label="Issue status" value={status} onChange={event => { setStatus(event.target.value); setPage(0) }}>{["pending", "resolved", "rejected", "all"].map(value => <option key={value}>{value}</option>)}</select><select className="admin-input" aria-label="Issue category" value={category} onChange={event => { setCategory(event.target.value); setPage(0) }}>{["all", ...new Set(items.map(item => String(item.category)))].map(value => <option key={value}>{value}</option>)}</select></div><p>{visible.length} records</p>{visible.slice(page * 20, (page + 1) * 20).map(item => <article className="crop-detail-card" key={String(item.id)}><header><strong>{String(item.category).replace(/_/g, " ")}</strong><small>{String(item.fpo_id || item.detail_row_id || "Pending identity")} · {String(item.status)}</small></header><p>{String(item.message)}</p><details><summary>Source evidence and conflicting values</summary><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 12 }}>{JSON.stringify(item.payload, null, 2)}</pre></details>{item.status === "pending" && <div className="admin-form-actions"><button className="admin-btn admin-btn--secondary" disabled={busy || item.category === "pending_identity"} onClick={() => void review(item, "resolved")}>Resolve with note</button><button className="admin-btn admin-btn--ghost" disabled={busy} onClick={() => void review(item, "rejected")}>Reject with note</button></div>}</article>)}</> : <div style={{ overflowX: "auto" }}>{evidence.slice(page * 20, (page + 1) * 20).map((row, index) => <pre className="crop-detail-card" style={{ whiteSpace: "pre-wrap" }} key={index}>Row {String(row.row)}: {JSON.stringify(row.cells)}</pre>)}</div>}<div className="admin-form-actions"><button disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page + 1}</span><button disabled={(page + 1) * 20 >= (tab === "Issues" ? visible.length : evidence.length)} onClick={() => setPage(page + 1)}>Next</button><button disabled={busy} onClick={() => void reload()}>Refresh</button></div></>}
  </section>
}
