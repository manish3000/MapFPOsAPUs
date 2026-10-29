import { useState } from "react"
import type { MarkerItem } from "../../types"
import CropIcon from "../common/CropIcon"

interface OfficialRegistryDetailsProps {
  marker: MarkerItem
  fullView?: boolean
}

// Strict availability guard: if not available, do not show
function hasValue(val: unknown): boolean {
  if (val === undefined || val === null) return false
  if (typeof val === "string") {
    const trimmed = val.trim()
    return trimmed.length > 0 && trimmed !== "—" && trimmed !== "-" && trimmed.toLowerCase() !== "n/a"
  }
  if (typeof val === "number") return !isNaN(val) && val > 0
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

  // STRICT REQUIREMENT: If not available then don't show
  if (!hasValue(value)) return null

  const handleCopy = (text: string) => {
    navigator.clipboard?.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }

  // Commodities / crops array
  if (Array.isArray(value) || isCrops) {
    const arr = Array.isArray(value)
      ? value
      : String(value).split(",").map((s) => s.trim())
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

  // ── 1. Extract and Resolve All 24 Requested Fields ───────────────────
  // 1. Activity/ Product Focus
  const activityOrProductFocus = marker.activityOrProductFocus

  // 2. Authorized Capital
  const authorizedCapital = marker.authorizedCapital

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

  // 9. Paid up Capital
  const paidUpCapital = marker.paidUpCapital

  // 10. RoC
  const roc = marker.roc

  // 11. State Name
  const stateName = marker.stateName || marker.state

  // 12. Last Year's Turnover (in Lakhs)
  const lastYearTurnoverLakhs = marker.lastYearTurnoverLakhs || marker.turnover

  // 13. CEO Name
  const ceoName = marker.ceoName || marker.officer

  // 14. CEO Phone Number
  const ceoPhone = marker.ceoPhone || (isFpo ? marker.phone : undefined)

  // 15. District Name
  const districtName = marker.districtName || marker.district

  // 16. FPO Contact Number
  const fpoContactNumber = marker.contactNumber || marker.phone

  // 17. FPO Office Address
  const fpoOfficeAddress = marker.fpoOfficeAddress || marker.officeAddress

  // 18. Is the FPO involved in inputs (Eg Seeds, Fertilisers, etc)
  const involvedInInputs = marker.involvedInInputs

  // 19. Number of Members
  const members = marker.members !== undefined && marker.members > 0 ? marker.members.toLocaleString() : undefined

  // 20. Number of Women Members
  const womenMembers = marker.womenMembers !== undefined && marker.womenMembers > 0 ? marker.womenMembers.toLocaleString() : undefined

  // 21. Other Major Business Activities
  const otherBusinessActivities = marker.otherBusinessActivities

  // 22. Supporting Agencies
  const supportingAgencies = marker.supportingAgencies

  // 23. Total Land Coverage
  const totalLandCoverage = marker.totalLandCoverage

  // 24. Commodities
  const commodities =
    marker.commodities && marker.commodities.length > 0
      ? marker.commodities
      : marker.crops && marker.crops.length > 0
        ? marker.crops
        : undefined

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
    cin,
    companyStatus,
    roc,
    dateOfIncorporation,
    fpoAge,
    authorizedCapital,
    paidUpCapital,
    emailAddress,
  ].some(hasValue)

  const hasLeadership = [
    ceoName,
    ceoPhone,
    fpoContactNumber,
    members,
    womenMembers,
    lastYearTurnoverLakhs,
    totalLandCoverage,
  ].some(hasValue)

  const hasActivity = [
    activityOrProductFocus,
    commodities,
    involvedInInputs,
    otherBusinessActivities,
    supportingAgencies,
  ].some(hasValue)

  const hasLocation = [
    stateName,
    districtName,
    fpoRegisteredAddress,
    fpoOfficeAddress,
  ].some(hasValue)

  // If literally no data is available across all 24 fields, render nothing
  if (!hasCorporate && !hasLeadership && !hasActivity && !hasLocation) {
    return null
  }

  // ── Copy All Available Registry Details ──────────────────────────────
  const handleCopyAll = () => {
    const lines: string[] = [`=== ${marker.name} (${marker.type.toUpperCase()}) Registry Record ===`]
    if (hasValue(activityOrProductFocus)) lines.push(`Activity/ Product Focus: ${activityOrProductFocus}`)
    if (hasValue(authorizedCapital)) lines.push(`Authorized Capital: ${authorizedCapital}`)
    if (hasValue(cin)) lines.push(`CIN: ${cin}`)
    if (hasValue(companyStatus)) lines.push(`Company Status: ${companyStatus}`)
    if (hasValue(dateOfIncorporation)) lines.push(`Date of Incorporation: ${dateOfIncorporation}`)
    if (hasValue(emailAddress)) lines.push(`Email Address (As per MCA records): ${emailAddress}`)
    if (hasValue(fpoAge)) lines.push(`${fpoAgeLabel}: ${fpoAge}`)
    if (hasValue(fpoRegisteredAddress)) lines.push(`${fpoRegAddrLabel}: ${fpoRegisteredAddress}`)
    if (hasValue(paidUpCapital)) lines.push(`Paid up Capital: ${paidUpCapital}`)
    if (hasValue(roc)) lines.push(`RoC: ${roc}`)
    if (hasValue(stateName)) lines.push(`State Name: ${stateName}`)
    if (hasValue(lastYearTurnoverLakhs)) lines.push(`Last Year's Turnover (in Lakhs): ${lastYearTurnoverLakhs}`)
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
    if (hasValue(totalLandCoverage)) lines.push(`Total Land Coverage: ${totalLandCoverage}`)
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
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {marker.isSample !== undefined && (
              <span
                className="registry-card__badge"
                style={{
                  backgroundColor: marker.isSample ? "#fef3c7" : "#dcfce7",
                  color: marker.isSample ? "#92400e" : "#166534",
                  border: `1px solid ${marker.isSample ? "#fde68a" : "#86efac"}`,
                }}
              >
                {marker.isSample ? "🧪 Sample Data" : "🏛️ Official Record"}
              </span>
            )}
            {marker.verified && (
              <span className="registry-card__badge">✓ Verified</span>
            )}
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
            <DetailRow label="CIN" value={cin} isMono />
            <DetailRow
              label="Company Status"
              value={companyStatus}
              isBadge
              badgeColor={companyStatus === "Active" ? "green" : "orange"}
            />
            <DetailRow label="RoC" value={roc} />
            <DetailRow label="Date of Incorporation" value={dateOfIncorporation} />
            <DetailRow label={fpoAgeLabel} value={fpoAge} />
            <DetailRow label="Authorized Capital" value={authorizedCapital} />
            <DetailRow label="Paid up Capital" value={paidUpCapital} />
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
        <div className="registry-card">
          <div className="registry-card__head">
            <div className="registry-card__title">
              <span>🌾</span>
              <span>Commodities & Agricultural Operations</span>
            </div>
          </div>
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
        </div>
      )}

      {/* 3. Leadership, Membership & Scale */}
      {hasLeadership && (
        <div className="registry-card">
          <div className="registry-card__head">
            <div className="registry-card__title">
              <span>👥</span>
              <span>Leadership & Membership Statistics</span>
            </div>
          </div>
          <div className="registry-grid">
            <DetailRow label="CEO Name" value={ceoName} />
            <DetailRow label="CEO Phone Number" value={ceoPhone} isPhone />
            <DetailRow label={fpoContactLabel} value={fpoContactNumber} isPhone />
            <DetailRow label="Number of Members" value={members} />
            <DetailRow label="Number of Women Members" value={womenMembers} />
            <DetailRow
              label="Last Year's Turnover (in Lakhs)"
              value={lastYearTurnoverLakhs}
            />
            <DetailRow label="Total Land Coverage" value={totalLandCoverage} />
          </div>
        </div>
      )}

      {/* 4. Official Registered & Office Addresses */}
      {hasLocation && (
        <div className="registry-card">
          <div className="registry-card__head">
            <div className="registry-card__title">
              <span>📍</span>
              <span>Official Registered & Office Addresses</span>
            </div>
          </div>
          <div className="registry-grid">
            <DetailRow label="State Name" value={stateName} />
            <DetailRow label="District Name" value={districtName} />
            <DetailRow label={fpoRegAddrLabel} value={fpoRegisteredAddress || marker.fpoAddress || marker.address} />
            {marker.pincode && <DetailRow label="Postal PIN Code" value={marker.pincode} />}
            <DetailRow label={fpoOfficeAddrLabel} value={fpoOfficeAddress} />
          </div>
        </div>
      )}

      {/* 5. Authoritative 38-Field Details (Facilities, Products & Financials) */}
      {isFpo && (
        <div className="registry-card">
          <div className="registry-card__head">
            <div className="registry-card__title">
              <span>🏭</span>
              <span>Facilities, Commercial Products & Financials</span>
            </div>
          </div>
          <div className="registry-grid">
            <DetailRow label="Promoting Agency" value={marker.promotingAgency} />
            {marker.otherPromotingAgency && (
              <DetailRow label="Other Promoting Agency" value={marker.otherPromotingAgency} />
            )}
            <DetailRow label="Name of Fund / Scheme" value={marker.fundName} />
            <DetailRow label="Resource Institution" value={marker.resourceInstitution} />
            <DetailRow label="CBBO / POPI Name" value={marker.cbboName} />
            <DetailRow label="CBBO / POPI Contact" value={marker.cbboContact} isPhone />
            <DetailRow label="Brand Name" value={marker.brandName} />
            <DetailRow label="Working Products" value={marker.workingProductName} />
            <DetailRow label="Available Qty for Sale" value={marker.availableQuantityForSale} />
            <DetailRow label="Total Produce Qty" value={marker.produceQuantity} />
            <DetailRow label="Licenses Held" value={marker.licenses} />
            <DetailRow
              label="Processing Facility"
              value={marker.hasProcessingFacility === "Yes" || marker.hasProcessingFacility === true ? "Available" : "No"}
              isBadge
              badgeColor={marker.hasProcessingFacility === "Yes" || marker.hasProcessingFacility === true ? "green" : "orange"}
            />
            <DetailRow
              label="Willing for Contract Farming"
              value={marker.willingForContractFarming === "Yes" || marker.willingForContractFarming === true ? "Yes" : "No"}
              isBadge
              badgeColor={marker.willingForContractFarming === "Yes" || marker.willingForContractFarming === true ? "green" : "orange"}
            />
            <DetailRow label="Main Target Markets" value={marker.mainMarkets} />
            <DetailRow label="Annual Turnover FY1" value={marker.turnoverFY1} />
            <DetailRow label="Annual Turnover FY2" value={marker.turnoverFY2} />
            <DetailRow label="Annual Turnover FY3" value={marker.turnoverFY3} />
            <DetailRow label="Net Profit/Loss FY3" value={marker.netProfitLossFY3} />
            <DetailRow label="Turnover Growth FY2–FY3" value={marker.turnoverGrowthPercent} />
            <DetailRow label="Remarks" value={marker.remarks} />
          </div>
        </div>
      )}
    </div>
  )
}
