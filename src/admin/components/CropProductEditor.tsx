import { useId, useRef } from "react"
import type { CropProductDetail } from "../adminTypes"
import { COMMON_CROPS } from "./geoData"

type Props = { value: CropProductDetail[]; onChange: (rows: CropProductDetail[]) => void; idPrefix?: string; quantitiesOnly?: boolean; admin?: boolean }
export default function CropProductEditor({ value, onChange, idPrefix = "FPO", quantitiesOnly = false, admin = false }: Props) {
  const listId = useId()
  const baseline = useRef(new Map<string, [number | null, number | null]>())
  for (const row of value) if (!baseline.current.has(row.detailRowId)) baseline.current.set(row.detailRowId, [row.availableQuantityKg, row.produceQuantityKg])
  const update = (id: string, patch: Partial<CropProductDetail>) => onChange(value.flatMap(row => row.detailRowId !== id ? [row] : patch.isActive === false && !row.fpoId ? [] : [{ ...row, ...patch }]))
  function mass(row: CropProductDetail, field: "available" | "produce", input: string, unit: number) {
    const amount = input === "" ? null : Number(input) * unit
    update(row.detailRowId, field === "available" ? { availableQuantityKg: amount, availableQuantityOriginal: input === "" ? null : `${input} ${unit === 100 ? "quintal" : unit === 1000 ? "tonne" : "KG"}`, availableStatus: amount === null ? "Missing" : "Confirmed" } : { produceQuantityKg: amount, produceQuantityOriginal: input === "" ? null : `${input} ${unit === 100 ? "quintal" : unit === 1000 ? "tonne" : "KG"}`, produceStatus: amount === null ? "Missing" : "Confirmed" })
  }
  return <div className="crop-detail-editor">
    <datalist id={listId}>{COMMON_CROPS.map(crop => <option value={crop} key={crop} />)}</datalist>
    <p className="crop-detail-note">Each row keeps its Detail Row ID. Quantities are stored in KG. Changes of 50% or more go to admin review.</p>
    {value.filter(row => row.isActive !== false).map((row, index) => <article className="crop-detail-card" key={row.detailRowId}>
      <header><strong>{quantitiesOnly ? row.crop || row.workingProductName || `Product ${index + 1}` : `Crop / product ${index + 1}`}</strong><small>{row.detailRowId} · {row.reviewStatus}</small>{!quantitiesOnly && <button type="button" className="admin-btn admin-btn--danger" onClick={() => update(row.detailRowId, { isActive: false })}>Remove Crop/Product</button>}</header>
      {!quantitiesOnly && <div className="admin-field-group__grid">{(["crop", "workingProductName", "brandName"] as const).map(field => <label className="admin-field" key={field}><span className="admin-field__label">{field === "crop" ? "Crop / activity" : field === "workingProductName" ? "Working product name" : "Brand name"}</span><input className="admin-input" list={field === "crop" ? listId : undefined} value={row[field] || ""} onChange={event => update(row.detailRowId, { [field]: event.target.value })} /></label>)}</div>}
      <div className="admin-field-group__grid">{(["available", "produce"] as const).map(field => {
        const kg = field === "available" ? row.availableQuantityKg : row.produceQuantityKg
        const original = field === "available" ? row.availableQuantityOriginal : row.produceQuantityOriginal
        const status = field === "available" ? row.availableStatus : row.produceStatus
        return <label className="admin-field" key={field}><span className="admin-field__label">{field === "available" ? "Available for sale" : "Production"} (KG)</span><input className="admin-input" aria-label={`${row.detailRowId} ${field} quantity in KG`} type="number" min="0" step="any" value={kg ?? ""} onChange={event => mass(row, field, event.target.value, 1)} /><span className="crop-detail-convert"><span>Convert input from</span><select className="admin-input" aria-label={`${row.detailRowId} convert ${field} unit`} defaultValue="1" onChange={event => { if (kg !== null) mass(row, field, String(kg), Number(event.target.value)); event.target.value = "1" }}><option value="1">KG</option><option value="100">Quintals × 100</option><option value="1000">Tonnes × 1,000</option></select></span><small>{status}{original ? ` · Source: ${original}` : ""}</small></label>
      })}</div>
      {(row.relationshipReview || row.quantityReview || row.cropReview) && <p className="crop-detail-warning" role="status">{[row.relationshipReview, row.quantityReview, row.cropReview].filter(Boolean).join(" · ")}</p>}
      {admin && <label className="admin-field"><span>Admin review of current row</span><select className="admin-input" value={row.reviewStatus} onChange={event => update(row.detailRowId, { reviewStatus: event.target.value })}><option value="pending">Pending review</option><option value="confirmed">Current row confirmed by admin</option><option value="rejected">Rejected</option></select><small>Unverified quantity units and crop/relationship flags still require separate confirmation.</small></label>}
      {admin && <div className="admin-field-group__grid">{(["available", "produce"] as const).map(field => {
        const amount = field === "available" ? row.availableQuantityKg : row.produceQuantityKg
        const status = field === "available" ? row.availableStatus : row.produceStatus
        return amount != null && status !== "Confirmed" ? <label className="admin-field" key={field}><span>Verify {field === "available" ? "available" : "production"} quantity</span><select className="admin-input" value={status} onChange={event => update(row.detailRowId, field === "available" ? { availableStatus: event.target.value } : { produceStatus: event.target.value })}><option value={status}>{status}</option><option value="Confirmed">Admin confirmed KG</option></select></label> : null
      })}{(["relationshipReview", "cropReview"] as const).map(field => row[field] ? <label className="admin-field" key={field}><span><input type="checkbox" onChange={event => { if (event.target.checked) update(row.detailRowId, { [field]: null }) }} /> {field === "relationshipReview" ? "I verified this FPO/product relationship" : "I verified the crop identity"}</span><small>The original workbook evidence is retained.</small></label> : null)}</div>}
      {[row.availableQuantityKg, row.produceQuantityKg].some((amount, field) => { const previous = baseline.current.get(row.detailRowId)?.[field]; return previous != null && amount != null && Math.abs(amount - previous) / Math.max(Math.abs(previous), 1) >= 0.5 }) && <p className="crop-detail-warning" role="alert">This quantity differs by at least 50% from the previous value. It will be excluded from confirmed supply until an administrator reviews it.</p>}
    </article>)}
    {!quantitiesOnly && <button type="button" className="admin-btn admin-btn--secondary" onClick={() => onChange([...value, { detailRowId: `${idPrefix}-${crypto.randomUUID()}`, crop: "", workingProductName: "", brandName: "", availableQuantityKg: null, produceQuantityKg: null, availableStatus: "Missing", produceStatus: "Missing", reviewStatus: "confirmed", isActive: true }])}>+ Add Crop/Product</button>}
    {value.some(row => row.isActive === false) && <details><summary>Removed rows ({value.filter(row => row.isActive === false).length})</summary>{value.filter(row => row.isActive === false).map(row => <p key={row.detailRowId}>{row.crop || row.workingProductName || row.detailRowId} <button type="button" onClick={() => update(row.detailRowId, { isActive: true })}>Restore</button></p>)}</details>}
  </div>
}
