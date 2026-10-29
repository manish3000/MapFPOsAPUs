import { useState, useMemo } from "react"
import Icon from "../common/Icon"
import Tag from "../common/Tag"
import type { MarkerItem } from "../../types"
import { findMatches } from "../../utils/matching"
import { formatKm, haversineKm } from "../../utils/distance"
import OfficialRegistryDetails from "./OfficialRegistryDetails"
import CropIcon from "../common/CropIcon"

interface ProfileDrawerProps {
  marker: MarkerItem
  allMarkers: MarkerItem[]
  onClose: () => void
  onSelectPartner?: (partner: MarkerItem) => void
  currentPartnerId?: number | null
  activeDistrict?: string | null
  onBackToDistrict?: () => void
}

const tabs = ["Overview", "MCA & Registry", "Products & Capacity", "Partner Matches", "Contact & Logistics"]

function scoreColor(score: number) {
  if (score >= 85) return "#16a34a"
  if (score >= 70) return "#1b6b3a"
  if (score >= 55) return "#d97706"
  return "#b91c1c"
}

// Semicircle gauge using SVG arc
function HealthGauge({ score }: { score: number }) {
  const r = 42
  const cx = 47
  const cy = 51
  const totalArc = Math.PI * r
  const fill = (score / 100) * totalArc
  return (
    <div className="health-gauge">
      <svg viewBox="0 0 94 56" style={{ overflow: "visible" }}>
        <path
          className="health-gauge__track"
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
        />
        <path
          className="health-gauge__value"
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          stroke={scoreColor(score)}
          strokeDasharray={`${fill} ${totalArc}`}
        />
      </svg>
      <div className="health-gauge__num">
        <strong style={{ color: scoreColor(score) }}>{score}</strong>
        <small>/ 100</small>
      </div>
    </div>
  )
}

export default function ProfileDrawer({
  marker,
  allMarkers,
  onClose,
  onSelectPartner,
  currentPartnerId,
  activeDistrict,
  onBackToDistrict,
}: ProfileDrawerProps) {
  const [tab, setTab] = useState("Overview")
  const [copied, setCopied] = useState(false)
  const [sortBy, setSortBy] = useState<"score" | "distance">("score")

  const matches = useMemo(() => {
    return findMatches(marker, allMarkers, sortBy)
  }, [marker, allMarkers, sortBy])

  const handleShare = () => {
    navigator.clipboard?.writeText(
      `${marker.name} (${marker.type.toUpperCase()}) - ${marker.district}, ${marker.state}. Crops: ${marker.crops.join(", ")}`
    )
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const isFpo = marker.type === "fpo"

  return (
    <aside className="profile-drawer">
      <div className="sheet-grabber" />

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
        <div className={`profile-symbol profile-symbol--${marker.type}`}>
          <Icon name={isFpo ? "leaf" : "factory"} size={18} />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            className="icon-btn"
            onClick={handleShare}
            title={copied ? "Copied!" : "Share profile"}
          >
            <Icon name={copied ? "check" : "share"} size={16} />
          </button>
          <button className="icon-btn" onClick={onClose} title="Close drawer">
            <Icon name="x" size={17} />
          </button>
        </div>
      </div>

      <div className="profile-title">
        <div className="badge-row">
          <Tag tone={isFpo ? "green" : "orange"}>
            {marker.type.toUpperCase()}
          </Tag>
          {marker.verified && (
            <Tag tone="green">
              <Icon name="check" size={11} /> Govt. Verified
            </Tag>
          )}
          <Tag tone="neutral">{marker.lifecycle}</Tag>
          {marker.border && <Tag tone="blue">Border District</Tag>}
        </div>
        <h2>{marker.name}</h2>
        <p>
          <Icon name="location" size={13} />
          {marker.district}, {marker.state} {marker.pincode ? `· PIN: ${marker.pincode}` : ""}
          <span style={{ color: "#cbd5e1" }}>·</span>
          <span>Lat: {marker.y.toFixed(2)}°, Lng: {marker.x.toFixed(2)}°</span>
        </p>
        {(marker.fpoAddress || marker.address) && (
          <p style={{ fontSize: "11.5px", color: "#475569", marginTop: "4px", lineHeight: 1.35 }}>
            📍 {marker.fpoAddress || marker.address}
          </p>
        )}
      </div>

      {/* Quick Action Bar */}
      <div className="profile-actions">
        <button
          className="paction-btn paction-btn--primary"
          onClick={() => setTab("Partner Matches")}
        >
          <Icon name="spark" size={14} />
          Find {isFpo ? "APU Buyers" : "FPO Suppliers"} ({matches.length})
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

      {/* Tabs */}
      <div className="drawer-tabs">
        {tabs.map((t) => (
          <button
            key={t}
            type="button"
            className={tab === t ? "active" : ""}
            onClick={() => setTab(t)}
          >
            {t}
            {t === "Partner Matches" && (
              <span className="tab-badge">{matches.length}</span>
            )}
          </button>
        ))}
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

            {/* Health card */}
            <div className="health-card">
              <div className="card-head">
                <div className="card-head-title">
                  <span>Organizational Health Score</span>
                  <small>Calculated from audit, compliance & logistics records</small>
                </div>
                <Tag tone={marker.score >= 80 ? "green" : marker.score >= 65 ? "neutral" : "orange"}>
                  {marker.score >= 80 ? "Strong" : marker.score >= 65 ? "Good" : "Needs Support"}
                </Tag>
              </div>
              <div className="health-content">
                <HealthGauge score={marker.score} />
                <div className="score-list">
                  {[
                    { label: "Statutory Compliance", val: Math.min(100, marker.score + 6) },
                    { label: "Financial Solvency", val: Math.max(45, marker.score - 4) },
                    { label: "Operations & Logistics", val: marker.score },
                  ].map(({ label, val }) => (
                    <div key={label} className="score-row">
                      <span>{label}</span>
                      <div className="score-row-right">
                        <div className="score-bar">
                          <div
                            className="score-bar-fill"
                            style={{ width: `${val}%`, background: scoreColor(val) }}
                          />
                        </div>
                        <strong style={{ color: scoreColor(val) }}>{val}</strong>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Key facts */}
            <div className="facts-card">
              <div className="card-head">
                <div className="card-head-title">
                  <span>Operational Statistics</span>
                  <small>FY 2024–25</small>
                </div>
              </div>
              <div className="facts-grid">
                <div className="fact-cell">
                  <small>{isFpo ? "Member Farmers" : "Associated Staff"}</small>
                  <strong>{marker.members ? marker.members.toLocaleString() : "—"}</strong>
                  <span>{isFpo ? "+8% growth YoY" : "Permanent units"}</span>
                </div>
                <div className="fact-cell">
                  <small>Annual Turnover</small>
                  <strong>{marker.turnover ?? "—"}</strong>
                  <span>Audited financial</span>
                </div>
                <div className="fact-cell">
                  <small>{isFpo ? "Annual Yield" : "Processing Capacity"}</small>
                  <strong>
                    {isFpo ? `${marker.production} MT` : `${marker.capacity} MT/yr`}
                  </strong>
                  <span>{marker.availability}</span>
                </div>
                <div className="fact-cell">
                  <small>Service Radius</small>
                  <strong>80–120 km</strong>
                  <span>Road connected</span>
                </div>
              </div>
            </div>

            {/* Official MCA & Agricultural Registry Details (All available fields displayed) */}
            <OfficialRegistryDetails marker={marker} />

            {/* Quick Match Highlight */}
            {matches.length > 0 && (
              <div className="quick-match-promo">
                <div className="quick-match-promo__head">
                  <Icon name="link" size={14} />
                  <strong>Top Recommended Partner</strong>
                  <span className="match-tag">{matches[0].score}% Match</span>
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
                <span>{isFpo ? "Commodity Production Breakdown" : "Intake & Processing Demand"}</span>
                <small style={{ display: "block", marginTop: 2, color: "#64748b", fontSize: 10 }}>
                  Status: <strong>{marker.availability}</strong> · Seasonal cycles active
                </small>
              </div>
            </div>

            <div className="crop-capsules-grid">
              {marker.crops.map((crop) => {
                const approxQty = isFpo
                  ? Math.round(((marker.production ?? 500) / marker.crops.length) * 1.1)
                  : Math.round(((marker.capacity ?? 800) / marker.crops.length) * 1.2)
                return (
                  <div key={crop} className="crop-card">
                    <div className="crop-card__header">
                      <div className="crop-card__icon">
                        <CropIcon crop={crop} size={17} />
                      </div>
                      <div className="crop-card__title">
                        <strong>{crop}</strong>
                        <small>{isFpo ? "Harvested / Supplied" : "Raw Commodity Demanded"}</small>
                      </div>
                    </div>
                    <div className="crop-card__metrics">
                      <div>
                        <span>{isFpo ? "Available Volume" : "Capacity"}</span>
                        <strong>{approxQty} MT</strong>
                      </div>
                      <div>
                        <span>Quality Grade</span>
                        <strong style={{ color: "#16a34a" }}>Grade A</strong>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="capacity-summary-card">
              <div className="capacity-summary-row">
                <span>Total {isFpo ? "Production Volume" : "Processing Capacity"}</span>
                <strong>{isFpo ? `${marker.production ?? 500} MT` : `${marker.capacity ?? 800} MT`}</strong>
              </div>
              <div className="capacity-summary-row">
                <span>Supply Window</span>
                <strong>October – March (Kharif/Rabi)</strong>
              </div>
              <div className="capacity-summary-row">
                <span>Packaging / Storage</span>
                <strong>50kg HDPE Bags / Cold Stored</strong>
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: PARTNER MATCHES */}
        {tab === "Partner Matches" && (
          <div className="partner-matches-container">
            <div className="matches-toolbar">
              <div className="matches-info">
                <strong>{matches.length} Compatible {isFpo ? "APU Buyers" : "FPO Suppliers"}</strong>
                <small>Ranked by crop alignment, distance & capacity</small>
              </div>
              <div className="matches-sort">
                <span>Sort:</span>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as "score" | "distance")}
                  className="matches-sort-select"
                >
                  <option value="score">Highest Match</option>
                  <option value="distance">Nearest Distance</option>
                </select>
              </div>
            </div>

            <div className="matches-list">
              {matches.map((m) => {
                const isSelectedPartner = currentPartnerId === m.marker.id
                return (
                  <div
                    key={m.marker.id}
                    className={`match-card ${isSelectedPartner ? "match-card--active" : ""}`}
                  >
                    <div className="match-card__head">
                      <div className="match-card__score-badge" style={{ background: scoreColor(m.score) }}>
                        <span>{m.score}%</span>
                        <small>MATCH</small>
                      </div>
                      <div className="match-card__identity">
                        <strong>{m.marker.name}</strong>
                        <p>
                          <Icon name="location" size={12} />
                          {m.marker.district}, {m.marker.state}
                          <span className="dot-sep">·</span>
                          <span className="dist-text">
                            <Icon name="ruler" size={11} /> {formatKm(m.distanceKm)}
                          </span>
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
                          {isFpo
                            ? `${m.marker.capacity ?? 0} MT/yr`
                            : `${m.marker.production ?? 0} MT`}
                        </strong>
                      </div>
                      <div>
                        <small>Est. Transit Time</small>
                        <strong>~{Math.max(1, Math.round(m.distanceKm / 40))} hrs</strong>
                      </div>
                    </div>

                    <div className="match-card__actions">
                      <button
                        className={`route-action-btn ${isSelectedPartner ? "route-action-btn--active" : ""}`}
                        onClick={() => onSelectPartner?.(m.marker)}
                      >
                        <Icon name="route" size={14} />
                        {isSelectedPartner ? "Route Displayed on Map" : "Calculate & Map Route"}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Tab 4: CONTACT & LOGISTICS */}
        {tab === "Contact & Logistics" && (
          <div className="contact-tab-content">
            <div className="contact-details-card">
              <div className="contact-row">
                <div className="contact-icon">
                  <Icon name="users" size={16} />
                </div>
                <div>
                  <small>Designated Nodal Officer</small>
                  <strong>{marker.officer ?? "District Agriculture Officer"}</strong>
                  <span>Contact authorized for commercial procurement</span>
                </div>
              </div>

              <div className="contact-row">
                <div className="contact-icon">
                  <Icon name="phone" size={16} />
                </div>
                <div>
                  <small>Official Phone Helpline</small>
                  <strong>{marker.phone ?? "+91-771-4029100"}</strong>
                  <span>Mon – Sat, 9:30 AM to 6:00 PM</span>
                </div>
              </div>

              <div className="contact-row">
                <div className="contact-icon">
                  <Icon name="building" size={16} />
                </div>
                <div>
                  <small>Registered Office / Yard</small>
                  <strong>{marker.fpoAddress || marker.address || marker.registeredAddress || `Block Development Complex, ${marker.district}`}</strong>
                  <span>{marker.pincode ? `Pincode: ${marker.pincode}, ${marker.state}` : `${marker.district}, ${marker.state}`}</span>
                </div>
              </div>
            </div>

            <div className="logistics-card">
              <div className="card-head-title">
                <span>Logistics & Connectivity</span>
                <small>Infrastructure access ratings</small>
              </div>
              <div className="logistics-pills">
                <span className="logistics-pill">🛣️ NH / State Highway Connected (Within 6 km)</span>
                <span className="logistics-pill">🚛 16-wheel Truck Weighbridge Accessible</span>
                <span className="logistics-pill">🌾 Nearest e-NAM Mandi: 14 km</span>
                <span className="logistics-pill">❄️ Associated Cold Storage: 22 km</span>
              </div>
            </div>

            <div className="contact-action-bar">
              <a
                href={`tel:${marker.phone?.replace(/[^0-9+]/g, "") || "+917714029100"}`}
                className="call-btn"
              >
                <Icon name="phone" size={15} /> Call Representative
              </a>
            </div>
          </div>
        )}
      </div>
    </aside>
  )
}
