// ── Record Details Modal Component ──────────────────────────────────
// Full modal viewer for FPO and APU records with formatted fields organized
// into official sections matching the 38-column specification.

import type { FPORecord, APURecord } from "../adminTypes"
import CropIcon from "../../components/common/CropIcon"

interface RecordDetailsModalProps {
  isOpen: boolean
  onClose: () => void
  onEdit: () => void
  record: FPORecord | APURecord | null
  type: "fpo" | "apu"
}

export default function RecordDetailsModal({
  isOpen,
  onClose,
  onEdit,
  record,
  type,
}: RecordDetailsModalProps) {
  if (!isOpen || !record) return null

  const isFpo = type === "fpo"
  const fpo = isFpo ? (record as FPORecord) : null
  const apu = !isFpo ? (record as APURecord) : null

  const womenRatio =
    fpo && fpo.members && fpo.womenMembers !== undefined && fpo.members > 0
      ? ((fpo.womenMembers / fpo.members) * 100).toFixed(1)
      : null

  return (
    <div className="admin-modal-overlay">
      <div className="admin-modal admin-modal--details">
        {/* Header */}
        <div className="admin-modal-head">
          <div className="admin-modal-head-title">
            <span className={`admin-badge admin-badge--${type}`}>
              {isFpo ? "🌾 FPO Record" : "🏭 APU Record"}
            </span>
            <h3>{isFpo ? fpo?.fpoName : apu?.apuName}</h3>
          </div>
          <button type="button" className="admin-modal-close" onClick={onClose} title="Close">
            ✕
          </button>
        </div>

        <div className="admin-modal-details-grid">
          {/* Status banner with Official vs Sample identification */}
          <div className="admin-details-status-row">
            <div className="admin-status-pill-group">
              {isFpo && (
                <span
                  className={`status-badge ${
                    fpo?.isSample
                      ? "status-badge--sample"
                      : "status-badge--official"
                  }`}
                  style={{
                    backgroundColor: fpo?.isSample ? "#fef3c7" : "#dcfce7",
                    color: fpo?.isSample ? "#92400e" : "#166534",
                    border: `1px solid ${fpo?.isSample ? "#fcd34d" : "#86efac"}`,
                    fontWeight: 600,
                  }}
                >
                  {fpo?.isSample ? "🧪 Sample / Demo Record" : "🏛️ Official Verified Record"}
                </span>
              )}
              <span className={`status-badge ${record.verified ? "status-badge--verified" : "status-badge--pending"}`}>
                {record.verified ? "✓ Verified Record" : "⏳ Pending Verification"}
              </span>
              {record.lifecycle && (
                <span className="status-badge status-badge--lifecycle">
                  {record.lifecycle}
                </span>
              )}
              {isFpo && fpo?.hasProcessingFacility && (
                <span
                  className="status-badge"
                  style={{
                    backgroundColor: fpo.hasProcessingFacility === "Yes" || fpo.hasProcessingFacility === true ? "#e0f2fe" : "#f1f5f9",
                    color: fpo.hasProcessingFacility === "Yes" || fpo.hasProcessingFacility === true ? "#0369a1" : "#475569",
                  }}
                >
                  🏭 Processing: {fpo.hasProcessingFacility === "Yes" || fpo.hasProcessingFacility === true ? "Available" : "No"}
                </span>
              )}
              {isFpo && fpo?.willingForContractFarming && (
                <span
                  className="status-badge"
                  style={{
                    backgroundColor: fpo.willingForContractFarming === "Yes" || fpo.willingForContractFarming === true ? "#f3e8ff" : "#f1f5f9",
                    color: fpo.willingForContractFarming === "Yes" || fpo.willingForContractFarming === true ? "#7e22ce" : "#475569",
                  }}
                >
                  🤝 Pilot Farming: {fpo.willingForContractFarming === "Yes" || fpo.willingForContractFarming === true ? "Willing" : "No"}
                </span>
              )}
            </div>
            <div className="admin-details-meta">
              <small>ID: {record.id}</small>
            </div>
          </div>

          {/* Section A: Basic Information */}
          <div className="admin-details-card">
            <h4>📋 Section A: Basic Information</h4>
            <div className="admin-details-list">
              <div>
                <small>District (ज़िला):</small>
                <strong>{record.district}</strong>
              </div>
              <div>
                <small>Block (विकासखंड):</small>
                <strong>{isFpo ? fpo?.block || "—" : "—"}</strong>
              </div>
              <div>
                <small>Village (ग्राम):</small>
                <span>{isFpo ? fpo?.village || "—" : "—"}</span>
              </div>
              <div>
                <small>Legal Form (विधिक स्वरूप):</small>
                <strong>{isFpo ? fpo?.legalForm || "Farmer Producer Company" : apu?.industryType}</strong>
              </div>
              <div>
                <small>Reg. No. / CIN (पंजीयन):</small>
                <code>{isFpo ? fpo?.registrationNumber || fpo?.cin || "—" : apu?.cin || "—"}</code>
              </div>
              <div>
                <small>Registration Date (पंजीयन दिनांक):</small>
                <span>{isFpo ? fpo?.registrationDate || fpo?.dateOfIncorporation || "—" : apu?.dateOfIncorporation || "—"}</span>
              </div>
              <div className="admin-details-full">
                <small>Full Address with PIN Code (स्थायी पता):</small>
                <span>{isFpo ? fpo?.fpoAddress : apu?.address || "N/A"}</span>
              </div>
            </div>
          </div>

          {/* Section B: Agency and Institutional Details */}
          <div className="admin-details-card">
            <h4>🏢 Section B: Agency & Institutional Details</h4>
            <div className="admin-details-list">
              <div>
                <small>Promoting Agency (प्रवर्तक एजेंसी):</small>
                <strong>{isFpo ? fpo?.promotingAgency || "NABARD" : "—"}</strong>
              </div>
              {isFpo && fpo?.otherPromotingAgency && (
                <div>
                  <small>Other Promoting Agency:</small>
                  <span>{fpo.otherPromotingAgency}</span>
                </div>
              )}
              <div>
                <small>Name of Fund (निधि/फंड का नाम):</small>
                <span>{isFpo ? fpo?.fundName || fpo?.programmeName || "CSS 10,000 FPOs" : "—"}</span>
              </div>
              <div>
                <small>Resource Institution (संसाधन संस्थान):</small>
                <strong>{isFpo ? fpo?.resourceInstitution || "CG Agriculture Dept" : "—"}</strong>
              </div>
              <div>
                <small>CBBO / POPI Name (का नाम):</small>
                <span>{isFpo ? fpo?.cbboName || "—" : "—"}</span>
              </div>
              <div>
                <small>CBBO / POPI Contact:</small>
                <code>{isFpo ? fpo?.cbboContact || "—" : "—"}</code>
              </div>
            </div>
          </div>

          {/* Section C: Contact Information */}
          <div className="admin-details-card">
            <h4>📞 Section C: Key Contacts</h4>
            <div className="admin-details-list">
              <div>
                <small>CEO / Officer Name:</small>
                <strong>{isFpo ? fpo?.ceoName || fpo?.officer || "—" : apu?.ceoName || apu?.officer || "—"}</strong>
              </div>
              <div>
                <small>CEO Contact No.:</small>
                <code>{isFpo ? fpo?.ceoContact || fpo?.phone || fpo?.contactDetails || "—" : apu?.ceoPhone || apu?.phone || "—"}</code>
              </div>
              <div>
                <small>Email ID (ई-मेल आईडी):</small>
                {isFpo && fpo?.emailId ? (
                  <a href={`mailto:${fpo.emailId}`} style={{ color: "var(--primary)" }}>
                    {fpo.emailId}
                  </a>
                ) : (
                  <span>—</span>
                )}
              </div>
              <div>
                <small>Alternative Contact No.:</small>
                <code>{isFpo ? fpo?.alternativeContact || "—" : "—"}</code>
              </div>
            </div>
          </div>

          {/* Section D: Membership */}
          {isFpo && (
            <div className="admin-details-card">
              <h4>👥 Section D: Membership</h4>
              <div className="admin-details-list">
                <div>
                  <small>Total Members (कुल सदस्य):</small>
                  <strong style={{ fontSize: 16 }}>{fpo?.members?.toLocaleString() || "—"}</strong>
                </div>
                <div>
                  <small>Women Members (महिला सदस्य):</small>
                  <strong style={{ color: "#d97706", fontSize: 16 }}>{fpo?.womenMembers?.toLocaleString() || "—"}</strong>
                </div>
                {womenRatio && (
                  <div className="admin-details-full">
                    <small>Women Participation Ratio:</small>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>
                      <div
                        style={{
                          flex: 1,
                          height: 8,
                          background: "#e2e8f0",
                          borderRadius: 4,
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: `${Math.min(100, parseFloat(womenRatio))}%`,
                            height: "100%",
                            background: "#d97706",
                          }}
                        />
                      </div>
                      <span style={{ fontWeight: 600, fontSize: 12 }}>{womenRatio}%</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Section E: Crops & Products */}
          <div className="admin-details-card admin-details-card--full">
            <h4>🌾 Section E: Crops & Commercial Products</h4>
            <div className="admin-details-list" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
              <div>
                <small>Crop Name (फसल का नाम):</small>
                <strong>{isFpo ? fpo?.cropName || fpo?.majorCrops?.join("; ") || "—" : apu?.majorCrops?.join("; ")}</strong>
              </div>
              <div>
                <small>Available Qty for Sale:</small>
                <strong style={{ color: "var(--primary)" }}>{isFpo ? fpo?.availableQuantityForSale || "—" : "—"}</strong>
              </div>
              <div>
                <small>Brand Name (ब्रांड का नाम):</small>
                <strong>{isFpo ? fpo?.brandName || "—" : "—"}</strong>
              </div>
              <div>
                <small>Working Product Name:</small>
                <span>{isFpo ? fpo?.workingProductName || "—" : "—"}</span>
              </div>
              <div>
                <small>Total Produce Quantity:</small>
                <span>{isFpo ? fpo?.produceQuantity || "—" : "—"}</span>
              </div>
              <div>
                <small>Licenses (लाइसेंस विवरण):</small>
                <span>{isFpo ? fpo?.licenses || "—" : "—"}</span>
              </div>
            </div>

            {/* Tags preview */}
            <div className="admin-details-tags" style={{ marginTop: 12 }}>
              {record.majorCrops && record.majorCrops.length > 0 ? (
                record.majorCrops.map((c, i) => (
                  <span key={i} className="admin-detail-tag">
                    <CropIcon crop={c} size={13} />
                    {c}
                  </span>
                ))
              ) : null}
            </div>
          </div>

          {/* Section F: Location & GPS */}
          <div className="admin-details-card">
            <h4>📍 Section F: GPS Location</h4>
            <div className="admin-details-list">
              <div>
                <small>Latitude (अक्षांश):</small>
                <code>{record.latitude ? `${record.latitude.toFixed(5)}°N` : "Missing"}</code>
              </div>
              <div>
                <small>Longitude (देशांतर):</small>
                <code>{record.longitude ? `${record.longitude.toFixed(5)}°E` : "Missing"}</code>
              </div>
              <div>
                <small>PIN Code:</small>
                <span>{record.pincode || "—"}</span>
              </div>
              <div>
                <small>GPS Status:</small>
                <span
                  style={{
                    color: record.latitude && record.longitude ? "#16a34a" : "#dc2626",
                    fontWeight: 600,
                  }}
                >
                  {record.latitude && record.longitude ? "✓ Plottable Coordinates" : "⚠️ Needs GPS Coordinates"}
                </span>
              </div>
            </div>
          </div>

          {/* Section G: Facilities & Business Opportunities */}
          <div className="admin-details-card">
            <h4>🏭 Section G: Facilities & Business Opportunities</h4>
            <div className="admin-details-list">
              <div>
                <small>Processing Facility (प्रसंस्करण सुविधा):</small>
                <strong>{isFpo ? (fpo?.hasProcessingFacility === "Yes" || fpo?.hasProcessingFacility === true ? "Yes" : "No") : "Yes"}</strong>
              </div>
              <div>
                <small>Willing for Pilot / Contract Farming:</small>
                <strong>{isFpo ? (fpo?.willingForContractFarming === "Yes" || fpo?.willingForContractFarming === true ? "Yes" : "No") : "—"}</strong>
              </div>
              <div className="admin-details-full">
                <small>Main Markets (प्रमुख बाज़ार):</small>
                <span>{isFpo ? fpo?.mainMarkets || "District Krishi Mandi, e-NAM" : "—"}</span>
              </div>
            </div>
          </div>

          {/* Section H: Financial Performance */}
          {isFpo && (
            <div className="admin-details-card admin-details-card--full">
              <h4>💰 Section H: Financial Performance</h4>
              <div className="admin-details-kpis">
                <div>
                  <small>Annual Turnover FY1 (₹)</small>
                  <strong>{fpo?.turnoverFY1 || "—"}</strong>
                </div>
                <div>
                  <small>Annual Turnover FY2 (₹)</small>
                  <strong>{fpo?.turnoverFY2 || "—"}</strong>
                </div>
                <div>
                  <small>Annual Turnover FY3 (₹)</small>
                  <strong style={{ color: "var(--primary)" }}>{fpo?.turnoverFY3 || fpo?.turnover || "—"}</strong>
                </div>
                <div>
                  <small>Net Profit/Loss FY3 (₹)</small>
                  <strong style={{ color: "#16a34a" }}>{fpo?.netProfitLossFY3 || "—"}</strong>
                </div>
                <div>
                  <small>Growth FY2–FY3 (%)</small>
                  <strong style={{ color: "#2563eb" }}>{fpo?.turnoverGrowthPercent || "—"}</strong>
                </div>
              </div>
            </div>
          )}

          {/* Section I: Additional Information */}
          <div className="admin-details-card admin-details-card--full">
            <h4>📝 Section I: Additional Remarks & Audit Metadata</h4>
            <div className="admin-details-list">
              <div className="admin-details-full">
                <small>Remarks (टिप्पणी):</small>
                <p style={{ marginTop: 4, color: "var(--foreground)", fontSize: 13, lineHeight: 1.5 }}>
                  {isFpo ? fpo?.remarks || "No additional remarks." : "Agro processing facility."}
                </p>
              </div>
              <div>
                <small>Created By:</small>
                <span>{record.createdBy || "system"}</span>
              </div>
              <div>
                <small>Last Updated:</small>
                <span>{new Date(record.updatedAt).toLocaleString()}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Modal Actions */}
        <div className="admin-modal-actions">
          <button type="button" className="admin-btn admin-btn--ghost" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="admin-btn admin-btn--primary"
            onClick={() => {
              onClose()
              onEdit()
            }}
          >
            ✏️ Edit Record
          </button>
        </div>
      </div>
    </div>
  )
}
