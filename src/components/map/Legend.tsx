import { useState } from "react"
import Icon from "../common/Icon"

export default function Legend() {
  const [collapsed, setCollapsed] = useState(false)

  return (
    <div
      className={`map-legend ${collapsed ? "map-legend--collapsed" : ""}`}
      role="region"
      aria-label="Map Legend"
    >
      <button
        type="button"
        className="map-legend__header"
        onClick={() => setCollapsed(!collapsed)}
        aria-label={collapsed ? "Expand map legend" : "Collapse map legend"}
      >
        <span className="map-legend__title">Map Legend</span>
        <span
          style={{
            display: "inline-flex",
            transform: collapsed ? "rotate(180deg)" : "rotate(0deg)",
            transition: "transform 0.2s ease",
            color: "#64748b",
          }}
        >
          <Icon name="chevron" size={12} />
        </span>
      </button>

      {!collapsed && (
        <div className="map-legend__body">
          {/* FPO Indicator */}
          <div className="map-legend__item">
            <span className="legend-marker-symbol legend-marker-symbol--fpo" title="Farmer Producer Organisation">
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 4C12 4 5 7 5 14c0 3 2 5 5 5 7 0 10-7 10-15Z" />
                <path d="M4 21c3-5 7-8 12-11" />
              </svg>
            </span>
            <div className="map-legend__desc">
              <strong>FPO</strong>
              <span>Farmer Collective</span>
            </div>
          </div>

          {/* APU Indicator */}
          <div className="map-legend__item">
            <span className="legend-marker-symbol legend-marker-symbol--apu" title="Agro Processing Unit">
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 21V10l6 3V9l6 4V5h6v16H3Z" />
              </svg>
            </span>
            <div className="map-legend__desc">
              <strong>APU</strong>
              <span>Processing Unit</span>
            </div>
          </div>

          <div className="map-legend__divider" />

          <div className="map-legend__item">
            <span className="legend-line-symbol" style={{ borderTop: "2px solid #7c3aed" }} />
            <div className="map-legend__desc">
              <strong>District Boundary</strong>
              <span>All 33 Chhattisgarh districts</span>
            </div>
          </div>

          <div className="map-legend__item">
            <span className="legend-line-symbol" style={{ borderTop: "2px solid #ea580c" }} />
            <div className="map-legend__desc">
              <strong>Block Boundary</strong>
              <span>Click a block to open its tehsils</span>
            </div>
          </div>

          <div className="map-legend__item">
            <span className="legend-line-symbol" style={{ borderTop: "2px solid #0f766e" }} />
            <div className="map-legend__desc">
              <strong>Tehsil Boundary</strong>
              <span>Click a tehsil to highlight it</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
