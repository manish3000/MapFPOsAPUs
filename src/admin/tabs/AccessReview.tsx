import { useEffect, useState } from "react"
import { rbacApi } from "../../lib/apiClient"
import MasterDataPanel from "../components/MasterDataPanel"

type Row = Record<string, unknown>
export default function AccessReview({ mode }: { mode: "registrations" | "alerts" }) {
  const [items, setItems] = useState<Row[]>([])
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [busy, setBusy] = useState("")
  const [thresholds, setThresholds] = useState<Record<string, number>>({ low: 20, medium: 50, high: 100, critical: 200 })
  const [organizations, setOrganizations] = useState<Record<string, unknown>[]>([])
  const [organizationLinks, setOrganizationLinks] = useState<Record<string, string>>({})
  async function reload() {
    try { const result = mode === "registrations" ? await rbacApi.registrations() : await rbacApi.alerts(); setItems(result.items || []); setError("") }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load review queue") }
  }
  useEffect(() => {
    void reload()
    if (mode === "registrations") void rbacApi.organizationOptions().then((result) => setOrganizations(result.items || [])).catch(() => undefined)
    if (mode === "alerts") void rbacApi.thresholds().then((result) => setThresholds(result.thresholds || {})).catch(() => undefined)
  }, [mode])
  const reviewedRegistrations = mode === "registrations"
    ? items.filter((row) => ["approved", "rejected"].includes(String(row.status || "").toLowerCase()))
    : []
  const reviewQueue = mode === "registrations"
    ? items.filter((row) => !["approved", "rejected"].includes(String(row.status || "").toLowerCase()))
    : items
  async function saveThresholds() {
    setBusy("thresholds")
    try { await rbacApi.updateThresholds(thresholds); setError("") }
    catch (e) { setError(e instanceof Error ? e.message : "Could not save thresholds") }
    finally { setBusy("") }
  }
  async function act(id: string, action: "approve" | "reject" | "info-required" | "approved" | "rejected" | "flagged") {
    const note = mode === "registrations" && action !== "approve"
      ? window.prompt(action === "reject" ? "Admin remarks for rejection:" : "What additional information should the organization provide?", "")
      : undefined
    if (mode === "registrations" && action !== "approve" && note === null) return
    setBusy(id)
    try {
      if (mode === "registrations") await rbacApi.registrationAction(id, action as "approve" | "reject" | "info-required", note || undefined, organizationLinks[id] || undefined)
      else await rbacApi.reviewAlert(id, action as "approved" | "rejected" | "flagged")
      setNotice(mode === "registrations"
        ? action === "approve" ? "Organization approved and verified. The applicant can now sign in and access their dashboard." : action === "reject" ? "Organization rejected; admin remarks saved." : "Additional information requested; remarks sent to the organization dashboard."
        : "Entry review saved.")
      await reload()
    } catch (e) { setNotice(""); setError(e instanceof Error ? e.message : "Action failed") }
    finally { setBusy("") }
  }
  return <section className="rbac-review"><div className="rbac-review-head"><div><span className="rbac-kicker">ADMIN REVIEW</span><h2>{mode === "registrations" ? "Registration requests" : "Abnormality monitoring"}</h2><p>{mode === "registrations" ? `${reviewQueue.length} requests awaiting review · ${reviewedRegistrations.length} reviewed` : `${items.length} entries in the review queue`}</p></div><button className="rbac-secondary" onClick={() => void reload()}>Refresh</button></div>
    {mode === "alerts" && <div className="rbac-thresholds"><strong>Deviation thresholds (%)</strong>{(["low", "medium", "high", "critical"] as const).map((key) => <label key={key}>{key}<input type="number" min="0" value={thresholds[key] ?? ""} onChange={(e) => setThresholds((old) => ({ ...old, [key]: Number(e.target.value) }))} /></label>)}<button className="rbac-secondary" disabled={busy === "thresholds"} onClick={() => void saveThresholds()}>{busy === "thresholds" ? "Saving…" : "Save thresholds"}</button></div>}
    {mode === "alerts" && <MasterDataPanel mode="review" />}
    {error && <div className="rbac-message rbac-error">{error}</div>}
    {notice && <div className="rbac-message rbac-success" role="status">{notice}</div>}
    {!reviewQueue.length && !error && mode === "alerts" && <div className="rbac-empty">Nothing to review right now.</div>}
    {!reviewQueue.length && !error && mode === "registrations" && !reviewedRegistrations.length && <div className="rbac-empty">No registration requests yet.</div>}
    {reviewQueue.length > 0 && <div className="rbac-table-wrap"><table className="rbac-table"><thead><tr>{(mode === "registrations" ? ["Organization", "Type", "Applicant", "District", "Registration details", "Submitted", "Actions"] : ["Organization", "Submitted by", "Field / value", "Previous / average", "Deviation", "Severity", "Status", "Review"]).map((head) => <th key={head}>{head}</th>)}</tr></thead><tbody>{reviewQueue.map((row, index) => { const id = String(row.id || row.entry_id || index); return <tr key={id}>{mode === "registrations" ? <><td>{String(row.organization_name || row.organizationName || "—")}<br /><small>{String(row.verification_status || "Pending")}</small></td><td>{String(row.organization_type || row.organizationType || "—")}</td><td>{String(row.full_name || row.fullName || row.email || "—")}<br />{String(row.email || "")}</td><td>{String(row.district || "—")}{row.block ? ` · ${String(row.block)}` : ""}</td><td>{String(row.legal_form || "Legal form not supplied")}<br />{String(row.registration_number || "No registration number")}<br />{String(row.contact_details || "No contact details")}<br /><small>{String(row.additional_info || row.admin_remarks || "")}</small><details><summary>Organization profile</summary><pre style={{ whiteSpace: "pre-wrap", maxWidth: 280 }}>{JSON.stringify(row.organization_profile || {}, null, 2)}</pre></details></td><td>{String(row.created_at || row.createdAt || "—")}</td><td className="rbac-actions"><select aria-label={`Link ${String(row.organization_name || "registration")} to organization`} value={organizationLinks[id] || ""} onChange={(event) => setOrganizationLinks((current) => ({ ...current, [id]: event.target.value }))}><option value="">Match or create automatically</option>{organizations.filter((organization) => String(organization.type || "").toUpperCase() === String(row.organization_type || row.organizationType || "").toUpperCase()).map((organization) => <option key={String(organization.id)} value={String(organization.id)}>{String(organization.name)}{organization.district ? ` · ${String(organization.district)}` : ""}</option>)}</select><button disabled={busy === id} onClick={() => void act(id, "approve")}>{busy === id ? "Approving…" : "Approve"}</button><button className="flag" disabled={busy === id} onClick={() => void act(id, "info-required")}>Request info</button><button className="danger" disabled={busy === id} onClick={() => void act(id, "reject")}>Reject</button></td></> : <><td>{String(row.organization_name || row.organizationName || "—")}</td><td>{String(row.submitted_by || row.username || "—")}</td><td>{String(row.field || "—")}: {row.unit === "KG" ? `${String(row.value_kg)} KG` : String(row.value ?? row.entered_quantity ?? "—")}</td><td>{String(row.previous_value ?? "—")} / {String(row.historical_average ?? row.average ?? "—")}{row.unit === "KG" ? " KG" : ""}</td><td>{row.deviation_pct == null ? "—" : `${String(row.deviation_pct)}%`}</td><td><span className={`rbac-severity severity-${String(row.severity || "low").toLowerCase()}`}>{String(row.severity || "Low")}</span></td><td>{String(row.review_status || row.status || "Pending")}</td><td className="rbac-actions"><button disabled={busy === id} onClick={() => void act(id, "approved")}>Approve</button><button className="danger" disabled={busy === id} onClick={() => void act(id, "rejected")}>Reject</button><button className="flag" disabled={busy === id} onClick={() => void act(id, "flagged")}>Flag</button></td></>}</tr> })}</tbody></table></div>}
    {mode === "registrations" && reviewedRegistrations.length > 0 && <section className="rbac-reviewed"><div className="rbac-reviewed__heading"><div><span className="rbac-kicker">HISTORY</span><h3>Reviewed registrations</h3></div><span>{reviewedRegistrations.length} records</span></div><div className="rbac-table-wrap"><table className="rbac-table"><thead><tr><th>Organization</th><th>Type</th><th>Applicant</th><th>Registration number</th><th>Submitted</th><th>Status</th></tr></thead><tbody>{reviewedRegistrations.map((row, index) => <tr key={String(row.id || index)}><td>{String(row.organization_name || row.organizationName || "—")}</td><td>{String(row.organization_type || row.organizationType || "—")}</td><td>{String(row.full_name || row.fullName || row.email || "—")}<br /><small>{String(row.email || "")}</small></td><td>{String(row.registration_number || "—")}</td><td>{String(row.created_at || row.createdAt || "—")}</td><td><span className={`rbac-registration-status rbac-registration-status--${String(row.status).toLowerCase()}`}>{String(row.status).toLowerCase() === "approved" ? "Approved" : "Rejected"}</span>{row.admin_remarks ? <small className="rbac-reviewed__remarks">Remarks: {String(row.admin_remarks)}</small> : null}</td></tr>)}</tbody></table></div></section>}
  </section>
}
