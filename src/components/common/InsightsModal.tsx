import { Fragment, useMemo, useState } from "react"
import Icon from "./Icon"
import { CG_DIVISIONS, CG_DIVISION_NAMES } from "../../data/markers"
import type { APURecord, FPORecord } from "../../admin/adminTypes"

interface InsightsModalProps {
  isOpen: boolean
  onClose: () => void
  fpos: FPORecord[]
  apus: APURecord[]
}

const normalize = (value?: string) => (value || "").trim().toLocaleLowerCase().replace(/\s+/g, " ")
const isChhattisgarh = (state: string) => normalize(state) === "chhattisgarh" || normalize(state) === "cg"
const displayNumber = (value: number | null) => value === null ? "—" : value.toLocaleString("en-IN")

export default function InsightsModal({ isOpen, onClose, fpos, apus }: InsightsModalProps) {
  const [selectedDivision, setSelectedDivision] = useState<string>("all")
  const data = useMemo(() => {
    const actualFpos = fpos.filter((fpo) => !fpo.isSample && fpo.recordSource !== "sample" && isChhattisgarh(fpo.stateName))
    const actualApus = apus.filter((apu) => !apu.isSample && apu.recordSource !== "sample" && !(apu.createdBy === "system" && apu.id.startsWith("apu-")) && isChhattisgarh(apu.state))
    const divisionMetrics = CG_DIVISION_NAMES.map((division) => {
      const districts = CG_DIVISIONS[division] || []
      const districtNames = new Set(districts.map(normalize))
      const divisionFpos = actualFpos.filter((record) => districtNames.has(normalize(record.districtName || record.district)))
      const divisionApus = actualApus.filter((record) => districtNames.has(normalize(record.districtName || record.district)))
      return { division, districts, fpos: divisionFpos, apus: divisionApus }
    })
    return { fpos: actualFpos, apus: actualApus, divisionMetrics }
  }, [fpos, apus])

  if (!isOpen) return null

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="insights-modal" onClick={(e) => e.stopPropagation()}>
        <div className="matching-modal__header">
          <div className="matching-modal__title-group">
            <div className="matching-modal__icon"><Icon name="map" size={20} /></div>
            <div>
              <h2>Chhattisgarh Agro-Network Insights</h2>
              <p>Live admin registry data · sample records excluded · 5 divisions and 33 districts</p>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} title="Close"><Icon name="x" size={18} /></button>
        </div>

        <div className="insights-kpi-grid">
          <div className="insight-card"><span className="insight-card__label">Mapped Districts</span><strong className="insight-card__val" style={{ color: "#0f172a" }}>33 / 33</strong><small>Across 5 Administrative Divisions</small></div>
          <div className="insight-card"><span className="insight-card__label">FPO Collectives</span><strong className="insight-card__val" style={{ color: "#16a34a" }}>{displayNumber(data.fpos.length)}</strong><small>Registered records</small></div>
          <div className="insight-card"><span className="insight-card__label">Agro Processing Facilities</span><strong className="insight-card__val" style={{ color: "#ea580c" }}>{displayNumber(data.apus.length)}</strong><small>Registered APUs</small></div>
          <div className="insight-card"><span className="insight-card__label">Reported Production</span><strong className="insight-card__val" style={{ color: "#2563eb" }}>—</strong><small>No verified totals available</small></div>
          <div className="insight-card"><span className="insight-card__label">Processing Capacity</span><strong className="insight-card__val" style={{ color: "#7c3aed" }}>—</strong><small>No verified totals available</small></div>
        </div>

        <div style={{ padding: "8px 18px 0", display: "flex", gap: "6px", overflowX: "auto" }}>
          <button type="button" className={`segmented-btn ${selectedDivision === "all" ? "segmented-btn--active" : ""}`} style={{ fontSize: "11px", padding: "4px 10px" }} onClick={() => setSelectedDivision("all")}>All Divisions ({CG_DIVISION_NAMES.length})</button>
          {data.divisionMetrics.map((dm) => <button key={dm.division} type="button" className={`segmented-btn ${selectedDivision === dm.division ? "segmented-btn--active" : ""}`} style={{ fontSize: "11px", padding: "4px 10px", whiteSpace: "nowrap" }} onClick={() => setSelectedDivision(dm.division)}>{dm.division.replace(" Division", "")} ({dm.districts.length})</button>)}
        </div>

        <div className="insights-section">
          <h3>Administrative Division & District Distribution</h3>
          <div className="district-table-wrapper"><table className="district-table">
            <thead><tr><th>Division / District</th><th>FPOs</th><th>APUs</th><th>Production</th><th>Capacity</th><th>Status</th></tr></thead>
            <tbody>{data.divisionMetrics.map((dm) => {
              if (selectedDivision !== "all" && selectedDivision !== dm.division) return null
              return <Fragment key={dm.division}>
                <tr style={{ background: "#f8fafc", borderTop: "2px solid #e2e8f0" }}>
                  <td style={{ fontWeight: 800, color: "#0f172a", padding: "8px 10px" }}>🏛️ {dm.division} ({dm.districts.length} Districts)</td>
                  <td><span className="count-pill count-pill--fpo">{displayNumber(dm.fpos.length)}</span></td>
                  <td><span className="count-pill count-pill--apu">{displayNumber(dm.apus.length)}</span></td>
                  <td>—</td><td>—</td><td><span className="status-tag">—</span></td>
                </tr>
                {dm.districts.map((district) => {
                  const districtFpos = dm.fpos.filter((record) => normalize(record.districtName || record.district) === normalize(district))
                  const districtApus = dm.apus.filter((record) => normalize(record.districtName || record.district) === normalize(district))
                  return <tr key={district}>
                    <td style={{ paddingLeft: "24px" }}><strong>📍 {district}</strong></td>
                    <td><span className="count-pill count-pill--fpo">{displayNumber(districtFpos.length)}</span></td>
                    <td><span className="count-pill count-pill--apu">{displayNumber(districtApus.length)}</span></td>
                    <td>—</td><td>—</td><td><span className="status-tag">—</span></td>
                  </tr>
                })}
              </Fragment>
            })}</tbody>
          </table></div>
        </div>
      </div>
    </div>
  )
}
