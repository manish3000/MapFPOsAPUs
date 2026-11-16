import { formatWeight } from "../../utils/weight"
import { useState, useMemo, useEffect, type ReactNode } from "react"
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

interface ProfileDrawerProps {
  marker: MarkerItem
  allMarkers: MarkerItem[]
  onClose: () => void
  onSelectPartner?: (partner: MarkerItem) => void
  currentPartnerId?: number | null
  activeDistrict?: string | null
  onBackToDistrict?: () => void
  routeSummary?: ReactNode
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

export default function ProfileDrawer({
  marker,
  allMarkers,
  onClose,
  onSelectPartner,
  currentPartnerId,
  activeDistrict,
  onBackToDistrict,
  routeSummary,
}: ProfileDrawerProps) {
  const [tab, setTab] = useState("Overview")
  const [sectionMenuOpen, setSectionMenuOpen] = useState(false)
  const [sortBy, setSortBy] = useState<"distance" | "name">("distance")
  const [matches, setMatches] = useState<MatchResult[]>([])

  useEffect(() => {
    if (!marker.apiId) { setMatches([]); return }
    let active = true
    analyticsApi.matching({ [marker.type === "fpo" ? "fpo_id" : "apu_id"]: marker.apiId, max_distance_km: 20000, limit: 100 })
      .then(({ matches: records }) => {
        if (!active) return
        const results = records.flatMap((record) => {
          const candidate = allMarkers.find((item) => item.apiId === record.id)
          return candidate ? [{ marker: candidate, score: record.score, distanceKm: record.distance_km, sharedCrops: record.shared_crops }] : []
        })
        setMatches(results.sort((a, b) => sortBy === "name" ? a.marker.name.localeCompare(b.marker.name) : a.distanceKm - b.distanceKm))
      }).catch((error) => { if (active) { setMatches([]); console.error("Server partner lookup failed", error) } })
    return () => { active = false }
  }, [marker, allMarkers, sortBy])

  const isFpo = marker.type === "fpo"
  const sourceStatus = marker.recordSource === "official" ? "Official Record"
    : marker.recordSource === "imported" ? "Imported Record"
      : marker.recordSource === "sample" || marker.isSample ? "Sample Data"
        : marker.recordSource === "manual" ? "Manual Record" : "N/A"
  const verificationStatus = marker.verified === undefined ? "N/A" : marker.verified ? "Verified" : "Unverified"
  const operationalStatus = marker.lifecycle?.trim() || "N/A"
  const hasOfficialData = marker.isSample !== true &&
    (marker.recordSource === "official" || marker.recordSource === "imported" || marker.recordSource === "manual")
  const contactPhone = hasOfficialData ? marker.contactNumber || marker.phone : undefined
  const contactPerson = hasOfficialData ? marker.officer || marker.ceoName : undefined
  const registeredOffice = hasOfficialData ? marker.officeAddress || marker.registeredAddress || marker.fpoOfficeAddress || marker.fpoRegisteredAddress || marker.fpoAddress || marker.address : undefined
  const registeredLocation = hasOfficialData ? formatOrganizationLocation(marker) : "Location not provided in database"
  const members = hasOfficialData ? marker.members : undefined
  const volume = hasOfficialData
    ? (isFpo ? marker.produceQuantity : marker.processingCapacity)
    : undefined
  const annualProductionForCrop = (crop: string) => {
    if (!hasOfficialData || !marker.produceQuantity) return undefined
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
    ["Last year turnover", marker.lastYearTurnoverLakhs],
    ["Turnover FY 1", marker.turnoverFY1],
    ["Turnover FY 2", marker.turnoverFY2],
    ["Turnover FY 3", marker.turnoverFY3],
    ["Net profit / loss", marker.netProfitLossFY3],
    ["Turnover growth", marker.turnoverGrowthPercent],
    ["Authorized capital", marker.authorizedCapital],
    ["Paid-up capital", marker.paidUpCapital],
  ]
  const locationDetails: [string, unknown][] = [
    ["Registered address", registeredOffice],
    ["Village / locality", marker.village || marker.locality],
    ["Block / tehsil", marker.block],
    ["District", marker.districtName || marker.district],
    ["State", marker.stateName || marker.state],
    ["PIN code", marker.pincode],
    ["Map location", registeredLocation],
    ["Land coverage", marker.totalLandCoverage],
    ["Processing facility", marker.hasProcessingFacility],
    ["Processing capacity", formatWeight(marker.processingCapacity)],
    ["Permanent units", marker.permanentUnits],
  ]
  const changeSection = (section: string) => { setTab(section); setSectionMenuOpen(false) }

  return (
    <aside className={`profile-drawer ${routeSummary ? "profile-drawer--route-only" : ""}`}>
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
        <button className="icon-btn" onClick={onClose} title="Close drawer">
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
          <Tag tone="neutral">Operational: {operationalStatus}</Tag>
          {marker.border && <Tag tone="blue">Border District</Tag>}
        </div>
        <h2>{marker.name}</h2>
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
          <span className="paction-btn__count">{matches.length}</span>
        </button>
        <button
          className="paction-btn paction-btn--secondary"
          onClick={() => {
            if (matches.length > 0 && onSelectPartner) {
              onSelectPartner(matches[0].marker)
            }
          }}
          title="Connect with closest matching partner"
        >
          <Icon name="route" size={14} />
          Nearest Route
        </button>
      </div>

      <section className="profile-commodities" aria-label="Organization commodities">
        <strong>{isFpo ? "Commodities produced" : "Commodities used"}</strong>
        <div className="profile-commodities__list">
          {originalCommodities.length > 0 ? originalCommodities.map((crop) => (
            <span className="profile-commodity-chip" key={crop}>
              <CropIcon crop={crop} size={14} />
              {crop}
            </span>
          )) : <span className="profile-commodities__empty">N/A</span>}
        </div>
      </section>

      <div className="drawer-content-layout">
        <nav className="drawer-section-nav" aria-label="Organization detail sections">
          {sections.map((section) => <button type="button" key={section.label} className={tab === section.label ? "active" : ""} aria-current={tab === section.label ? "page" : undefined} onClick={() => changeSection(section.label)}>
            <Icon name={section.icon} size={15} /><span>{section.label}</span>{section.label === "Partner Matches" && <span className="drawer-section-nav__count">{matches.length}</span>}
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
        <div className="drawer-body">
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
                  <small>{isFpo ? "Annual Yield" : "Processing Capacity"}</small>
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
            <OfficialRegistryDetails marker={marker} />

            {/* Quick Match Highlight */}
            {matches.length > 0 && (
              <div className="quick-match-promo">
                <div className="quick-match-promo__head">
                  <Icon name="link" size={14} />
                  <strong>Nearest Partner</strong>
                </div>
                <div className="quick-match-promo__body">
                  <div>
                    <p>{matches[0].marker.name}</p>
                    <small>📍 {matches[0].marker.district} ({formatKm(matches[0].distanceKm)} away)</small>
                  </div>
                  <button
                    className="view-route-btn"
                    onClick={() => onSelectPartner?.(matches[0].marker)}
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
          </div>
        )}

        {/* Tab: PRODUCTS & CAPACITY */}
        {tab === "Products & Capacity" && (
          <div className="supply-card">
            <div className="supply-head">
              <div>
                <span>{isFpo ? "Annual Crop Production" : "Intake & Processing Demand"}</span>
                <small style={{ display: "block", marginTop: 2, color: "#64748b", fontSize: 10 }}>
                  {isFpo
                    ? "Annual production is shown when the record identifies it by crop"
                    : hasOfficialData ? "Values shown from the organization registry" : "Official commodity figures unavailable"}
                </small>
              </div>
            </div>

            <div className="crop-capsules-grid">
              {marker.crops.map((crop) => (
                <div key={crop} className="crop-card">
                  <div className="crop-card__header">
                    <div className="crop-card__icon"><CropIcon crop={crop} size={17} /></div>
                    <div className="crop-card__title">
                      <strong>{crop}</strong>
                      <small>{isFpo ? "FPO crop" : "Raw Commodity Demanded"}</small>
                    </div>
                  </div>
                  <div className="crop-card__metrics">
                    {isFpo ? (
                      <div>
                        <span>Annual production</span>
                        <strong>{annualProductionForCrop(crop) || "N/A"}</strong>
                      </div>
                    ) : (
                      <>
                        <div>
                          <span>Procurement Quantity</span>
                          <strong>{hasOfficialData ? formatWeight(marker.procurementQuantity) : "N/A"}</strong>
                        </div>
                        <div>
                          <span>Raw material</span>
                          <strong>{hasOfficialData ? formatWeight(marker.rawMaterialRequirements) : "N/A"}</strong>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {!isFpo && (
              <div className="capacity-summary-card">
                <div className="capacity-summary-row">
                  <span>Processing Capacity</span>
                  <strong>{formatWeight(volume)}</strong>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab 3: PARTNER MATCHES */}
        {tab === "Partner Matches" && (
          <div className="partner-matches-container">
            <div className="matches-toolbar">
              <div className="matches-info">
                <strong>{matches.length} Compatible {isFpo ? "APU Buyers" : "FPO Suppliers"}</strong>
                <small>Sorted by nearest distance or partner name</small>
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

            <div className="matches-list">
              {matches.map((m) => {
                const isSelectedPartner = currentPartnerId === m.marker.id
                const partnerHasOfficialData = m.marker.isSample !== true &&
                  (m.marker.recordSource === "official" || m.marker.recordSource === "imported" || m.marker.recordSource === "manual")
                const partnerVolume = partnerHasOfficialData
                  ? (isFpo ? m.marker.processingCapacity : m.marker.produceQuantity)
                  : undefined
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
                            {c}
                          </span>
                        ))
                      ) : (
                        <span className="no-crop-pill">Complementary potential</span>
                      )}
                    </div>

                    <div className="match-card__capacity-compare">
                      <div>
                        <small>{isFpo ? "Their Processing Demand" : "Their Farm Supply"}</small>
                        <strong>
                          {partnerVolume || "—"}
                        </strong>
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
            <div className="drawer-info-grid">{locationDetails.map(([label, value]) => { const displayValue = value == null || String(value).trim() === "" ? "N/A" : String(value); return <article className="drawer-info-card" key={label}><small>{label}</small><strong className={displayValue === "N/A" ? "is-na" : ""}>{displayValue}</strong></article> })}</div>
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
                  <strong>{contactPhone || "N/A"}</strong>
                </div>
              </div>
              <div className="contact-row"><div className="contact-icon"><Icon name="building" size={16} /></div><div><small>Email address</small><strong>{marker.emailAddress || marker.emailId || "N/A"}</strong></div></div>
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
            <div className="drawer-info-grid drawer-info-grid--financial">{financialDetails.map(([label, value]) => { const displayValue = value == null || String(value).trim() === "" ? "N/A" : String(value); return <article className="drawer-info-card" key={label}><small>{label}</small><strong className={displayValue === "N/A" ? "is-na" : ""}>{displayValue}</strong></article> })}</div>
          </section>
        )}
      </div>
      </div>
    </aside>
  )
}
