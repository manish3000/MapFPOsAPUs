import FPOOrganizationProfile from "./components/FPOOrganizationProfile"
import { formatWeight, weightKg } from "../utils/weight"
import { useEffect, useState } from "react"
import { NavLink, useLocation } from "react-router-dom"
import { useAuthStore, logout } from "./authStore"
import { rbacApi } from "../lib/apiClient"
import SearchableSelect from "./components/SearchableSelect"
import { BLOCK_COORDINATES, DISTRICT_COORDINATES, getBlocksForDistrict, getDistrictsForState, lookupPincodeAsync } from "./components/geoData"
import { refreshOrganizationRecord } from "./adminStore"

function coordinatesForLocation(options: Record<string, { lat: number; lng: number }>, value: string) {
  const normalize = (text: string) => text.trim().toLowerCase().replace(/[^a-z0-9]/g, "")
  const target = normalize(value)
  return Object.entries(options).find(([name]) => normalize(name) === target)?.[1]
}

export default function OrganizationDashboard({ onLogout }: { onLogout: () => void }) {
  const user = useAuthStore().currentUser
  const location = useLocation()
  const [field, setField] = useState("produce_quantity")
  const [value, setValue] = useState("")
  const [detailRowId, setDetailRowId] = useState("")
  const [entryUnit, setEntryUnit] = useState("KG")
  const [justification, setJustification] = useState("")
  const [warnings, setWarnings] = useState<Awaited<ReturnType<typeof rbacApi.validateEntry>>["warnings"]>([])
  const [entries, setEntries] = useState<Record<string, unknown>[]>([])
  const [analytics, setAnalytics] = useState<Record<string, unknown>>({})
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)
  const [organization, setOrganization] = useState<Record<string, unknown>>({})
  const [profile, setProfile] = useState<Record<string, string>>({})
  const [profileMessage, setProfileMessage] = useState("")
  const [pinLookupMessage, setPinLookupMessage] = useState("")
  const [profileBusy, setProfileBusy] = useState(false)
  const [profileSection, setProfileSection] = useState("0")
  const [savedProfile, setSavedProfile] = useState<Record<string, string>>({})
  const [draftReady, setDraftReady] = useState(false)
  const isApu = user?.role === "apu_user"
  const nameKey = isApu ? "apu_name" : "fpo_name"
  const stateKey = isApu ? "state" : "state_name"
  const districtOptions = getDistrictsForState(profile[stateKey] || "Chhattisgarh")
  const blockOptions = getBlocksForDistrict(profile.district)
  async function lookupOrganizationPin(raw: string) {
    const pincode = raw.replace(/\D/g, "").slice(0, 6)
    setProfile((old) => ({ ...old, pincode }))
    if (pincode.length !== 6) { setPinLookupMessage(""); return }
    setPinLookupMessage("Looking up location…")
    try {
      const result = await lookupPincodeAsync(pincode)
      if (!result) { setPinLookupMessage("Location not found. You can enter the district and map coordinates manually."); return }
      setProfile((old) => ({ ...old, pincode, [stateKey]: result.state, district: result.district, block: "", latitude: String(result.lat), longitude: String(result.lng) }))
      setPinLookupMessage(`Location found: ${result.area}, ${result.district}. Confirm the district and block before saving.`)
    } catch {
      setPinLookupMessage("Location lookup unavailable. Enter the district and map coordinates manually.")
    }
  }
  const profileSections: { title: string; description: string; fields: [string, string][] }[] = [
    { title: "Organization Details", description: "Registered identity, legal information and operating location.", fields: [
      [nameKey, "Organization name *"], ["legal_form", "Legal form"], ["registration_number", "Registration number / CIN"], ["district", "District *"],
      ...(!isApu ? [["block", "Block *"] as [string, string], ["village", "Village"] as [string, string]] : []),
      [stateKey, "State"], [isApu ? "address" : "fpo_address", "Office address"], [isApu ? "registered_address" : "fpo_registered_address", "Registered address"], ["pincode", "PIN code"], ["latitude", "Latitude"], ["longitude", "Longitude"],
      ...(isApu ? [["cin", "CIN"] as [string, string], ["company_status", "Company status"] as [string, string], ["roc", "Registrar of Companies"] as [string, string]] : [["registration_date", "Registration date"] as [string, string], ["date_of_incorporation", "Date of incorporation"] as [string, string], ["cin", "CIN"] as [string, string], ["company_status", "Company status"] as [string, string], ["roc", "Registrar of Companies"] as [string, string], ["fpo_office_address", "Additional office address"] as [string, string], ["programme_name", "Programme / scheme"] as [string, string]]),
    ] },
    { title: "Contact Information", description: "Primary contacts, organization email and leadership details.", fields: [
      [isApu ? "email_address" : "email_id", "Organization email"], ...(!isApu ? [["email_address", "Alternate email"] as [string, string]] : []), ["contact_details", "Contact person / details"], ["contact_number", "Organization contact number"], ["ceo_name", "CEO / manager name"], [isApu ? "ceo_phone" : "ceo_contact", "CEO / manager phone"],
      ...(!isApu ? [["ceo_phone", "Alternate CEO phone"] as [string, string], ["alternative_contact", "Alternative contact"] as [string, string]] : []), ["officer", "Authorized officer"], ["phone", "Officer phone"],
    ] },
    { title: "Membership", description: "Membership totals and participation details.", fields: [["members", isApu ? "Employees / members" : "Total members"], ["women_members", isApu ? "Women employees / members" : "Women members"]] },
    { title: "Production & Processing", description: "Crops, products, production volumes and processing capability.", fields: [
      ...(isApu ? [["industry_type", "Industry type"] as [string, string], ["activity_or_product_focus", "Products / activities"] as [string, string]] : [["crop_name", "Crop names"] as [string, string], ["working_product_name", "Working products"] as [string, string], ["brand_name", "Brand name"] as [string, string], ["licenses", "Licenses"] as [string, string]]),
      ["major_crops", "Major crops"], ["commodities", "Commodities handled"], ["produce_quantity", "Production quantity"], ["processing_capacity", "Processing capacity"],
      ...(!isApu ? [["has_processing_facility", "Processing facility"] as [string, string], ["willing_for_contract_farming", "Open to contract farming"] as [string, string]] : []),
    ] },
    { title: "Storage & Infrastructure", description: "Available stock, land, facilities and infrastructure.", fields: [["available_quantity_for_sale", "Stock available for sale"], ["total_land_coverage", "Land coverage"], ["involved_in_inputs", "Involved in agricultural inputs"]] },
    { title: "Financial Information", description: "Turnover, capital and financial performance.", fields: isApu
      ? [["turnover", "Turnover"], ["last_year_turnover_lakhs", "Last year turnover (₹ lakhs)"], ["authorized_capital", "Authorized capital"], ["paid_up_capital", "Paid up capital"]]
      : [["turnover_fy1", "Turnover FY1"], ["turnover_fy2", "Turnover FY2"], ["turnover_fy3", "Turnover FY3"], ["turnover", "Current turnover"], ["net_profit_loss_fy3", "Net profit / loss FY3"], ["turnover_growth_percent", "Turnover growth (%)"], ["last_year_turnover_lakhs", "Last year turnover (₹ lakhs)"], ["authorized_capital", "Authorized capital"], ["paid_up_capital", "Paid up capital"]] },
    { title: "Market & Supply", description: "Procurement, demand, markets and institutional partners.", fields: [
      ["procurement_quantity", "Procurement / supply quantity"], ["raw_material_requirements", "Demand / raw material requirements"], ["other_business_activities", "Other business activities"], ...(!isApu ? [["main_markets", "Main markets"] as [string, string]] : []), ["supporting_agencies", "Supporting agencies"],
      ...(!isApu ? [["promoting_agency", "Promoting agency"] as [string, string], ["other_promoting_agency", "Other promoting agency"] as [string, string], ["fund_name", "Fund / scheme name"] as [string, string], ["resource_institution", "Resource institution"] as [string, string], ["cbbo_name", "CBBO / POPI name"] as [string, string], ["cbbo_contact", "CBBO / POPI contact"] as [string, string]] : []),
    ] },
  ]
  const profileFields = profileSections.flatMap((section) => section.fields)
  const profileDraftKey = `cg-org-profile-draft-${String(organization.id || user?.organizationId || user?.id || "current")}`
  const isProfileDirty = JSON.stringify(profile) !== JSON.stringify(savedProfile)
  const activeProfileSectionIndex = Math.max(0, Number(profileSection) || 0)
  const completedFields = profileFields.filter(([key]) => Boolean(profile[key]?.trim())).length
  const completionPercent = profileFields.length ? Math.round(completedFields / profileFields.length * 100) : 0
  useEffect(() => {
    void rbacApi.myEntries().then((result) => setEntries(result.items || [])).catch(() => setEntries([]))
    void rbacApi.myAnalytics().then(setAnalytics).catch(() => setAnalytics({}))
  }, [])
  useEffect(() => {
    void rbacApi.myOrganization().then((result) => {
      setOrganization(result)
      const serverProfile = Object.fromEntries(profileFields.map(([key]) => [key, String(result[key] ?? "")]))
      setSavedProfile(serverProfile)
      let restoredProfile = serverProfile
      try {
        const rawDraft = localStorage.getItem(`cg-org-profile-draft-${String(result.id || user?.organizationId || user?.id || "current")}`)
        if (rawDraft) {
          const draft = JSON.parse(rawDraft) as Record<string, unknown>
          if (draft && draft.values && typeof draft.values === "object") {
            const values = draft.values as Record<string, unknown>
            restoredProfile = Object.fromEntries(profileFields.map(([key]) => {
              const draftValue = values[key]
              return [key, typeof draftValue === "string" ? draftValue : serverProfile[key]]
            }))
          }
        }
      } catch { /* Ignore malformed local drafts and use the server profile. */ }
      setProfile(restoredProfile)
      setDraftReady(true)
    }).catch((error) => setProfileMessage(error instanceof Error ? error.message : "Organization profile unavailable"))
  }, [])
  useEffect(() => {
    if (!draftReady) return
    if (isProfileDirty) localStorage.setItem(profileDraftKey, JSON.stringify({ values: profile, savedAt: new Date().toISOString() }))
    else localStorage.removeItem(profileDraftKey)
  }, [draftReady, isProfileDirty, profile, profileDraftKey])
  useEffect(() => {
    if (!isProfileDirty) return
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = "" }
    window.addEventListener("beforeunload", warnBeforeLeaving)
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving)
  }, [isProfileDirty])
  function selectProfileSection(nextIndex: number) {
    if (nextIndex < 0 || nextIndex >= profileSections.length) return
    if (isProfileDirty) {
      localStorage.setItem(profileDraftKey, JSON.stringify({ values: profile, savedAt: new Date().toISOString() }))
      if (!window.confirm("You have unsaved changes. Switch sections? Your draft will be kept on this device.")) return
    }
    setProfileSection(String(nextIndex))
    setProfileMessage("")
  }
  async function saveProfile(continueToNext = false) {
    setProfileBusy(true); setProfileMessage("")
    const numeric = ["latitude", "longitude", "members", "women_members"]
    const requiredFields = isApu ? [[nameKey, "Organization name"], ["district", "District"]] : [[nameKey, "Organization name"], ["district", "District"], ["block", "Block"]]
    const missing = continueToNext ? requiredFields.find(([key]) => !profile[key]?.trim()) : undefined
    if (missing) { setProfileMessage(`${missing[1]} is required.`); setProfileBusy(false); return }
    const latitude = Number(profile.latitude)
    const longitude = Number(profile.longitude)
    if (profile.latitude && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) { setProfileMessage("Latitude must be between -90 and 90."); setProfileBusy(false); return }
    if (profile.longitude && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)) { setProfileMessage("Longitude must be between -180 and 180."); setProfileBusy(false); return }
    if (continueToNext && profile.members && profile.women_members && Number(profile.women_members) > Number(profile.members)) { setProfileMessage("Women members cannot exceed the total membership."); setProfileBusy(false); return }
    const invalidEmail = Object.entries(profile).find(([key, value]) => key.includes("email") && value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()))
    if (invalidEmail) { setProfileMessage(`Enter a valid email address for ${invalidEmail[0].replace(/_/g, " ")}.`); setProfileBusy(false); return }
    const fallbackCoordinates = coordinatesForLocation(BLOCK_COORDINATES, profile.block) || coordinatesForLocation(DISTRICT_COORDINATES, profile.district)
    const profileToSave = !profile.latitude.trim() && !profile.longitude.trim() && fallbackCoordinates
      ? { ...profile, latitude: String(fallbackCoordinates.lat), longitude: String(fallbackCoordinates.lng) }
      : profile
    const requiredKeys = requiredFields.map(([key]) => key)
    const values = Object.fromEntries(Object.entries(profileToSave).filter(([key, value]) => value.trim() || (!requiredKeys.includes(key) && !["latitude", "longitude"].includes(key))).map(([key, value]) => [key, numeric.includes(key) && value.trim() ? Number(value) : value.trim() || null]))
    try {
      const result = await rbacApi.updateMyOrganization(values)
      setOrganization(result)
      if (result.id) {
        try { await refreshOrganizationRecord(isApu ? "APU" : "FPO", String(result.id)) }
        catch (syncError) { console.error("Could not refresh the map marker after saving organization details", syncError) }
      }
      const updatedProfile = Object.fromEntries(profileFields.map(([key]) => [key, String(result[key] ?? "")]))
      const nextProfile = { ...updatedProfile }
      if (!continueToNext) requiredFields.forEach(([key]) => { if (!profile[key]?.trim()) nextProfile[key] = profile[key] || "" })
      setSavedProfile(updatedProfile)
      setProfile(nextProfile)
      setProfileMessage(Array.isArray(result.quantity_warnings) && result.quantity_warnings.length ? result.quantity_warnings.join(". ") : continueToNext ? "Changes saved. Continue with the next section." : "Draft saved successfully.")
      if (continueToNext && activeProfileSectionIndex < profileSections.length - 1) setProfileSection(String(activeProfileSectionIndex + 1))
    } catch (error) { setProfileMessage(error instanceof Error ? error.message : "Could not save organization details") }
    finally { setProfileBusy(false) }
  }
  useEffect(() => {
    if ((!isApu && ["produce_quantity", "available_quantity_for_sale"].includes(field) && !detailRowId) || !value || !Number.isFinite(Number(value))) { setWarnings([]); return }
    const timer = window.setTimeout(() => {
      void rbacApi.validateEntry({ field, value: Number(value), unit: entryUnit, detail_row_id: !isApu && ["produce_quantity", "available_quantity_for_sale"].includes(field) ? detailRowId : undefined }).then((result) => setWarnings(result.warnings || [])).catch((error) => setMessage(error instanceof Error ? error.message : "Validation service unavailable"))
    }, 300)
    return () => window.clearTimeout(timer)
  }, [field, value, detailRowId, entryUnit, isApu])
  const requiresJustification = warnings.some((warning) => warning.requires_justification || ["high", "critical"].includes(warning.severity.toLowerCase()))
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("")
    try { await rbacApi.submitEntry({ field, value: Number(value), unit: entryUnit, detail_row_id: !isApu && ["produce_quantity", "available_quantity_for_sale"].includes(field) ? detailRowId : undefined, justification: justification.trim() }); setMessage("Entry submitted and recorded for review."); setValue(""); setJustification(""); setWarnings([]); const [result, stats] = await Promise.all([rbacApi.myEntries(), rbacApi.myAnalytics()]); setEntries(result.items || []); setAnalytics(stats) }
    catch (error) { setMessage(error instanceof Error ? error.message : "Submission failed") }
    finally { setBusy(false) }
  }
  async function uploadBulk(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    setBusy(true); setMessage("")
    try {
      const result = await rbacApi.bulkUpload(file)
      setMessage(`${result.created} rows submitted for your organization.`)
      const [history, stats] = await Promise.all([rbacApi.myEntries(), rbacApi.myAnalytics()])
      setEntries(history.items || []); setAnalytics(stats)
    } catch (error) { setMessage(error instanceof Error ? error.message : "Bulk upload failed") }
    finally { setBusy(false); event.target.value = "" }
  }
  async function correctEntry(entry: Record<string, unknown>) {
    const id = String(entry.id || "")
    const fieldName = String(entry.field || "")
    const next = window.prompt(`Correct ${fieldName.replace(/_/g, " ")} quantity`, String(entry.value ?? ""))
    if (next === null || !next.trim() || !Number.isFinite(Number(next))) return
    const reason = window.prompt("Correction note (required if the new value is unusually high)", "")
    if (reason === null) return
    setBusy(true); setMessage("")
    try {
      await rbacApi.editEntry(id, { field: fieldName, value: Number(next), unit: "KG", detail_row_id: entry.detail_row_id, justification: reason })
      setMessage("Correction saved. The original value and correction note are retained in the audit history.")
      const [history, stats] = await Promise.all([rbacApi.myEntries(), rbacApi.myAnalytics()])
      setEntries(history.items || []); setAnalytics(stats)
    } catch (error) { setMessage(error instanceof Error ? error.message : "Correction failed") }
    finally { setBusy(false) }
  }
  function signOut() {
    if (isProfileDirty) {
      localStorage.setItem(profileDraftKey, JSON.stringify({ values: profile, savedAt: new Date().toISOString() }))
      if (!window.confirm("Your organization profile has unsaved changes. Sign out and keep the draft on this device?")) return
    }
    logout(); onLogout()
  }
  const basePath = user?.role === "apu_user" ? "/apu" : "/fpo"
  const activeSection = location.pathname.endsWith("/entries") ? "entries" : location.pathname.endsWith("/analytics") ? "analytics" : location.pathname.endsWith("/bulk-upload") ? "bulk-upload" : "dashboard"
  const verification = String(organization.verification_status || "pending")
  const verificationLabel = verification === "verified" ? "Verified" : verification === "rejected" ? "Rejected" : verification === "info_required" ? "Additional information required" : "Pending"
  const multilineFields = new Set(["fpo_address", "fpo_registered_address", "fpo_office_address", "registered_address", "address", "major_crops", "commodities", "raw_material_requirements", "working_product_name", "activity_or_product_focus", "other_business_activities", "supporting_agencies", "main_markets", "licenses"])
  const numericFields = new Set(["latitude", "longitude", "members", "women_members"])
  const renderProfileField = ([key, label]: [string, string]) => {
    const required = label.endsWith("*")
    const inputLabel = required ? label.slice(0, -1).trim() : label
    const value = profile[key] || ""
    if (key === "district" || key === "block" || key === "village") return <SearchableSelect
      key={key}
      label={inputLabel}
      value={value}
      options={key === "district" ? districtOptions : key === "block" ? blockOptions : []}
      onChange={(next) => setProfile((old) => {
        const coordinates = key === "district"
          ? coordinatesForLocation(DISTRICT_COORDINATES, next)
          : key === "block" ? coordinatesForLocation(BLOCK_COORDINATES, next) || coordinatesForLocation(DISTRICT_COORDINATES, old.district) : undefined
        return {
          ...old,
          [key]: next,
          ...(coordinates ? { latitude: String(coordinates.lat), longitude: String(coordinates.lng) } : {}),
          ...(key === "district" ? { block: "", village: "" } : key === "block" ? { village: "" } : {}),
        }
      })}
      required={required}
      allowCustom={key !== "district"}
      disabled={key === "block" ? !profile.district : key === "village" ? !profile.district || !profile.block : false}
      placeholder={key === "district" ? "Search and select district" : key === "block" ? "Search or enter block" : "Enter village after choosing district and block"}
      hint={key === "district" ? "Choose the organization's district first" : key === "block" ? "Block options depend on the selected district" : "Choose a district and block before entering the village"}
    />
    if (key === "pincode") return <div className="admin-field" key={key}><label className="admin-field__label" htmlFor="org-profile-pincode">PIN code</label><input id="org-profile-pincode" className="admin-input" inputMode="numeric" maxLength={6} value={value} onChange={(event) => void lookupOrganizationPin(event.target.value)} placeholder="Enter 6-digit PIN code" />{pinLookupMessage && <small className="admin-field__hint">{pinLookupMessage}</small>}</div>
    return <div className="admin-field" key={key}>
      <label className="admin-field__label" htmlFor={`org-profile-${key}`}>{inputLabel}{required && <span className="admin-field__required"> *</span>}</label>
      {key === "legal_form" ? <select id={`org-profile-${key}`} className="admin-input" value={value} onChange={(event) => setProfile((old) => ({ ...old, [key]: event.target.value }))}>
        <option value="">Select legal form</option>{value && !["Cooperative Society", "Registered Company"].includes(value) && <option value={value}>{value}</option>}<option>Cooperative Society</option><option>Registered Company</option>
      </select> : ["has_processing_facility", "willing_for_contract_farming", "involved_in_inputs"].includes(key) ? <select id={`org-profile-${key}`} className="admin-input" value={value} onChange={(event) => setProfile((old) => ({ ...old, [key]: event.target.value }))}><option value="">Select an option</option><option>Yes</option><option>No</option></select> : multilineFields.has(key) ? <textarea id={`org-profile-${key}`} className="admin-input admin-textarea" rows={3} value={value} onChange={(event) => setProfile((old) => ({ ...old, [key]: event.target.value }))} placeholder={`For example, ${inputLabel.toLowerCase()}`} /> : <input id={`org-profile-${key}`} className="admin-input" type={numericFields.has(key) ? "number" : key.includes("email") ? "email" : "text"} step={numericFields.has(key) ? "any" : undefined} min={key === "latitude" ? -90 : key === "longitude" ? -180 : numericFields.has(key) ? 0 : undefined} max={key === "latitude" ? 90 : key === "longitude" ? 180 : undefined} required={required} value={value} onChange={(event) => setProfile((old) => ({ ...old, [key]: event.target.value }))} placeholder={key === "latitude" ? "e.g. 21.25" : key === "longitude" ? "e.g. 81.63" : key === "pincode" ? "6-digit PIN code" : `Enter ${inputLabel.toLowerCase()}`} />}
      {["produce_quantity", "available_quantity_for_sale", "procurement_quantity", "processing_capacity", "raw_material_requirements"].includes(key) && <small className="admin-field__hint">{formatWeight(value)} - Enter a value with a unit, e.g. 500 KG</small>}
      {["produce_quantity", "available_quantity_for_sale", "procurement_quantity", "processing_capacity", "raw_material_requirements"].includes(key) && weightKg(value) !== null && weightKg(organization[key]) !== null && Math.abs(weightKg(value)! - weightKg(organization[key])!) / Math.max(Math.abs(weightKg(organization[key])!), 1) >= .5 && <small className="crop-detail-warning" role="alert">This quantity differs by at least 50% from the previous value and will require admin review.</small>}
      {(key === "latitude" || key === "longitude") && <small className="admin-field__hint">{key === "latitude" ? "Range: -90 to 90" : "Range: -180 to 180"}</small>}
    </div>
  }
  return <main className="rbac-org"><header className="rbac-org-header"><div><span className="rbac-kicker">ORGANIZATION WORKSPACE</span><h1>{String(organization.name || user?.organizationName || "My organization")}</h1><div className="rbac-org-header__meta"><span>{user?.fullName}</span><span className="rbac-org-header__type">{user?.role === "apu_user" ? "APU" : "FPO"} account</span><span className={`rbac-verification-pill rbac-verification-pill--${verification}`}><span aria-hidden="true">{verification === "verified" ? "\u2713" : verification === "rejected" ? "!" : "\u23F3"}</span>{verificationLabel}</span>{isProfileDirty && <span className="rbac-unsaved-pill">Unsaved changes</span>}</div></div><button className="rbac-secondary rbac-org-signout" onClick={signOut}>Sign out</button></header>
    {verification !== "verified" && <section className={`rbac-card rbac-org-verification rbac-org-verification--${verification}`} aria-live="polite"><span className="rbac-org-verification__icon" aria-hidden="true">{verification === "rejected" ? "!" : "\u23F3"}</span><div><h2>{verificationLabel}</h2><p>{verification === "rejected" ? "Your account remains active. Review the admin remarks and update your profile." : verification === "info_required" ? "Your account remains active. Update the requested information in your profile." : "Your account is active. Complete your organization profile while verification is pending."}</p>{Boolean(organization.admin_remarks) && <p className="rbac-org-verification__remarks"><strong>Admin remarks:</strong> {String(organization.admin_remarks)}</p>}</div><strong className="rbac-org-verification__tag">Unverified organization</strong></section>}
    {!isApu ? <FPOOrganizationProfile /> : (<section className="rbac-card rbac-org-profile">
      <div className="rbac-org-profile__header"><div><span className="rbac-kicker">ORGANIZATION PROFILE</span><h2>Organization information</h2><p>Complete each section. Fields marked with an asterisk are required.</p></div><div className="rbac-org-profile__progress"><div className="rbac-org-profile__progress-values"><strong>{completedFields}<span> / {profileFields.length}</span></strong><strong>{completionPercent}%</strong></div><div className="rbac-org-profile__progress-track" role="progressbar" aria-label="Organization profile completion" aria-valuemin={0} aria-valuemax={100} aria-valuenow={completionPercent}><span style={{ width: `${completionPercent}%` }} /></div><small>profile fields completed</small></div></div>
      <div className="rbac-org-profile__legend"><span><b>*</b> Required</span><span className={isProfileDirty ? "rbac-org-profile__dirty" : "rbac-org-profile__clean"}>{isProfileDirty ? "Unsaved changes" : "All changes saved"}</span></div>
      <label className="rbac-org-profile__mobile-select">Profile section<select value={profileSection} onChange={(event) => selectProfileSection(Number(event.target.value))}>{profileSections.map((section, index) => <option key={section.title} value={index}>{section.title}</option>)}</select></label>
      <div className="rbac-org-profile__layout">
        <aside className="rbac-org-profile__sidebar" aria-label="Profile sections">{profileSections.map((section, index) => <button type="button" key={section.title} className={`rbac-org-profile__section-link ${profileSection === String(index) ? "is-active" : ""}`} aria-current={profileSection === String(index) ? "step" : undefined} onClick={() => selectProfileSection(index)}><span className="rbac-org-profile__section-index">{String(index + 1).padStart(2, "0")}</span><span>{section.title}</span>{profileSections[index].fields.every(([key]) => Boolean(profile[key]?.trim())) && <span className="rbac-org-profile__section-check" aria-label="Section complete">{"\u2713"}</span>}</button>)}</aside>
        <form className="rbac-org-profile__form" onSubmit={(event) => event.preventDefault()}>
          <section className="rbac-org-profile__section" aria-labelledby="active-profile-section-title"><div className="rbac-org-profile__section-heading"><div><span>SECTION {activeProfileSectionIndex + 1} OF {profileSections.length}</span><h3 id="active-profile-section-title">{profileSections[activeProfileSectionIndex].title}</h3><p>{profileSections[activeProfileSectionIndex].description}</p></div><span className="rbac-org-profile__section-count">{profileSections[activeProfileSectionIndex].fields.filter(([key]) => Boolean(profile[key]?.trim())).length} / {profileSections[activeProfileSectionIndex].fields.length} complete</span></div><div className="rbac-org-profile__fields">{profileSections[activeProfileSectionIndex].fields.map(renderProfileField)}</div></section>
          <div className="rbac-org-profile__feedback" aria-live="polite">{profileMessage && <div className={`rbac-message ${profileMessage.includes("saved") || profileMessage.includes("Save") || profileMessage.includes("Changes saved") ? "rbac-success" : "rbac-error"}`}>{profileMessage}</div>}</div>
          <div className="rbac-org-profile__footer"><button type="button" className="rbac-secondary" disabled={activeProfileSectionIndex === 0 || profileBusy} onClick={() => selectProfileSection(activeProfileSectionIndex - 1)}>Previous</button><div className="rbac-org-profile__footer-actions"><button type="button" className="rbac-secondary" disabled={profileBusy} onClick={() => void saveProfile(false)}>{profileBusy ? "Saving..." : "Save Draft"}</button><button type="button" className="rbac-primary" disabled={profileBusy} onClick={() => void saveProfile(true)}>{profileBusy ? "Saving..." : activeProfileSectionIndex === profileSections.length - 1 ? "Save & Finish" : "Save & Continue"}</button><button type="button" className="rbac-org-profile__next" disabled={activeProfileSectionIndex === profileSections.length - 1 || profileBusy} onClick={() => selectProfileSection(activeProfileSectionIndex + 1)}>Next section</button></div></div>
        </form>
      </div>
    </section>)}
    <nav className="rbac-org-nav" aria-label="Organization sections">{[["dashboard", "Dashboard", `${basePath}/dashboard`], ["entries", "Data entries", `${basePath}/entries`], ["analytics", "Analytics", `${basePath}/analytics`], ["bulk-upload", "Bulk upload", `${basePath}/bulk-upload`]].map(([key, label, path]) => <NavLink key={key} to={path} className={`rbac-org-nav-link ${activeSection === key ? "rbac-org-nav-link--active" : ""}`} onClick={(event) => { if (isProfileDirty) { localStorage.setItem(profileDraftKey, JSON.stringify({ values: profile, savedAt: new Date().toISOString() })); if (!window.confirm("Your profile has unsaved changes. Leave this page and keep the draft on this device?")) event.preventDefault() } }}>{label}</NavLink>)}</nav>
    <div className="rbac-org-stats"><div><strong>{String(analytics.entry_count ?? 0)}</strong><span>Entries</span></div><div><strong>{String(analytics.pending_review ?? 0)}</strong><span>Awaiting review</span></div><div><strong>{String(analytics.abnormal_count ?? 0)}</strong><span>Flagged unusual</span></div></div>
    <div className="rbac-org-grid"><section className="rbac-card"><h2>Submit a data entry</h2><p>Values are checked against your organization’s history as you type.</p><form onSubmit={submit}>{!isApu && ["produce_quantity", "available_quantity_for_sale"].includes(field) && <label>Crop / product *<select required value={detailRowId} onChange={event => setDetailRowId(event.target.value)}><option value="">Select crop/product row</option>{(Array.isArray(organization.crop_details) ? organization.crop_details : []).filter((row: Record<string, unknown>) => row.is_active !== false).map((row: Record<string, unknown>) => <option key={String(row.detail_row_id)} value={String(row.detail_row_id)}>{String(row.crop || row.working_product_name || "Unspecified")} · {String(row.detail_row_id)}</option>)}</select></label>}<label>Input unit<select value={entryUnit} onChange={event => setEntryUnit(event.target.value)}><option value="KG">KG</option><option value="quintal">Quintals (100 KG)</option><option value="tonne">Tonnes (1,000 KG)</option></select></label><label>Measure<select value={field} onChange={(e) => setField(e.target.value)}>{["produce_quantity", "procurement_quantity", "processing_capacity", "available_quantity_for_sale", "members", "women_members", "total_land_coverage", "turnover_fy1", "turnover_fy2", "turnover_fy3"].map((item) => <option key={item} value={item}>{item.replace(/_/g, " ")}</option>)}</select></label><label>{["produce_quantity", "procurement_quantity", "processing_capacity", "available_quantity_for_sale"].includes(field) ? `Quantity (${entryUnit}; saved as KG)` : "Value"}<input type="number" min="0" step="any" required value={value} onChange={(e) => setValue(e.target.value)} /></label>
      {warnings.map((warning, i) => <div key={`${warning.field}-${i}`} className={`rbac-warning warning-${warning.severity.toLowerCase()}`}><strong>{warning.severity} · {warning.field}</strong><span>{warning.message}</span>{warning.previous_value != null && <small>Previous: {warning.previous_value} · Average: {warning.average ?? "—"} · Deviation: {warning.deviation_pct ?? "—"}%</small>}</div>)}
      {warnings.length > 0 && <p className="rbac-help">You can correct this value or submit it with a justification. Unusual values are not blocked.</p>}
      {requiresJustification && <label>Required justification<textarea required value={justification} onChange={(e) => setJustification(e.target.value)} placeholder="Explain why this quantity is unusual" /></label>}
      {message && <div className="rbac-message" role="status">{message}</div>}<button className="rbac-primary" disabled={busy || !value || (requiresJustification && !justification.trim())}>{busy ? "Submitting…" : "Submit entry"}</button></form><div className="rbac-bulk"><strong>Bulk upload</strong><span>CSV columns: field, value, unit, justification (mass requires an explicit unit)</span><input type="file" accept=".csv,text/csv" disabled={busy} onChange={(event) => void uploadBulk(event)} /></div></section>
      <section className="rbac-card"><h2>My submission history</h2><p>Only records associated with your organization are shown.</p>{entries.length ? entries.slice(0, 12).map((entry, i) => <div className="rbac-history" key={String(entry.id || i)}><strong>{String(entry.field || "Data entry").replace(/_/g, " ")}: {String(entry.value ?? entry.quantity ?? "—")}</strong><span>{String(entry.review_status || entry.status || "Submitted")} · {String(entry.created_at || entry.createdAt || "")}</span><button className="rbac-inline" disabled={busy === true} onClick={() => void correctEntry(entry)}>Correct value</button></div>) : <div className="rbac-empty">No entries yet.</div>}</section></div>
  </main>
}
