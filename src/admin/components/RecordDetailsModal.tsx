import { useEffect, useId, useRef, type ReactNode } from "react"
import CropProductTable from "./CropProductTable"
import Icon from "../../components/common/Icon"
import type { FPORecord, APURecord } from "../adminTypes"
import { formatWeight, weightKg } from "../../utils/weight"
import { fpoQuantity, confirmedDetailKg } from "../../utils/cropDetails"
import "./recordDetails.css"
import { contactPhones, detailFlag, detailText, recordSourceLabel } from "../../utils/detailDisplay"

interface Props {
  isOpen: boolean
  record: FPORecord | APURecord | null
  type: "fpo" | "apu"
  onClose: () => void
  onEdit: () => void
}

function DetailCard({ title, children, full = false }: { title: string; children: ReactNode; full?: boolean }) {
  return <section className={`admin-details-card ${full ? "admin-details-card--full" : ""}`}><h4>{title}</h4><dl className="record-detail-fields">{children}</dl></section>
}

function Field({ label, value, children }: { label: string; value?: unknown; children?: ReactNode }) {
  const text = detailText(value)
  return <div><dt>{label}</dt><dd className={!children && text === "Not provided" ? "is-missing" : undefined}>{children ?? text}</dd></div>
}

export default function RecordDetailsModal({ isOpen, record, ...props }: Props) {
  if (!isOpen || !record) return null
  return <RecordDetailsContent record={record} {...props} />
}

function RecordDetailsContent({ record, type, onClose, onEdit }: Omit<Props, "record" | "isOpen"> & { record: FPORecord | APURecord }) {
  const fpo = type === "fpo" ? record as FPORecord : undefined
  const apu = type === "apu" ? record as APURecord : undefined
  const titleId = useId()
  const modalRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const name = fpo?.fpoName || apu?.apuName
  const phones = contactPhones(record.contactNumber, fpo?.ceoContact, record.ceoPhone, record.phone, record.contactDetails)
  const email = detailText(fpo?.emailId || record.emailAddress, "")
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  const validCoordinates = typeof record.latitude === "number" && Number.isFinite(record.latitude) && typeof record.longitude === "number" && Number.isFinite(record.longitude) && Math.abs(record.latitude) <= 90 && Math.abs(record.longitude) <= 180
  const updated = new Date(record.updatedAt)
  const quantity = (kind: "available" | "produce") => {
    if (!fpo) return "Not provided"
    const hasDetails = Boolean(fpo.cropDetails?.length || fpo.externalFpoId)
    const kg = hasDetails ? fpo.cropDetails?.some(row => confirmedDetailKg(row, kind) !== null) ? fpoQuantity(fpo, kind) : null : weightKg(kind === "produce" ? fpo.produceQuantity : fpo.availableQuantityForSale)
    return kg == null ? "Not confirmed" : `${kg.toLocaleString("en-IN", { maximumFractionDigits: 6 })} KG`
  }

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    closeRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.stopPropagation(); onClose() }
      if (event.key !== "Tab") return
      const elements = Array.from(modalRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input, select, textarea, [tabindex="0"]') || [])
      const first = elements[0], last = elements[elements.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    document.addEventListener("keydown", onKeyDown)
    return () => { document.removeEventListener("keydown", onKeyDown); document.body.style.overflow = previousOverflow; previousFocus?.focus() }
  }, [onClose])

  return <div className="admin-modal-overlay" onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div ref={modalRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className={`admin-modal admin-modal--details record-details record-details--${type}`}>
      <header className="admin-modal-head">
        <div className="admin-modal-head-title"><span className={`admin-badge admin-badge--${type}`}>{type.toUpperCase()} record</span><h3 id={titleId}>{name}</h3><p className="record-detail-location"><Icon name="location" size={14} />{[record.district, fpo?.stateName || apu?.state].filter(Boolean).join(", ")}</p></div>
        <button ref={closeRef} type="button" className="admin-modal-close" onClick={onClose} aria-label="Close record details"><Icon name="x" size={18} /></button>
      </header>
      <div className="record-details-scroll">
        <div className="admin-details-status-row"><div className="admin-status-pill-group">
          <span className="status-badge">{recordSourceLabel(record)}</span>
          <span className={`status-badge ${record.verified ? "status-badge--verified" : "status-badge--pending"}`}>{record.verified ? "Verified" : "Pending verification"}</span>
          {detailText(record.lifecycle, "") && <span className="status-badge status-badge--lifecycle">{record.lifecycle}</span>}
        </div>{fpo?.externalFpoId && <span className="record-external-id">{fpo.externalFpoId}</span>}</div>
        <div className="record-detail-kpis">
          {fpo ? <><div><small>Member farmers</small><strong>{fpo.members?.toLocaleString("en-IN") ?? "Not provided"}</strong></div><div><small>Confirmed production</small><strong>{quantity("produce")}</strong></div><div><small>Confirmed available supply</small><strong>{quantity("available")}</strong></div></> : <><div><small>Processing capacity</small><strong>{formatWeight(apu?.processingCapacity)}</strong></div><div><small>Procurement quantity</small><strong>{formatWeight(apu?.procurementQuantity)}</strong></div><div><small>Commodities</small><strong>{apu?.majorCrops?.length || "Not provided"}</strong></div></>}
        </div>
        <div className="admin-modal-details-grid">
          <DetailCard title="Organization & registration">
            <Field label="Legal form" value={fpo?.legalForm} />
            {apu && <Field label="Industry type" value={apu.industryType} />}
            <Field label="Registration / CIN" value={fpo?.registrationNumber || record.cin} />
            <Field label="Registration date" value={fpo?.registrationDate || record.dateOfIncorporation} />
            <Field label="Company status" value={record.companyStatus} />
            <Field label="Primary activity" value={record.activityOrProductFocus} />
            <Field label="Licenses" value={fpo?.licenses} />
            {fpo && <><Field label="Members" value={fpo.members} /><Field label="Women members" value={fpo.womenMembers} /></>}
          </DetailCard>
          <DetailCard title="Contacts & location">
            <Field label="Contact person" value={record.ceoName || record.officer} />
            <Field label="Phone">{phones.length ? phones.map(phone => <a key={phone} href={`tel:${phone}`}>{phone}</a>) : "Not provided"}</Field>
            <Field label="Email">{validEmail ? <a href={`mailto:${email}`}>{email}</a> : detailText(email)}</Field>
            <Field label="Alternative contact" value={fpo?.alternativeContact} />
            <Field label="Registered address" value={record.registeredAddress || fpo?.fpoRegisteredAddress || fpo?.fpoAddress || apu?.address} />
            <Field label="Office address" value={record.officeAddress || fpo?.fpoOfficeAddress} />
            <Field label="Block / village" value={[fpo?.block, fpo?.village].filter(Boolean).join(", ")} />
            <Field label="PIN code" value={record.pincode} />
            <Field label="Coordinates" value={validCoordinates ? `${(record.latitude as number).toFixed(5)}, ${(record.longitude as number).toFixed(5)}` : undefined} />
            <Field label="Location accuracy" value={record.locationSource || "unavailable"} />
            <Field label="GPS verification" value={record.locationVerified ? "Verified" : "Unverified / approximate"} />
          </DetailCard>
          {fpo && <DetailCard title="Agencies & support"><Field label="Promoting agency" value={fpo.promotingAgency} /><Field label="Other agency" value={fpo.otherPromotingAgency} /><Field label="Fund / programme" value={fpo.fundName || fpo.programmeName} /><Field label="Resource institution" value={fpo.resourceInstitution} /><Field label="CBBO / POPI" value={fpo.cbboName} /><Field label="CBBO contact" value={fpo.cbboContact} /></DetailCard>}
          <DetailCard title="Operations & facilities">
            <Field label="Commodities" value={record.majorCrops} />
            {fpo ? <><Field label="Working products" value={fpo.workingProductName} /><Field label="Processing facility" value={detailFlag(fpo.hasProcessingFacility)} /><Field label="Contract farming" value={detailFlag(fpo.willingForContractFarming)} /><Field label="Main markets" value={fpo.mainMarkets} /></> : <><Field label="Raw material requirements" value={formatWeight(apu?.rawMaterialRequirements)} /><Field label="Business activities" value={record.otherBusinessActivities} /><Field label="Land coverage" value={record.totalLandCoverage} /></>}
          </DetailCard>
          <DetailCard title="Financial information" full>
            <Field label="Annual turnover" value={record.turnover} />
            {fpo && <><Field label="Turnover FY 1 (₹)" value={fpo.turnoverFY1} /><Field label="Turnover FY 2 (₹)" value={fpo.turnoverFY2} /><Field label="Turnover FY 3 (₹)" value={fpo.turnoverFY3} /><Field label="Net profit / loss FY 3 (₹)" value={fpo.netProfitLossFY3} /><Field label="Turnover growth (%)" value={fpo.turnoverGrowthPercent} /></>}
            <Field label="Authorized capital" value={record.authorizedCapital} /><Field label="Paid-up capital" value={record.paidUpCapital} /><Field label="Last year turnover (lakhs)" value={record.lastYearTurnoverLakhs} />
          </DetailCard>
          {fpo && <div className="admin-details-card admin-details-card--full"><CropProductTable rows={fpo.cropDetails} /></div>}
          <DetailCard title="Additional details" full><Field label="Remarks" value={fpo?.remarks} /><Field label="Created by" value={record.createdBy} /><Field label="Last updated" value={Number.isNaN(updated.getTime()) ? undefined : updated.toLocaleString("en-IN")} /><Field label="Record ID" value={record.id} />{(fpo?.mergedFpoIds?.length || 0) > 1 && <Field label="Grouped master IDs" value={fpo?.mergedFpoIds} />}</DetailCard>
        </div>
      </div>
      <footer className="admin-modal-actions"><button type="button" className="admin-btn admin-btn--ghost" onClick={onClose}>Close</button><button type="button" className="admin-btn admin-btn--primary" onClick={() => { onClose(); onEdit() }}>Edit record</button></footer>
    </div>
  </div>
}
