import { useEffect, useState } from "react"
import type { FPORecord } from "../adminTypes"
import { fromApi, toApi, refreshOrganizationRecord } from "../adminStore"
import { rbacApi } from "../../lib/apiClient"
import FPOFormSections, { MASTER_FORM_SECTIONS } from "./FPOFormSections"

export default function FPOOrganizationProfile() {
  const [value, setValue] = useState<Partial<FPORecord>>({})
  const [saved, setSaved] = useState("")
  const [section, setSection] = useState<string>("A")
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)
  const dirty = saved !== "" && saved !== JSON.stringify(value)
  useEffect(() => { void rbacApi.myOrganization().then(raw => { const record = fromApi(raw) as Partial<FPORecord>; setValue(record); setSaved(JSON.stringify(record)) }).catch(error => setMessage(String(error))) }, [])
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = "" }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])
  async function save() {
    setBusy(true); setMessage("")
    try {
      if (!value.fpoName?.trim() || !value.district?.trim()) throw new Error("FPO name and district are required.")
      const previous = JSON.parse(saved) as Partial<FPORecord>
      if ((value.members !== previous.members || value.womenMembers !== previous.womenMembers) && (value.womenMembers ?? 0) > (value.members ?? 0)) throw new Error("Women members cannot exceed total membership.")
      const changed = Object.fromEntries(Object.entries(value).filter(([key, entry]) => JSON.stringify(entry) !== JSON.stringify(previous[key as keyof FPORecord])))
      const record = fromApi(await rbacApi.updateMyOrganization(toApi(changed))) as Partial<FPORecord>
      setValue(record); setSaved(JSON.stringify(record)); setMessage("Profile saved. Crop and quantity changes await admin review.")
      if (record.id) await refreshOrganizationRecord("FPO", record.id)
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save profile") }
    finally { setBusy(false) }
  }
  return <section className="rbac-org-profile"><div className="rbac-org-profile__heading"><div><h2>FPO registration and data entry</h2><p>Master ID: {value.externalFpoId || "Pending"} · {dirty ? "Unsaved changes" : "Saved values"}</p></div></div><div className="rbac-org-profile__layout"><aside className="rbac-org-profile__sidebar">{MASTER_FORM_SECTIONS.map((item, index) => <button key={item.id} type="button" className={`rbac-org-profile__section-link ${item.id === section ? "is-active" : ""}`} onClick={() => setSection(item.id)}><span>{index + 1}</span>{item.title}</button>)}</aside><form className="rbac-org-profile__form" onSubmit={event => { event.preventDefault(); void save() }}><FPOFormSections value={value} onChange={setValue} section={section} /><p role="status">{message}</p><button className="rbac-primary" disabled={busy || !saved} type="submit">{busy ? "Saving…" : "Save changes"}</button></form></div></section>
}
