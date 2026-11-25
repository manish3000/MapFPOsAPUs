import { formatWeight } from "../../utils/weight"
import { useState } from "react"
import type { MarkerItem } from "../../types"
import CropIcon from "../common/CropIcon"
import { detailText } from "../../utils/detailDisplay"
import { APU_SOURCE_COLUMNS } from "../../admin/apuImportColumns"

interface OfficialRegistryDetailsProps {
  marker: MarkerItem
  fullView?: boolean
}

// Strict availability guard: if not available, do not show
function hasValue(val: unknown): boolean {
  if (val === undefined || val === null) return false
  if (typeof val === "string") {
    return Boolean(detailText(val, ""))
  }
  if (typeof val === "number") return Number.isFinite(val)
  if (Array.isArray(val)) return val.some((v) => hasValue(v))
  if (typeof val === "boolean") return true
  return Boolean(val)
}

interface DetailRowProps {
  label: string
  value?: string | number | boolean | string[] | null
  isMono?: boolean
  isEmail?: boolean
  isPhone?: boolean
  isBadge?: boolean
  badgeColor?: "green" | "blue" | "orange"
  isCrops?: boolean
}

function DetailRow({
  label,
  value,
  isMono,
  isEmail,
  isPhone,
  isBadge,
  badgeColor = "green",
  isCrops,
}: DetailRowProps) {
  const [copied, setCopied] = useState(false)

  if (!hasValue(value)) {
    return (
      <div className="registry-row">
        <span className="registry-label">{label}</span>
        <div className="registry-value-wrapper"><span className="registry-value">N/A</span></div>
      </div>
    )
  }

  const handleCopy = (text: string) => {
    navigator.clipboard?.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }

  // Commodities / crops array
  if (Array.isArray(value) || isCrops) {
    const arr = Array.isArray(value)
      ? value
      : String(value).split(/[;,/|]/).map((s) => s.trim())
    const valid = arr.filter((c) => hasValue(c))
    if (valid.length === 0) return null

    return (
      <div className="registry-row">
        <span className="registry-label">{label}</span>
        <div className="registry-chips-container">
          {valid.map((crop) => (
            <span key={crop} className="registry-crop-chip">
              <CropIcon crop={crop} size={14} />
              {crop}
            </span>
          ))}
        </div>
      </div>
    )
  }

  const strVal = typeof value === "boolean" ? (value ? "Yes" : "No") : String(value)

  return (
    <div className="registry-row">
      <span className="registry-label">{label}</span>
      <div className="registry-value-wrapper">
        {isMono ? (
          <span className="registry-value--mono">
            {strVal}
            <button
              type="button"
              className="copy-cin-btn"
              title={copied ? "Copied!" : "Copy CIN"}
              onClick={() => handleCopy(strVal)}
            >
              {copied ? "✓" : "📋"}
            </button>
          </span>
        ) : isBadge ? (
          <span className={`registry-value--badge registry-badge--${badgeColor}`}>
            {strVal}
          </span>
        ) : isEmail ? (
          <a href={`mailto:${strVal}`} className="registry-link">
            ✉️ {strVal}
          </a>
        ) : isPhone ? (
          <a href={`tel:${strVal.replace(/[^0-9+]/g, "")}`} className="registry-link">
            📞 {strVal}
          </a>
        ) : (
          <span className="registry-value">{strVal}</span>
        )}
      </div>
    </div>
  )
}

export default function OfficialRegistryDetails({ marker, fullView = false }: OfficialRegistryDetailsProps) {
  const [copiedAll, setCopiedAll] = useState(false)
  const isFpo = marker.type === "fpo"
  const sourceLabel = marker.recordSource === "official" ? "Official Record"
    : marker.recordSource === "imported" ? "Imported Record"
      : marker.recordSource === "sample" || marker.isSample ? "Sample Data"
        : marker.recordSource === "manual" ? "Manual Record" : "N/A"
  const verificationLabel = marker.verified === undefined ? "N/A" : marker.verified ? "Verified" : "Unverified"
  const operationalLabel = marker.lifecycle?.trim() || "N/A"
  const apuSource = marker.type === "apu" ? marker.sourceData || {} : {}
  const apuFieldFallbacks: Record<string, unknown> = {
    "Agro Processing Unit Name": marker.name,
    "District": marker.district,
    "Ownership Type": marker.legalForm,
    "Registration No. (CIN No.)": marker.registrationNumber || marker.cin,
    "Address of APU (add pin-code) (एफपीओ का पूर्ण पता (पिन कोड सहित))": marker.address || marker.registeredAddress,
    "Pin Code": marker.pincode,
    "Contact Person's Name": marker.ceoName || marker.officer,
    "Contact No.": marker.contactNumber || marker.phone,
    "Email ID": marker.emailAddress,
    "No. of Employees": marker.members,
    "No. of Women Employees": marker.womenMembers,
    "Products Being Produced": marker.crops,
    "Product Category": marker.activityOrProductFocus,
    "Annual Production Quantity": marker.produceQuantity,
    "Yearly Need of raw material for production (In quintal)": marker.rawMaterialRequirements,
    "APU Category": marker.activityOrProductFocus,
    "Industry Classification": marker.otherBusinessActivities,
    "Latitude": marker.y,
    "Longitude": marker.x,
    "Location precision": marker.locationSource,
    "Remarks": marker.remarks,
  }
  const apuFields = APU_SOURCE_COLUMNS.map((label) => ({
    label,
    value: apuSource[label] ?? apuFieldFallbacks[label],
  }))

  // ── 1. Extract and Resolve All 24 Requested Fields ───────────────────
  // 1. Activity/ Product Focus
  const activityOrProductFocus = marker.activityOrProductFocus

  // 3. CIN
  const cin = marker.cin

  // 4. Company Status
  const companyStatus = marker.companyStatus

  // 5. Date of Incorporation
  const dateOfIncorporation = marker.dateOfIncorporation

  // 6. Email Address (As per MCA records)
  const emailAddress = marker.emailAddress

  // 7. FPO Age
  const fpoAge = marker.fpoAge

  // 8. FPO Registered Address
  const fpoRegisteredAddress = marker.fpoRegisteredAddress || marker.registeredAddress

  // 10. RoC
  const roc = marker.roc

  // 11. State Name
  const stateName = marker.stateName || marker.state

  // 13. CEO Name
  const ceoName = marker.ceoName || marker.officer

  // 14. CEO Phone Number
  const ceoPhone = marker.ceoPhone || marker.ceoContact || marker.phone

  // 15. District Name
  const districtName = marker.districtName || marker.district

  // 16. FPO Contact Number
  const fpoContactNumber = marker.contactNumber || marker.ceoContact || marker.ceoPhone || marker.phone

  // 17. FPO Office Address
  const fpoOfficeAddress = marker.fpoOfficeAddress || marker.officeAddress

  // 18. Is the FPO involved in inputs (Eg Seeds, Fertilisers, etc)
  const involvedInInputs = marker.involvedInInputs

  // 19. Number of Members
  const members = marker.members != null ? marker.members.toLocaleString() : undefined

  // 20. Number of Women Members
  const womenMembers = marker.womenMembers != null ? marker.womenMembers.toLocaleString() : undefined

  // 21. Other Major Business Activities
  const otherBusinessActivities = marker.otherBusinessActivities

  // 22. Supporting Agencies
  const supportingAgencies = marker.supportingAgencies

  // 24. Commodities
  const commodities = marker.cropName?.trim()
    ? marker.cropName.split(/[;,/|]/).map((crop) => crop.trim()).filter(Boolean)
    : marker.commodities?.length ? marker.commodities : marker.crops

  // ── Labels adapted respectfully to FPO / APU ────────────────────────
  const fpoAgeLabel = isFpo ? "FPO Age" : "APU Age"
  const fpoRegAddrLabel = isFpo ? "FPO Registered Address" : "APU Registered Address"
  const fpoContactLabel = isFpo ? "FPO Contact Number" : "APU Contact Number"
  const fpoOfficeAddrLabel = isFpo ? "FPO Office Address" : "APU Office Address"
  const fpoInputsLabel = isFpo
    ? "Is the FPO involved in inputs (Eg Seeds, Fertilisers, etc)"
    : "Is the APU involved in inputs (Eg Seeds, Fertilisers, etc)"

  // ── Check if entire categories have any available data ──────────────
  const hasCorporate = [
    isFpo && marker.legalForm,
    isFpo && marker.registrationNumber,
    isFpo && marker.registrationDate,
    cin,
    companyStatus,
    roc,
    dateOfIncorporation,
    fpoAge,
    emailAddress,
  ].some(hasValue) || isFpo

  const hasLeadership = [
    ceoName,
    ceoPhone,
    fpoContactNumber,
    members,
    womenMembers,
  ].some(hasValue) || isFpo

  const hasActivity = [
    activityOrProductFocus,
    commodities,
    involvedInInputs,
    otherBusinessActivities,
    supportingAgencies,
  ].some(hasValue) || isFpo

  const hasLocation = [
    stateName,
    districtName,
    fpoRegisteredAddress,
    fpoOfficeAddress,
  ].some(hasValue) || isFpo

  // If literally no data is available across all fields, render nothing
  if (!hasCorporate && !hasLeadership && !hasActivity && !hasLocation) {
    return null
  }

  // ── Copy All Available Registry Details ──────────────────────────────
  const handleCopyAll = () => {
    const lines: string[] = [`=== ${marker.name} (${marker.type.toUpperCase()}) Registry Record ===`]
    if (hasValue(activityOrProductFocus)) lines.push(`Activity/ Product Focus: ${activityOrProductFocus}`)
    if (hasValue(cin)) lines.push(`CIN: ${cin}`)
    if (hasValue(companyStatus)) lines.push(`Company Status: ${companyStatus}`)
    if (hasValue(dateOfIncorporation)) lines.push(`Date of Incorporation: ${dateOfIncorporation}`)
    if (hasValue(emailAddress)) lines.push(`Email Address (As per MCA records): ${emailAddress}`)
    if (hasValue(fpoAge)) lines.push(`${fpoAgeLabel}: ${fpoAge}`)
    if (hasValue(fpoRegisteredAddress)) lines.push(`${fpoRegAddrLabel}: ${fpoRegisteredAddress}`)
    if (hasValue(roc)) lines.push(`RoC: ${roc}`)
    if (hasValue(stateName)) lines.push(`State Name: ${stateName}`)
    if (hasValue(ceoName)) lines.push(`CEO Name: ${ceoName}`)
    if (hasValue(ceoPhone)) lines.push(`CEO Phone Number: ${ceoPhone}`)
    if (hasValue(districtName)) lines.push(`District Name: ${districtName}`)
    if (hasValue(fpoContactNumber)) lines.push(`${fpoContactLabel}: ${fpoContactNumber}`)
    if (hasValue(fpoOfficeAddress)) lines.push(`${fpoOfficeAddrLabel}: ${fpoOfficeAddress}`)
    if (hasValue(involvedInInputs)) lines.push(`${fpoInputsLabel}: ${involvedInInputs}`)
    if (hasValue(members)) lines.push(`Number of Members: ${members}`)
    if (hasValue(womenMembers)) lines.push(`Number of Women Members: ${womenMembers}`)
    if (hasValue(otherBusinessActivities)) lines.push(`Other Major Business Activities: ${otherBusinessActivities}`)
    if (hasValue(supportingAgencies)) lines.push(`Supporting Agencies: ${supportingAgencies}`)
    if (hasValue(commodities)) lines.push(`Commodities: ${commodities?.join(", ")}`)

    navigator.clipboard?.writeText(lines.join("\n"))
    setCopiedAll(true)
    setTimeout(() => setCopiedAll(false), 2000)
  }

  return (
    <div className="registry-container">
      {/* Registry Top Header */}
      <div className="registry-card registry-card--highlight">
        <div className="registry-card__head">
          <div className="registry-card__title">
            <span>🏛️</span>
            <span>MCA & State Agriculture Registry</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span className="registry-card__badge">Source: {sourceLabel}</span>
            <span className="registry-card__badge">Verification: {verificationLabel}</span>
            <span className="registry-card__badge">Operational: {operationalLabel}</span>
            <button
              type="button"
              className="copy-registry-btn"
              onClick={handleCopyAll}
              title="Copy all available details"
            >
              {copiedAll ? "✓ Copied" : "📋 Copy Details"}
            </button>
          </div>
        </div>

        {/* 1. MCA Corporate & Legal Identity */}
        {hasCorporate && (
          <div className="registry-grid">
            {isFpo && <DetailRow label="Legal Form" value={marker.legalForm} />}
            {isFpo && <DetailRow label="Source Serial No." value={marker.sNo} />}
            <DetailRow label="CIN" value={cin} isMono />
            {isFpo && <DetailRow label="Registration Number" value={marker.registrationNumber} />}
            {isFpo && <DetailRow label="Registration Date" value={marker.registrationDate} />}
            <DetailRow
              label="Company Status"
              value={companyStatus}
              isBadge
              badgeColor={companyStatus === "Active" ? "green" : "orange"}
            />
            <DetailRow label="RoC" value={roc} />
            <DetailRow label="Date of Incorporation" value={dateOfIncorporation} />
            <DetailRow label={fpoAgeLabel} value={fpoAge} />
            <DetailRow
              label="Email Address (As per MCA records)"
              value={emailAddress}
              isEmail
            />
          </div>
        )}
      </div>

      {/* 2. Agricultural Activity, Inputs & Commodities */}
      {hasActivity && (
        <details className="registry-card registry-card--collapsible">
          <summary className="registry-card__head">
            <div className="registry-card__title">
              <span>🌾</span>
              <span>Commodities & Agricultural Operations</span>
            </div>
          </summary>
          <div className="registry-grid">
            <DetailRow
              label="Activity/ Product Focus"
              value={activityOrProductFocus}
            />
            <DetailRow label="Commodities" value={commodities} isCrops />
            <DetailRow
              label={fpoInputsLabel}
              value={involvedInInputs}
              isBadge={typeof involvedInInputs === "boolean"}
              badgeColor="blue"
            />
            <DetailRow
              label="Other Major Business Activities"
              value={otherBusinessActivities}
            />
            <DetailRow
              label="Supporting Agencies"
              value={supportingAgencies}
            />
          </div>
        </details>
      )}

      {/* 3. Leadership, Membership & Scale */}
      {hasLeadership && (
        <details className="registry-card registry-card--collapsible">
          <summary className="registry-card__head">
            <div className="registry-card__title">
              <span>👥</span>
              <span>Leadership & Membership Statistics</span>
            </div>
          </summary>
          <div className="registry-grid">
            <DetailRow label="CEO Name" value={ceoName} />
            <DetailRow label="CEO Phone Number" value={ceoPhone} isPhone />
            <DetailRow label={fpoContactLabel} value={fpoContactNumber} isPhone />
            <DetailRow label="Number of Members" value={members} />
            <DetailRow label="Number of Women Members" value={womenMembers} />
          </div>
        </details>
      )}

      {/* 4. Official Registered & Office Addresses */}
      {hasLocation && (
        <details className="registry-card registry-card--collapsible">
          <summary className="registry-card__head">
            <div className="registry-card__title">
              <span>📍</span>
              <span>Official Registered & Office Addresses</span>
            </div>
          </summary>
          <div className="registry-grid">
            <DetailRow label="State Name" value={stateName} />
            <DetailRow label="District Name" value={districtName} />
            <DetailRow label={fpoRegAddrLabel} value={fpoRegisteredAddress || marker.fpoAddress || marker.address} />
            <DetailRow label="Postal PIN Code" value={marker.pincode} />
            <DetailRow label={fpoOfficeAddrLabel} value={fpoOfficeAddress} />
          </div>
        </details>
      )}

      {/* 5. Authoritative 38-Field Details (Facilities, Products & Financials) */}
      {isFpo && (
        <details className="registry-card registry-card--collapsible">
          <summary className="registry-card__head">
            <div className="registry-card__title">
              <span>🏭</span>
              <span>Facilities, Commercial Products & Financials</span>
            </div>
          </summary>
          <div className="registry-grid">
            <DetailRow label="Promoting Agency" value={marker.promotingAgency} />
            <DetailRow label="Other Promoting Agency" value={marker.otherPromotingAgency} />
            <DetailRow label="Alternative Contact Number" value={marker.alternativeContact} isPhone />
            <DetailRow label="Name of Fund / Scheme" value={marker.fundName} />
            <DetailRow label="Resource Institution" value={marker.resourceInstitution} />
            <DetailRow label="CBBO / POPI Name" value={marker.cbboName} />
            <DetailRow label="CBBO / POPI Contact" value={marker.cbboContact} isPhone />
            <DetailRow label="Brand Name" value={marker.brandName} />
            <DetailRow label="Working Products" value={marker.workingProductName} />
            <DetailRow label="Licenses Held" value={marker.licenses} />
            <DetailRow label="Available Quantity for Sale" value={formatWeight(marker.availableQuantityForSale)} />
            <DetailRow label="Produce Quantity" value={formatWeight(marker.produceQuantity)} />
            <DetailRow label="Annual Turnover FY1" value={marker.turnoverFY1} />
            <DetailRow label="Annual Turnover FY2" value={marker.turnoverFY2} />
            <DetailRow label="Annual Turnover FY3" value={marker.turnoverFY3} />
            <DetailRow label="Net Profit/Loss FY3" value={marker.netProfitLossFY3} />
            <DetailRow label="Turnover Growth FY2–FY3" value={marker.turnoverGrowthPercent} />
            <DetailRow label="Processing Facility" value={marker.hasProcessingFacility === true ? "Yes" : marker.hasProcessingFacility === false ? "No" : marker.hasProcessingFacility} />
            <DetailRow label="Willing for Contract Farming" value={marker.willingForContractFarming === true ? "Yes" : marker.willingForContractFarming === false ? "No" : marker.willingForContractFarming} />
            <DetailRow label="Main Target Markets" value={marker.mainMarkets} />
            <DetailRow label="Remarks" value={marker.remarks} />
          </div>
        </details>
      )}

      {!isFpo && (
        <details className="registry-card registry-card--collapsible" open={fullView}>
          <summary className="registry-card__head">
            <div className="registry-card__title">
              <span>🏭</span>
              <span>APU Source Register</span>
            </div>
          </summary>
          <div className="registry-grid">
            {apuFields.map(({ label, value }) => (
              <DetailRow
                key={label}
                label={label}
                value={
                  value == null
                    ? undefined
                    : Array.isArray(value)
                      ? value.map(String)
                      : typeof value === "string" || typeof value === "number" || typeof value === "boolean"
                        ? value
                        : String(value)
                }
                isPhone={/contact no\.?|telephone/i.test(label)}
                isEmail={/^email id$/i.test(label)}
                isCrops={/products being produced|raw material \(mou\)/i.test(label)}
              />
            ))}
          </div>
        </details>
      )}
    </div>
  )
}
