import CropProductTable from "../../admin/components/CropProductTable"
import { confirmedDetailKg } from "../../utils/cropDetails"
import { formatWeight, recordWeightKg } from "../../utils/weight"
import { useState, useMemo, useEffect, useRef, type ReactNode } from "react"
import Icon from "../common/Icon"
import Tag from "../common/Tag"
import type { MarkerItem } from "../../types"
import type { MatchResult } from "../../types"
import type { IconName } from "../../types"
import { analyticsApi } from "../../lib/apiClient"
import { formatKm } from "../../utils/distance"
import OfficialRegistryDetails from "./OfficialRegistryDetails"
import CropIcon from "../common/CropIcon"
import { formatOrganizationLocation } from "../../utils/organizationLocation"
import { commodityBalances, findMatches } from "../../utils/matching"
import { commodityLabel, normalizeCommodity } from "../../utils/commodities"
import { contactPhones, detailText, detailFlag, recordSourceLabel } from "../../utils/detailDisplay"
import "./profileDetails.css"

interface ProfileDrawerProps {
  marker: MarkerItem
  allMarkers: MarkerItem[]
  onClose: () => void
  onSelectPartner?: (partner: MarkerItem) => void
  onFindNearestRoadPartner?: () => void
  routeSearchLoading?: boolean
  routeSearchMessage?: string
  currentPartnerId?: number | null
  activeDistrict?: string | null
  highlightedCommodity?: string | null
  onHighlightCommodity?: (commodity: string) => void
  onBackToDistrict?: () => void
  routeSummary?: ReactNode
}

const sectionShortLabels: Record<string, string> = {
  "MCA & Registry": "Registry", "Products & Capacity": "Products",
  "Partner Matches": "Matches", "Location & Infrastructure": "Location",
  "Financial Information": "Financials",
}

const sections: { label: string; icon: IconName }[] = [
  { label: "Overview", icon: "spark" },
  { label: "MCA & Registry", icon: "building" },
  { label: "Products & Capacity", icon: "leaf" },
  { label: "Partner Matches", icon: "users" },
  { label: "Location & Infrastructure", icon: "map" },
  { label: "Contacts", icon: "phone" },
  { label: "Financial Information", icon: "ruler" },
]

function DetailFields({ rows, financial = false }: { rows: [string, unknown][]; financial?: boolean }) {
  return <div className={`drawer-info-grid ${financial ? "drawer-info-grid--financial" : ""}`}>{rows.map(([label, value]) => {
    const display = detailText(value)
    return <article className="drawer-info-card" key={label}><small>{label}</small><strong className={display === "Not provided" ? "is-na" : undefined}>{display}</strong></article>
  })}</div>
}

export default function ProfileDrawer({
  marker,
  allMarkers,
  onClose,
  onSelectPartner,
  onFindNearestRoadPartner,
  routeSearchLoading = false,
  routeSearchMessage = "",
  currentPartnerId,
  activeDistrict,
  highlightedCommodity = null,
  onHighlightCommodity,
  onBackToDistrict,
  routeSummary,
}: ProfileDrawerProps) {
  const [tab, setTab] = useState("Overview")
  const [sectionMenuOpen, setSectionMenuOpen] = useState(false)
  const [sortBy, setSortBy] = useState<"distance" | "name">("distance")
  const [matchDistrictFilter, setMatchDistrictFilter] = useState("all")
  const [matchCropFilter, setMatchCropFilter] = useState("all")
  const [matchMaxDistance, setMatchMaxDistance] = useState(300)
  const [matchMinSupply, setMatchMinSupply] = useState(0)
  const [matchMinDemand, setMatchMinDemand] = useState(0)
  const [matches, setMatches] = useState<MatchResult[]>([])
  const [matchesLoading, setMatchesLoading] = useState(false)
  const [matchesError, setMatchesError] = useState(false)
  const [matchAttempt, setMatchAttempt] = useState(0)
  const bodyRef = useRef<HTMLDivElement>(null)
  const compatibleMatches = useMemo(() => matches.filter((match) => {
    if (matchDistrictFilter !== "all" && match.marker.district !== matchDistrictFilter) return false
    if (matchCropFilter !== "all" && !match.sharedCrops.some((crop) => normalizeCommodity(crop) === normalizeCommodity(matchCropFilter))) return false
    if (match.distanceKm > matchMaxDistance) return false
    const fpo = marker.type === "fpo" ? marker : match.marker
    const apu = marker.type === "apu" ? marker : match.marker
    const balances = match.commodityBalances || commodityBalances(fpo, apu, match.sharedCrops)
    const relevantBalances = matchCropFilter === "all" ? balances : balances.filter((balance) => normalizeCommodity(balance.commodity) === normalizeCommodity(matchCropFilter))
    const supply = Math.max(0, ...relevantBalances.map((balance) => balance.supplyKg ?? 0))
    const demand = Math.max(0, ...relevantBalances.map((balance) => balance.demandKg ?? 0))
    return supply >= matchMinSupply && demand >= matchMinDemand
  }), [matches, matchDistrictFilter, matchCropFilter, matchMaxDistance, matchMinSupply, matchMinDemand, marker])
  const sortedMatches = useMemo(() => [...compatibleMatches].sort((a, b) => sortBy === "name" ? a.marker.name.localeCompare(b.marker.name) : a.distanceKm - b.distanceKm), [compatibleMatches, sortBy])
  const nearestMatch = useMemo(() => [...matches].sort((a, b) => a.distanceKm - b.distanceKm)[0], [matches])

  useEffect(() => { setTab("Overview"); setSectionMenuOpen(false); bodyRef.current?.scrollTo?.(0, 0) }, [marker.id, marker.type])
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") { if (sectionMenuOpen) setSectionMenuOpen(false); else onClose() } }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [onClose, sectionMenuOpen])

  useEffect(() => {
    setMatches([]); setMatchesError(false)
    if (!marker.apiId) {
      setMatches(findMatches(marker, allMarkers, "distance"))
      setMatchesLoading(false)
      return
    }
    setMatchesLoading(true)
    let active = true
    analyticsApi.matching({ [marker.type === "fpo" ? "fpo_id" : "apu_id"]: marker.apiId, max_distance_km: 20000, limit: 100 })
      .then(({ matches: records }) => {
        if (!active) return
        const results = records.flatMap((record) => {
          const candidate = allMarkers.find((item) => item.apiId === record.id || String(item.id) === record.id)
              if (!candidate) return []
              const fpo = marker.type === "fpo" ? marker : candidate
              const apu = marker.type === "apu" ? marker : candidate
              return [{ marker: candidate, score: record.score, distanceKm: record.distance_km, sharedCrops: record.shared_crops, commodityBalances: commodityBalances(fpo, apu, record.shared_crops) }]
        })
        setMatches(results.length ? results : findMatches(marker, allMarkers, "distance").filter((match) => match.sharedCrops.length > 0 && Number.isFinite(match.distanceKm)))
      }).catch((error) => { if (active) { setMatches(findMatches(marker, allMarkers, "distance").filter((match) => match.sharedCrops.length > 0 && Number.isFinite(match.distanceKm))); setMatchesError(false); console.error("Server partner lookup failed; using registry-based matches", error) } })
      .finally(() => { if (active) setMatchesLoading(false) })
    return () => { active = false }
  }, [marker.apiId, marker.type, allMarkers, matchAttempt])

  const isFpo = marker.type === "fpo"
  const sourceStatus = recordSourceLabel(marker)
  const verificationStatus = marker.verified === undefined ? "N/A" : marker.verified ? "Verified" : "Unverified"
  const operationalStatus = marker.lifecycle?.trim() || "N/A"
  const hasOfficialData = marker.isSample !== true && marker.recordSource !== "sample"
  const phones = contactPhones(marker.contactNumber, marker.ceoContact, marker.ceoPhone, marker.phone)
  const contactPhone = phones[0]
  const contactPerson = detailText(marker.ceoName || marker.officer)
  const contactEmail = detailText(marker.emailAddress || marker.emailId, "")
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)
  const registeredOffice = hasOfficialData ? marker.officeAddress || marker.registeredAddress || marker.fpoOfficeAddress || marker.fpoRegisteredAddress || marker.fpoAddress || marker.address : undefined
  const registeredLocation = hasOfficialData ? formatOrganizationLocation(marker) : "Location not provided in database"
  const members = hasOfficialData ? marker.members : undefined
  const confirmedProduction = (marker.cropDetails || []).map(row => confirmedDetailKg(row, "produce")).filter((value): value is number => value !== null)
  const apuRequirementKg = !isFpo ? recordWeightKg(marker as unknown as Record<string, unknown>, "rawMaterialRequirements") : null
  const apuProcurementKg = !isFpo ? recordWeightKg(marker as unknown as Record<string, unknown>, "procurementQuantity") : null
  const apuCapacityKg = !isFpo ? recordWeightKg(marker as unknown as Record<string, unknown>, "processingCapacity") : null
  const confirmedSupply = isFpo ? (marker.cropDetails || []).map(row => confirmedDetailKg(row, "available")).filter((value): value is number => value !== null) : []
  const volume = !hasOfficialData ? undefined : !isFpo ? marker.processingCapacity : marker.cropDetails?.length
    ? confirmedProduction.length ? `${confirmedProduction.reduce((sum, value) => sum + value, 0)} KG` : undefined
    : marker.produceQuantity
  const annualProductionForCrop = (crop: string) => {
    if (!hasOfficialData) return undefined
    if (marker.cropDetails?.length) {
      const values = marker.cropDetails.filter(row => normalizeCommodity(row.crop) === normalizeCommodity(crop)).map(row => confirmedDetailKg(row, "produce")).filter((value): value is number => value !== null)
      return values.length ? `${values.reduce((sum, value) => sum + value, 0).toLocaleString("en-IN")} KG` : undefined
    }
    if (!marker.produceQuantity) return undefined
    const normalize = (value: string) => value.trim().toLocaleLowerCase()
    const cropNames = (marker.cropName || "").split(/[;,/|]/).map(normalize).filter(Boolean)
    if (cropNames.length === 1 && cropNames[0] === normalize(crop)) return formatWeight(marker.produceQuantity)
    if (marker.crops.length === 1 && normalize(marker.crops[0]) === normalize(crop)) return formatWeight(marker.produceQuantity)

    return marker.produceQuantity.split(/[;,/|]/).map((entry) => {
      const match = entry.match(/^\s*(.+?)\s*[:=]\s*(.+?)\s*$/)
      return match && normalize(match[1]) === normalize(crop) ? formatWeight(match[2]) : undefined
    }).find(Boolean)
  }

  const originalCommodities = isFpo && marker.cropName?.trim()
    ? marker.cropName.split(/[;,/|]/).map((commodity) => commodity.trim()).filter(Boolean)
    : marker.commodities?.length
      ? marker.commodities
      : marker.crops
  const activeSection = sections.find((section) => section.label === tab) || sections[0]
  const financialDetails: [string, unknown][] = [
    ["Annual turnover", marker.turnover],
    ["Last year turnover (lakhs)", marker.lastYearTurnoverLakhs],
    ["Turnover FY 1 (₹)", marker.turnoverFY1],
    ["Turnover FY 2 (₹)", marker.turnoverFY2],
    ["Turnover FY 3 (₹)", marker.turnoverFY3],
    ["Net profit / loss FY 3 (₹)", marker.netProfitLossFY3],
    ["Turnover growth (%)", marker.turnoverGrowthPercent],
    ["Authorized capital", marker.authorizedCapital],
    ["Paid-up capital", marker.paidUpCapital],
  ]
  const locationDetails: [string, unknown][] = [
    ["Registered address", registeredOffice],
    ["Village / locality", marker.village || marker.locality || marker.sourceData?.Village],
    ["Block / tehsil", marker.block || marker.sourceData?.Block],
    ["District", marker.districtName || marker.district],
    ["State", marker.stateName || marker.state],
    ["PIN code", marker.pincode],
    ["Map location", registeredLocation],
    ["Land coverage", marker.totalLandCoverage],
    ["Processing facility", detailFlag(marker.hasProcessingFacility)],
    ["Processing capacity", formatWeight(marker.processingCapacity)],
    ["Permanent units", marker.permanentUnits],
  ]
  const changeSection = (section: string) => { setTab(section); setSectionMenuOpen(false); bodyRef.current?.scrollTo?.(0, 0) }

  return (
    <aside aria-label={`${marker.type.toUpperCase()} details: ${marker.name}`} className={`profile-drawer organization-profile ${!isFpo ? "organization-profile--apu" : ""} ${routeSummary ? "profile-drawer--route-only" : ""}`}>
      <div className="sheet-grabber" />

      {routeSummary}

      {activeDistrict && onBackToDistrict && (
        <button
          type="button"
          className="back-to-district-btn"
          onClick={onBackToDistrict}
          title={`Return to ${activeDistrict} directory`}
        >
          <span style={{ fontSize: 13 }}>←</span>
          <span>Back to {activeDistrict} List</span>
        </button>
      )}

      <div className="drawer-top">
        <span className="profile-panel-label"><span className="profile-panel-symbol"><Icon name={isFpo ? "leaf" : "factory"} size={18} /></span>{isFpo ? "Producer organization" : "Processing unit"}</span>
        <button className="icon-btn" onClick={onClose} title="Close drawer" aria-label="Close organization details">
          <Icon name="x" size={17} />
        </button>
      </div>

      <div className="profile-title">
        <div className="badge-row">
          <Tag tone={isFpo ? "green" : "orange"}>
            {marker.type.toUpperCase()}
          </Tag>
          <Tag tone="neutral">Source: {sourceStatus}</Tag>
          <Tag tone={marker.verified ? "green" : "orange"}>{verificationStatus}</Tag>
          {operationalStatus !== "N/A" && <Tag tone="neutral">{operationalStatus}</Tag>}
          {marker.border && <Tag tone="blue">Border District</Tag>}
        </div>
        <h2>{marker.name}</h2>
        {marker.externalFpoId && <p>FPO ID: {marker.externalFpoId}</p>}
        {(marker.mergedFpoIds?.length || 0) > 1 && <p>Grouped master IDs: {marker.mergedFpoIds?.join(", ")}</p>}
        <p className="profile-title__location">
          <Icon name="location" size={13} />
          <span>{formatOrganizationLocation(marker)}</span>
        </p>
        {(marker.fpoAddress || marker.address) && (
          <p className="profile-title__address">
            📍 {marker.fpoAddress || marker.address}
          </p>
        )}
      </div>

      {/* Quick Action Bar */}
      <div className="profile-actions">
        <button
          className={`paction-btn paction-btn--primary ${!isFpo ? "paction-btn--supplier" : ""}`}
          onClick={() => changeSection("Partner Matches")}
          aria-label={`Find ${matches.length} ${isFpo ? "APU buyers" : "FPO suppliers"}`}
        >
          <Icon name="users" size={16} />
          <span>Find {isFpo ? "APU Buyers" : "FPO Suppliers"}</span>
          <span className="paction-btn__count">{matchesLoading ? "…" : matches.length}</span>
        </button>
        <button
          className="paction-btn paction-btn--secondary"
          disabled={routeSearchLoading || !onFindNearestRoadPartner}
          onClick={onFindNearestRoadPartner}
          title={routeSearchLoading ? "Searching reachable road routes" : `Find the nearest reachable ${isFpo ? "APU" : "FPO"} by road`}
        >
          <Icon name="route" size={14} />
          {routeSearchLoading ? "Searching roads…" : isFpo ? "FPO → APU" : "APU → FPO"}
        </button>
      </div>
      {routeSearchMessage && <p className="profile-route-search-message" role="status">{routeSearchMessage}</p>}

      <section className="profile-commodities" aria-label="Organization commodities">
        <strong>{isFpo ? "Commodities produced" : "Commodities used"}</strong>
        <div className="profile-commodities__list">
          {originalCommodities.length > 0 ? originalCommodities.map((crop) => (
            <button
              className={`profile-commodity-chip${highlightedCommodity?.toLocaleLowerCase() === crop.toLocaleLowerCase() ? " is-highlighted" : ""}`}
              key={crop}
              type="button"
              aria-pressed={highlightedCommodity?.toLocaleLowerCase() === crop.toLocaleLowerCase()}
              title={`Highlight ${crop} suppliers and buyers on the map`}
              onClick={() => onHighlightCommodity?.(crop)}
            >
              <CropIcon crop={crop} size={14} />
              {crop}
            </button>
          )) : <span className="profile-commodities__empty">No commodities recorded</span>}
        </div>
      </section>

      <div className="drawer-content-layout">
        <nav className="drawer-section-nav" aria-label="Organization detail sections">
          {sections.map((section) => <button type="button" key={section.label} title={section.label} aria-label={section.label} className={tab === section.label ? "active" : ""} aria-current={tab === section.label ? "page" : undefined} onClick={() => changeSection(section.label)}>
            <Icon name={section.icon} size={15} /><span>{sectionShortLabels[section.label] || section.label}</span>{section.label === "Partner Matches" && <span className="drawer-section-nav__count">{matchesLoading ? "…" : matches.length}</span>}
          </button>)}
        </nav>
        <div className="drawer-section-mobile">
          <button type="button" className="drawer-section-mobile__trigger" aria-expanded={sectionMenuOpen} aria-haspopup="menu" onClick={() => setSectionMenuOpen((open) => !open)}>
            <Icon name={activeSection.icon} size={17} /><span><small>VIEWING SECTION</small><strong>{activeSection.label}</strong></span><Icon name="chevron" size={16} className={sectionMenuOpen ? "is-open" : ""} />
          </button>
          {sectionMenuOpen && <div className="drawer-section-mobile__menu" role="menu">{sections.map((section) => <button type="button" role="menuitem" key={section.label} className={tab === section.label ? "active" : ""} onClick={() => changeSection(section.label)}>
            <Icon name={section.icon} size={16} /><span>{section.label}</span>{section.label === "Partner Matches" && <span className="drawer-section-nav__count">{matches.length}</span>}
          </button>)}</div>}
        </div>
        <div className="drawer-body" ref={bodyRef}>
        {/* Tab 1: OVERVIEW */}
        {tab === "Overview" && (
          <>
            <div className="callout">
              <Icon name="spark" size={16} />
              <div>
                <strong>
                  {isFpo ? "Farmer Producer Organization" : "Agro Processing Unit"}
                </strong>
                <span>
                  {isFpo
                    ? "Produces and aggregates member farm yields for bulk commercial dispatch."
                    : "Secondary & tertiary processing facility connecting local growers to retail markets."}
                </span>
              </div>
            </div>

            {/* Key facts */}
            <div className="facts-card">
              <div className="card-head">
                <div className="card-head-title">
                  <span>Operational Statistics</span>
                  <small>{hasOfficialData ? "Registry data" : "Official figures unavailable"}</small>
                </div>
              </div>
              <div className="facts-grid">
                <div className="fact-cell">
                  <small>{isFpo ? "Member Farmers" : "Associated Staff"}</small>
                  <strong>{members != null ? members.toLocaleString() : "N/A"}</strong>
                </div>
                <div className="fact-cell">
                  <small>{isFpo ? "Confirmed production" : "Processing Capacity"}</small>
                  <strong>{formatWeight(volume)}</strong>
                </div>
                {!isFpo && marker.permanentUnits != null && hasOfficialData && (
                  <div className="fact-cell">
                    <small>Permanent Units</small>
                    <strong>{marker.permanentUnits.toLocaleString()}</strong>
                  </div>
                )}
              </div>
            </div>

            {/* Official MCA & Agricultural Registry Details (All available fields displayed) */}
            <section className="drawer-detail-section">
              <div className="drawer-detail-section__heading"><Icon name={isFpo ? "building" : "factory"} size={18} /><h3>Organization at a glance</h3></div>
              <div className="drawer-info-grid">{[
                ["Legal form", marker.legalForm], ["Registration / CIN", marker.registrationNumber || marker.cin],
                ["Contact person", contactPerson], ["Primary activity", marker.activityOrProductFocus],
                ...(isFpo ? [["Promoting agency", marker.promotingAgency], ["Women members", marker.womenMembers]] : [["Commodities used", originalCommodities.join(", ")], ["Procurement quantity", formatWeight(marker.procurementQuantity)]]),
              ].map(([label, value]) => <article className="drawer-info-card" key={String(label)}><small>{label}</small><strong>{detailText(value)}</strong></article>)}</div>
              <button type="button" className="profile-text-button" onClick={() => changeSection("MCA & Registry")}>View registration details <Icon name="chevronRight" size={14} /></button>
            </section>

            {/* Quick Match Highlight */}
            {nearestMatch && (
              <div className="quick-match-promo">
                <div className="quick-match-promo__head">
                  <Icon name="link" size={14} />
                  <strong>Nearest Partner</strong>
                </div>
                <div className="quick-match-promo__body">
                  <div>
                    <p>{nearestMatch.marker.name}</p>
                    <small>{nearestMatch.marker.district} · {formatKm(nearestMatch.distanceKm)} away</small>
                  </div>
                  <button
                    className="view-route-btn"
                    disabled={!onSelectPartner}
                    onClick={() => onSelectPartner?.(nearestMatch.marker)}
                  >
                    View Route
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {/* Tab: MCA & REGISTRY */}
        {tab === "MCA & Registry" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <OfficialRegistryDetails marker={marker} fullView />
            {!isFpo && marker.sourceData && <section className="drawer-detail-section">
              <div className="drawer-detail-section__heading"><Icon name="building" size={18} /><div><h3>Original APU workbook fields</h3><p>Values retained from the supplied source workbook.</p></div></div>
              <DetailFields rows={Object.entries(marker.sourceData).filter(([, value]) => value !== null && value !== undefined && String(value).trim() !== "")} />
            </section>}
          </div>
        )}

        {/* Tab: PRODUCTS & CAPACITY */}
        {tab === "Products & Capacity" && (
          <div className="profile-products">
          {isFpo && <CropProductTable rows={marker.cropDetails} compact />}
          {(!isFpo || !marker.cropDetails?.some(row => row.isActive !== false)) && <div className="supply-card">
            <div className="supply-head">
              <div>
                <span>{isFpo ? "Crop production" : "Intake & Processing Demand"}</span>
                <small style={{ display: "block", marginTop: 2, color: "#64748b", fontSize: 10 }}>
                  {isFpo
                    ? "Annual production is shown when the record identifies it by crop"
                    : hasOfficialData ? "Values shown from the organization registry" : "Official commodity figures unavailable"}
                </small>
              </div>
            </div>

            <div className="detail-quantity-kpis">
              {isFpo ? <>
                <article><small>Confirmed production</small><strong>{confirmedProduction.length ? `${confirmedProduction.reduce((sum, value) => sum + value, 0).toLocaleString("en-IN")} KG` : "Unavailable"}</strong><span>Reviewed crop rows</span></article>
                <article><small>Available supply</small><strong>{confirmedSupply.length ? `${confirmedSupply.reduce((sum, value) => sum + value, 0).toLocaleString("en-IN")} KG` : "Unavailable"}</strong><span>Reviewed crop rows</span></article>
              </> : <>
                <article><small>Raw-material demand</small><strong>{apuRequirementKg == null ? "Unit or value unavailable" : `${apuRequirementKg.toLocaleString("en-IN")} KG`}</strong><span>Source quantity converted to KG</span></article>
                <article><small>Procurement recorded</small><strong>{apuProcurementKg == null ? "Unit or value unavailable" : `${apuProcurementKg.toLocaleString("en-IN")} KG`}</strong><span>Procured input quantity</span></article>
                <article><small>Processing capacity</small><strong>{apuCapacityKg == null ? "Unit or value unavailable" : `${apuCapacityKg.toLocaleString("en-IN")} KG`}</strong><span>Reported capacity</span></article>
              </>}
            </div>

            <div className="crop-capsules-grid">
              {marker.crops.map((crop) => (
                <div key={crop} className="crop-card">
                  <div className="crop-card__header">
                    <div className="crop-card__icon"><CropIcon crop={crop} size={17} /></div>
                    <div className="crop-card__title">
                      <strong>{commodityLabel(crop)}</strong>
                      <small>{isFpo ? "FPO crop" : "Raw Commodity Demanded"}</small>
                    </div>
                  </div>
                  {isFpo && <div className="crop-card__metrics">
                      <div>
                        <span>Production</span>
                        <strong>{annualProductionForCrop(crop) || "N/A"}</strong>
                      </div>
                  </div>}
                  {!isFpo && <div className="crop-card__metrics">
                    <div><span>Estimated demand allocation</span><strong>{apuRequirementKg == null ? "Unavailable" : `${(apuRequirementKg / Math.max(marker.crops.length, 1)).toLocaleString("en-IN")} KG`}</strong></div>
                    {marker.crops.length > 1 && <small>Even share across {marker.crops.length} commodities</small>}
                  </div>}
                </div>
              ))}
            </div>
            {marker.crops.length === 0 && <p className="profile-empty">No commodities have been recorded.</p>}

            {!isFpo && (
              <div className="capacity-summary-card">
                <div className="capacity-summary-row"><span>Commodity demand coverage</span><strong>{apuRequirementKg == null ? "Unavailable" : apuProcurementKg == null ? "Procurement quantity unavailable" : `${Math.round(Math.min(100, apuProcurementKg / Math.max(apuRequirementKg, 1) * 100))}% procured`}</strong></div>
                <div className="capacity-summary-row"><span>Unprocured requirement</span><strong>{apuRequirementKg == null || apuProcurementKg == null ? "Gap unavailable" : `${Math.max(0, apuRequirementKg - apuProcurementKg).toLocaleString("en-IN")} KG`}</strong></div>
                <p className="profile-quantity-note">This is the APU&rsquo;s procurement gap. FPO supply and route-specific gaps are shown in Partner Matches. Multi-commodity demand allocations are estimates.</p>
              </div>
            )}
          </div>}
          </div>
        )}

        {/* Tab 3: PARTNER MATCHES */}
        {tab === "Partner Matches" && (
          <div className="partner-matches-container">
            <div className="matches-toolbar">
              <div className="matches-info">
                <strong>{compatibleMatches.length} Compatible {isFpo ? "APU Buyers" : "FPO Suppliers"}</strong>
                <small>Choose a compatible organization to draw its shortest road route.</small>
              </div>
              <div className="matches-sort">
                <span>Sort:</span>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as "distance" | "name")}
                  className="matches-sort-select"
                >
                  <option value="distance">Nearest Distance</option>
                  <option value="name">Name (A–Z)</option>
                </select>
              </div>
            </div>

            <div className="route-match-filters" aria-label="Filter compatible organizations">
              <label>District<select value={matchDistrictFilter} onChange={(event) => setMatchDistrictFilter(event.target.value)}><option value="all">All districts</option>{Array.from(new Set(matches.map((match) => match.marker.district).filter(Boolean))).sort().map((district) => <option key={district} value={district}>{district}</option>)}</select></label>
              <label>Commodity<select value={matchCropFilter} onChange={(event) => setMatchCropFilter(event.target.value)}><option value="all">All commodities</option>{Array.from(new Set(matches.flatMap((match) => match.sharedCrops))).sort().map((crop) => <option key={crop} value={crop}>{commodityLabel(crop)}</option>)}</select></label>
              <label>Max distance (KM)<input type="number" min="0" value={matchMaxDistance} onChange={(event) => setMatchMaxDistance(Number(event.target.value) || 0)} /></label>
              <label>Min available supply (KG)<input type="number" min="0" value={matchMinSupply} onChange={(event) => setMatchMinSupply(Number(event.target.value) || 0)} /></label>
              <label>Min APU demand (KG)<input type="number" min="0" value={matchMinDemand} onChange={(event) => setMatchMinDemand(Number(event.target.value) || 0)} /></label>
            </div>

            <div className="matches-list">
              {matchesLoading && <p role="status" className="profile-empty">Finding compatible partners…</p>}
              {!matchesLoading && matchesError && <div className="profile-empty" role="alert"><p>Partner matches could not be loaded.</p><button type="button" className="profile-text-button" onClick={() => setMatchAttempt(value => value + 1)}>Try again</button></div>}
              {!matchesLoading && !matchesError && matches.length === 0 && <div className="profile-empty"><Icon name="users" size={24} /><strong>No partner matches yet</strong><p>No compatible {isFpo ? "APU buyers" : "FPO suppliers"} are available for this record.</p></div>}
              {!matchesLoading && !matchesError && matches.length > 0 && compatibleMatches.length === 0 && <div className="profile-empty"><strong>No organizations match these filters</strong><p>Adjust the district, crop, distance, or quantity thresholds.</p></div>}
              {sortedMatches.map((m) => {
                const isSelectedPartner = currentPartnerId === m.marker.id
                return (
                  <div
                    key={m.marker.id}
                    className={`match-card ${isSelectedPartner ? "match-card--active" : ""}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`Show shortest route to ${m.marker.name}`}
                    aria-pressed={isSelectedPartner}
                    onClick={() => onSelectPartner?.(m.marker)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault()
                        onSelectPartner?.(m.marker)
                      }
                    }}
                  >
                    <div className="match-card__head">
                      <div className="match-card__identity">
                        <strong>{m.marker.name}</strong>
                        <p>
                          <Icon name="location" size={12} />
                          {formatOrganizationLocation(m.marker)}
                        </p>
                      </div>
                    </div>

                    <div className="match-card__crops">
                      <span className="crop-label">Shared Crops:</span>
                      {m.sharedCrops.length > 0 ? (
                        m.sharedCrops.map((c) => (
                          <span key={c} className="shared-crop-pill">
                            <CropIcon crop={c} size={13} />
                            {commodityLabel(c)}
                          </span>
                        ))
                      ) : (
                        <span className="no-crop-pill">Complementary potential</span>
                      )}
                    </div>

                    <div className="match-card__capacity-compare">
                      <div>
                        <small>Distance</small><strong>{formatKm(m.distanceKm)}</strong>
                      </div>
                      <div className="match-balance-block">
                        <small>Supply and demand by commodity</small>
                        {m.commodityBalances?.length ? <div className="match-balance-grid">{m.commodityBalances.map((balance) => <article key={balance.commodity}>
                          <b>{commodityLabel(balance.commodity)}</b>
                          <span>FPO supply<strong>{balance.supplyKg == null ? "Missing" : `${balance.supplyKg.toLocaleString("en-IN")} KG`}</strong>{balance.supplyStatus === "estimated" && <em>Estimated</em>}</span>
                          <span>APU demand<strong>{balance.demandKg == null ? "Missing" : `${balance.demandKg.toLocaleString("en-IN")} KG`}</strong>{balance.demandStatus === "estimated" && <em>Estimated</em>}</span>
                          <span className={`match-balance-gap ${balance.gapKg == null ? "is-missing" : balance.gapKg > 0 ? "is-short" : "is-covered"}`}>Gap<strong>{balance.gapKg == null ? "Unavailable" : `${Math.abs(balance.gapKg).toLocaleString("en-IN")} KG ${balance.gapKg > 0 ? "shortage" : balance.gapKg < 0 ? "surplus" : "balanced"}`}</strong></span>
                        </article>)}</div> : <strong>Quantity details unavailable</strong>}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {tab === "Location & Infrastructure" && (
          <section className="drawer-detail-section">
            <div className="drawer-detail-section__heading"><span className="drawer-detail-section__icon"><Icon name="map" size={17} /></span><div><h3>Location & infrastructure</h3><p>Registered location and facility details from the organization record.</p></div></div>
            <DetailFields rows={locationDetails} />
          </section>
        )}

        {tab === "Contacts" && (
          <div className="contact-tab-content">
            <div className="drawer-detail-section__heading"><span className="drawer-detail-section__icon"><Icon name="phone" size={17} /></span><div><h3>Organization contacts</h3><p>Contact details saved in the organization record.</p></div></div>
            <div className="contact-details-card">
              <div className="contact-row">
                <div className="contact-icon">
                  <Icon name="users" size={16} />
                </div>
                <div>
                  <small>{contactPerson ? "Organization contact" : "Contact person"}</small>
                  <strong>{contactPerson || "N/A"}</strong>
                </div>
              </div>

              <div className="contact-row">
                <div className="contact-icon">
                  <Icon name="phone" size={16} />
                </div>
                <div>
                  <small>Registered phone</small>
                  <strong>{phones.length ? phones.map(phone => <a key={phone} href={`tel:${phone}`}>{phone}</a>) : "Not provided"}</strong>
                </div>
              </div>
              <div className="contact-row"><div className="contact-icon"><Icon name="building" size={16} /></div><div><small>Email address</small><strong>{validEmail ? <a href={`mailto:${contactEmail}`}>{contactEmail}</a> : detailText(contactEmail)}</strong></div></div>
            </div>

            {contactPhone && <div className="contact-action-bar">
              <a
                href={`tel:${contactPhone.replace(/[^0-9+]/g, "")}`}
                className="call-btn"
              >
                <Icon name="phone" size={15} /> Call Representative
              </a>
            </div>}
          </div>
        )}
        {tab === "Financial Information" && (
          <section className="drawer-detail-section">
            <div className="drawer-detail-section__heading"><span className="drawer-detail-section__icon"><Icon name="ruler" size={17} /></span><div><h3>Financial information</h3><p>Financial figures reported in the organization record.</p></div></div>
            <DetailFields rows={financialDetails} financial />
          </section>
        )}
      </div>
      </div>
    </aside>
  )
}
