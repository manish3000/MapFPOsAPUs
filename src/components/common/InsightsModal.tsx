import { useState } from "react"
import Icon from "./Icon"
import type { MarkerItem } from "../../types"
import { CG_DIVISIONS, CG_DIVISION_NAMES } from "../../data/markers"

interface InsightsModalProps {
  isOpen: boolean
  onClose: () => void
  markers: MarkerItem[]
}

export default function InsightsModal({ isOpen, onClose, markers }: InsightsModalProps) {
  const [selectedDivision, setSelectedDivision] = useState<string>("all")

  if (!isOpen) return null

  const cgMarkers = markers.filter((m) => !m.border)
  const fpos = cgMarkers.filter((m) => m.type === "fpo")
  const apus = cgMarkers.filter((m) => m.type === "apu")
  const totalProduction = fpos.reduce((acc, m) => acc + (m.production || 0), 0)
  const totalCapacity = apus.reduce((acc, m) => acc + (m.capacity || 0), 0)
  const totalFarmers = fpos.reduce((acc, m) => acc + (m.members || 0), 0)

  // District distribution map
  const districtCounts: Record<string, { fpo: number; apu: number; production: number; capacity: number }> = {}
  markers.forEach((m) => {
    if (!districtCounts[m.district]) {
      districtCounts[m.district] = { fpo: 0, apu: 0, production: 0, capacity: 0 }
    }
    if (m.type === "fpo") {
      districtCounts[m.district].fpo++
      districtCounts[m.district].production += m.production || 0
    } else {
      districtCounts[m.district].apu++
      districtCounts[m.district].capacity += m.capacity || 0
    }
  })

  // Division metrics
  const divisionMetrics = CG_DIVISION_NAMES.map((div) => {
    const distList = CG_DIVISIONS[div] || []
    let divFpo = 0
    let divApu = 0
    let divProd = 0
    let divCap = 0
    distList.forEach((d) => {
      const stats = districtCounts[d] || { fpo: 0, apu: 0, production: 0, capacity: 0 }
      divFpo += stats.fpo
      divApu += stats.apu
      divProd += stats.production
      divCap += stats.capacity
    })
    return {
      division: div,
      districtsCount: distList.length,
      fpo: divFpo,
      apu: divApu,
      production: divProd,
      capacity: divCap,
    }
  })

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="insights-modal" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="matching-modal__header">
          <div className="matching-modal__title-group">
            <div className="matching-modal__icon">
              <Icon name="map" size={20} />
            </div>
            <div>
              <h2>Chhattisgarh Agro-Network Insights</h2>
              <p>Statewide aggregation metrics across 5 Administrative Divisions & 33 Districts</p>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} title="Close">
            <Icon name="x" size={18} />
          </button>
        </div>

        {/* Statewide KPI Summary */}
        <div className="insights-kpi-grid">
          <div className="insight-card">
            <span className="insight-card__label">Mapped Districts</span>
            <strong className="insight-card__val" style={{ color: "#0f172a" }}>
              33 / 33
            </strong>
            <small>Across 5 Administrative Divisions</small>
          </div>
          <div className="insight-card">
            <span className="insight-card__label">Active FPO Collectives</span>
            <strong className="insight-card__val" style={{ color: "#16a34a" }}>
              {fpos.length}
            </strong>
            <small>{totalFarmers.toLocaleString()} member farmers mobilized</small>
          </div>
          <div className="insight-card">
            <span className="insight-card__label">Agro Processing Facilities</span>
            <strong className="insight-card__val" style={{ color: "#ea580c" }}>
              {apus.length}
            </strong>
            <small>Milling, cold storage & value addition</small>
          </div>
          <div className="insight-card">
            <span className="insight-card__label">Total Seasonal Yield</span>
            <strong className="insight-card__val" style={{ color: "#2563eb" }}>
              {totalProduction.toLocaleString()} MT
            </strong>
            <small>Paddy, Millets, Pulses, Lac & Forest Produce</small>
          </div>
          <div className="insight-card">
            <span className="insight-card__label">Processing Intake</span>
            <strong className="insight-card__val" style={{ color: "#7c3aed" }}>
              {totalCapacity.toLocaleString()} MT/yr
            </strong>
            <small>Annual intake across surveyed units</small>
          </div>
        </div>

        {/* Division Filter Pills */}
        <div style={{ padding: "8px 18px 0", display: "flex", gap: "6px", overflowX: "auto" }}>
          <button
            type="button"
            className={`segmented-btn ${selectedDivision === "all" ? "segmented-btn--active" : ""}`}
            style={{ fontSize: "11px", padding: "4px 10px" }}
            onClick={() => setSelectedDivision("all")}
          >
            All Divisions ({CG_DIVISION_NAMES.length})
          </button>
          {divisionMetrics.map((dm) => (
            <button
              key={dm.division}
              type="button"
              className={`segmented-btn ${selectedDivision === dm.division ? "segmented-btn--active" : ""}`}
              style={{ fontSize: "11px", padding: "4px 10px", whiteSpace: "nowrap" }}
              onClick={() => setSelectedDivision(dm.division)}
            >
              {dm.division.replace(" Division", "")} ({dm.districtsCount})
            </button>
          ))}
        </div>

        {/* District-wise & Division-wise Breakdown Table */}
        <div className="insights-section">
          <h3>Administrative Division & District Distribution</h3>
          <div className="district-table-wrapper">
            <table className="district-table">
              <thead>
                <tr>
                  <th>Division / District</th>
                  <th>FPOs</th>
                  <th>APUs</th>
                  <th>Production</th>
                  <th>Capacity</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {divisionMetrics.map((dm) => {
                  if (selectedDivision !== "all" && selectedDivision !== dm.division) {
                    return null
                  }
                  const districts = CG_DIVISIONS[dm.division] || []
                  return (
                    <tbody key={dm.division}>
                      {/* Division Group Header */}
                      <tr style={{ background: "#f8fafc", borderTop: "2px solid #e2e8f0" }}>
                        <td style={{ fontWeight: 800, color: "#0f172a", padding: "8px 10px" }}>
                          🏛️ {dm.division} ({districts.length} Districts)
                        </td>
                        <td style={{ fontWeight: 700 }}>
                          <span className="count-pill count-pill--fpo">{dm.fpo}</span>
                        </td>
                        <td style={{ fontWeight: 700 }}>
                          <span className="count-pill count-pill--apu">{dm.apu}</span>
                        </td>
                        <td style={{ fontWeight: 700, fontSize: "10.5px", color: "#1e293b" }}>
                          {dm.production.toLocaleString()} MT
                        </td>
                        <td style={{ fontWeight: 700, fontSize: "10.5px", color: "#1e293b" }}>
                          {dm.capacity.toLocaleString()} MT/yr
                        </td>
                        <td>
                          <span className="status-tag status-tag--ok">Active Division</span>
                        </td>
                      </tr>

                      {/* District Rows */}
                      {districts.map((d) => {
                        const counts = districtCounts[d] || { fpo: 0, apu: 0, production: 0, capacity: 0 }
                        return (
                          <tr key={d}>
                            <td style={{ paddingLeft: "24px" }}>
                              <strong>📍 {d}</strong>
                            </td>
                            <td>
                              <span className="count-pill count-pill--fpo">{counts.fpo}</span>
                            </td>
                            <td>
                              <span className="count-pill count-pill--apu">{counts.apu}</span>
                            </td>
                            <td style={{ fontSize: "10px", color: "#475569" }}>
                              {counts.production > 0 ? `${counts.production} MT` : "—"}
                            </td>
                            <td style={{ fontSize: "10px", color: "#475569" }}>
                              {counts.capacity > 0 ? `${counts.capacity} MT/yr` : "—"}
                            </td>
                            <td>
                              {counts.apu === 0 ? (
                                <span className="status-tag status-tag--warn">Needs APU</span>
                              ) : (
                                <span className="status-tag status-tag--ok">Balanced Corridor</span>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}
