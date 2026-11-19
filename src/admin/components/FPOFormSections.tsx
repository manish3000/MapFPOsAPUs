import type { FPORecord } from "../adminTypes"
import CropProductEditor from "./CropProductEditor"
import SearchableSelect from "./SearchableSelect"
import { getDistrictsForState, getBlocksForDistrict, FPO_LEGAL_FORMS, PROMOTING_AGENCIES, COMMON_LICENSES } from "./geoData"

export const MASTER_FORM_SECTIONS = [
  { id: "A", label: "Basics", title: "Basic FPO Information", description: "Identity and the master FPO identifier." },
  { id: "B", label: "Registration", title: "Registration and Organization Details", description: "Registration, legal form and supporting institutions." },
  { id: "C", label: "Contacts", title: "Contact Information", description: "Organization contacts and leadership." },
  { id: "D", label: "Members", title: "Membership Details", description: "Total membership and women members." },
  { id: "E", label: "Licenses", title: "Licenses and Certifications", description: "Record applied and approved licenses accurately." },
  { id: "F", label: "Products", title: "Crop and Product Details", description: "Add a separate row for every crop or product." },
  { id: "G", label: "Quantities", title: "Production and Available Quantities", description: "Confirmed KG and the original source values." },
  { id: "I", label: "Location", title: "Location and Additional Information", description: "Map location, facilities, financials and notes." },
] as const

const fields: Record<string, [keyof FPORecord, string][]> = {
  A: [["fpoName", "FPO name *"], ["stateName", "State"], ["district", "District *"], ["block", "Block"], ["village", "Village"], ["programmeName", "Programme / scheme"]],
  B: [["legalForm", "Legal form"], ["registrationNumber", "Registration number / CIN"], ["registrationDate", "Registration date"], ["promotingAgency", "Promoting agency"], ["otherPromotingAgency", "Other promoting agency"], ["fundName", "Name of fund"], ["resourceInstitution", "Resource institution"], ["cbboName", "CBBO / POPI"], ["cbboContact", "CBBO / POPI contact"]],
  C: [["emailId", "Email"], ["ceoName", "CEO name"], ["ceoContact", "CEO contact"], ["alternativeContact", "Alternative contact"], ["contactDetails", "Organization contact details"]],
  D: [["members", "Total members"], ["womenMembers", "Women members"]],
  E: [["licenses", "Licenses / certifications"]],
  I: [["fpoAddress", "Address of FPO"], ["pincode", "PIN code"], ["latitude", "GPS latitude"], ["longitude", "GPS longitude"], ["hasProcessingFacility", "Processing facility"], ["willingForContractFarming", "Willing for pilot / contract farming"], ["mainMarkets", "Main markets"], ["turnoverFY1", "Annual turnover FY1 (₹)"], ["turnoverFY2", "Annual turnover FY2 (₹)"], ["turnoverFY3", "Annual turnover FY3 (₹)"], ["netProfitLossFY3", "Net profit / loss FY3 (₹)"], ["turnoverGrowthPercent", "Turnover growth (%)"], ["activityOrProductFocus", "Name of work"], ["companyStatus", "Status"], ["remarks", "Remarks"]],
}

export default function FPOFormSections({ value, onChange, section = "all", errors = {}, admin = false }: { value: Partial<FPORecord>; onChange: (value: Partial<FPORecord>) => void; section?: string; errors?: Record<string, string>; admin?: boolean }) {
  const patch = (update: Partial<FPORecord>) => onChange({ ...value, ...update })
  return <>{MASTER_FORM_SECTIONS.filter(item => section === "all" || section === item.id).map(item => <section className="admin-field-group admin-field--full" key={item.id}>
    <h3 className="admin-field-group__title">{item.title}</h3><p className="crop-detail-note">{item.description}</p>
    {item.id === "A" && <p className="crop-detail-note">FPO ID: <strong>{value.externalFpoId || value.id || "Assigned when saved"}</strong></p>}
    {item.id === "A" && (value.mergedFpoIds?.length || 0) > 1 && <p className="crop-detail-note">Grouped master IDs: {value.mergedFpoIds?.join(", ")}. All crop/product rows are listed together.</p>}
    <div className="admin-field-group__grid">{(fields[item.id] || []).map(([key, label]) => {
      const options = key === "district" ? getDistrictsForState(value.stateName || "Chhattisgarh") : key === "block" ? getBlocksForDistrict(value.district || "") : key === "legalForm" ? FPO_LEGAL_FORMS : key === "promotingAgency" ? PROMOTING_AGENCIES : key === "licenses" ? COMMON_LICENSES : key === "hasProcessingFacility" || key === "willingForContractFarming" ? ["Yes", "No"] : null
      if (options) return <div className="admin-field" key={key}><SearchableSelect label={label} value={String(value[key] ?? "")} options={options} allowCustom onChange={next => patch({ [key]: next })} />{errors[key] && <small role="alert">{errors[key]}</small>}</div>
      const numeric = ["members", "womenMembers", "latitude", "longitude"].includes(key)
      return <label className="admin-field" key={key}><span className="admin-field__label">{label}</span><input className="admin-input" required={key === "fpoName"} type={numeric ? "number" : key === "emailId" ? "email" : key === "registrationDate" ? "date" : "text"} min={key === "members" || key === "womenMembers" ? 0 : undefined} step={numeric ? "any" : undefined} value={String(value[key] ?? "")} onChange={event => patch({ [key]: numeric ? event.target.value === "" ? undefined : Number(event.target.value) : event.target.value, ...(key === "latitude" || key === "longitude" ? { locationVerified: false, locationSource: "coordinates" } : {}) })} aria-invalid={Boolean(errors[key])} />{errors[key] && <small role="alert">{errors[key]}</small>}</label>
    })}</div>
    {(item.id === "F" || item.id === "G") && <CropProductEditor value={value.cropDetails || []} idPrefix={value.externalFpoId || "FPO"} quantitiesOnly={item.id === "G"} admin={admin} onChange={cropDetails => patch({ cropDetails })} />}
    {item.id === "I" && admin && <label className="admin-field"><span><input type="checkbox" checked={Boolean(value.verified)} onChange={event => patch({ verified: event.target.checked })} /> Admin verified organization</span></label>}
  </section>)}</>
}
