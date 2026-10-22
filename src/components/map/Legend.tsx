import { useState } from "react"
import Icon from "../common/Icon"

export default function Legend() {
  const [collapsed, setCollapsed] = useState(false)

  return (
    <div className={`legend ${collapsed ? "legend--collapsed" : ""}`}>
      <button
        type="button"
        className="legend-title"
        onClick={() => setCollapsed(!collapsed)}
        style={{ background: "none", border: "none", padding: 0, cursor: "pointer", width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center" }}
      >
        <strong>Legend</strong>
        <Icon name="chevron" size={14} />
      </button>

      {!collapsed && (
        <>
          <div>
            <span className="legend-marker legend-marker--fpo">
              <Icon name="leaf" size={10} />
            </span>
            FPO{" "}
            <span className="legend-marker legend-marker--apu">
              <Icon name="factory" size={10} />
            </span>
            APU
          </div>
          <div>
            <span className="legend-line" />
            Chhattisgarh <span className="legend-line legend-line--border" />
            Border district
          </div>
        </>
      )}
    </div>
  )
}
