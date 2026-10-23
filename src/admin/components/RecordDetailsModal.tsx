// ── Record Details Modal Component ──────────────────────────────────
// Full modal viewer for FPO and APU records with formatted fields.

import type { FPORecord, APURecord } from "../adminTypes"
import Icon from "../../components/common/Icon"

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

  return (
    <div className="admin-modal-overlay">
      <div className="admin-modal admin-modal--details">
        <div className="admin-modal-head">
          <div className="admin-modal-head-title">
            <span className={`admin-badge admin-badge--${type}`}>
              {isFpo ? "🌾 FPO Record" : "🏭 APU Record"}
            </span>
            <h3>{isFpo ? fpo?.fpoName : apu?.apuName}</h3>
          </div>
          <button type="button" className="admin-modal-close" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="admin-modal-details-grid">
          {/* Status banner */}
          <div className="admin-details-status-row">
            <div className="admin-status-pill-group">
              <span className={`status-badge ${record.verified ? "status-badge--verified" : "status-badge--pending"}`}>
                {record.verified ? "✓ Verified Record" : "⏳ Pending Verification"}
              </span>
              {record.lifecycle && (
                <span className="status-badge status-badge--lifecycle">
                  {record.lifecycle}
                </span>
              )}
              {record.availability && (
                <span className="status-badge status-badge--availability">
                  {record.availability}
                </span>
              )}
            </div>
            <div className="admin-details-meta">
              <small>ID: {record.id}</small>
            </div>
          </div>

          {/* Section 1: Geography & Location */}
          <div className="admin-details-card">
            <h4>📍 Geographical Location</h4>
            <div className="admin-details-list">
              <div>
                <small>State:</small>
                <strong>{isFpo ? fpo?.stateName : apu?.state}</strong>
              </div>
              <div>
                <small>District:</small>
                <strong>{record.district}</strong>
              </div>
              {record.pincode && (
                <div>
                  <small>Postal PIN Code:</small>
                  <strong className="admin-pin-highlight">📌 {record.pincode}</strong>
                </div>
              )}
              <div>
                <small>Coordinates:</small>
                <code>{record.latitude?.toFixed(4)}, {record.longitude?.toFixed(4)}</code>
              </div>
              <div className="admin-details-full">
                <small>Full Address:</small>
                <span>{isFpo ? fpo?.fpoAddress : apu?.address || "N/A"}</span>
              </div>
            </div>
          </div>

          {/* Section 2: Administrative / Registration */}
          <div className="admin-details-card">
            <h4>📋 Scheme & Registration Details</h4>
            <div className="admin-details-list">
              {isFpo ? (
                <>
                  <div>
                    <small>Legal Form:</small>
                    <strong>{fpo?.legalForm || "Farmer Producer Company"}</strong>
                  </div>
                  <div>
                    <small>Reg. Number:</small>
                    <code>{fpo?.registrationNumber || "N/A"}</code>
                  </div>
                  <div>
                    <small>Reg. Date:</small>
                    <span>{fpo?.registrationDate || "N/A"}</span>
                  </div>
                  <div>
                    <small>Programme:</small>
                    <span>{fpo?.programmeName || "N/A"}</span>
                  </div>
                  <div className="admin-details-full">
                    <small>Resource Institution:</small>
                    <strong>{fpo?.resourceInstitution || "N/A"}</strong>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <small>Industry Type:</small>
                    <strong>{apu?.industryType}</strong>
                  </div>
                  <div>
                    <small>Processing Capacity:</small>
                    <strong>{apu?.processingCapacity}</strong>
                  </div>
                  <div>
                    <small>Procurement Qty:</small>
                    <span>{apu?.procurementQuantity}</span>
                  </div>
                  <div className="admin-details-full">
                    <small>Raw Material Needs:</small>
                    <span>{apu?.rawMaterialRequirements}</span>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Section 3: Crops & Commercials */}
          <div className="admin-details-card admin-details-card--full">
            <h4>🌾 Commodities & Major Crops</h4>
            <div className="admin-details-tags">
              {record.majorCrops && record.majorCrops.length > 0 ? (
                record.majorCrops.map((c, i) => (
                  <span key={i} className="admin-detail-tag">
                    {c}
                  </span>
                ))
              ) : (
                <span style={{ color: "var(--muted)", fontSize: 12 }}>No crops listed</span>
              )}
            </div>

            <div className="admin-details-kpis">
              <div>
                <small>Health Score</small>
                <strong style={{ color: "var(--primary)" }}>{record.healthScore ?? 70} / 100</strong>
              </div>
              <div>
                <small>Annual Turnover</small>
                <strong>{record.turnover || "N/A"}</strong>
              </div>
              {isFpo && (
                <div>
                  <small>Shareholder Farmers</small>
                  <strong>{fpo?.members?.toLocaleString() || "N/A"}</strong>
                </div>
              )}
            </div>
          </div>

          {/* Section 4: Contact & Officer */}
          <div className="admin-details-card admin-details-card--full">
            <h4>👤 Contact Person & Officer</h4>
            <div className="admin-details-list">
              <div>
                <small>Officer / Lead:</small>
                <strong>{record.officer || "N/A"}</strong>
              </div>
              <div>
                <small>Contact Phone:</small>
                <code>{record.phone || isFpo ? fpo?.contactDetails : apu?.contactDetails || "N/A"}</code>
              </div>
              <div>
                <small>Created By:</small>
                <span>{record.createdBy || "system"}</span>
              </div>
              <div>
                <small>Last Updated:</small>
                <span>{new Date(record.updatedAt).toLocaleDateString()}</span>
              </div>
            </div>
          </div>
        </div>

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
