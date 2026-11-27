import { useState, useMemo } from "react"
import Icon from "../common/Icon"
import Tag from "../common/Tag"
import type { MarkerItem } from "../../types"
import CropIcon from "../common/CropIcon"
import { formatOrganizationLocation } from "../../utils/organizationLocation"
import { commodityLabel, normalizeCommodity } from "../../utils/commodities"

interface DistrictUnitsDrawerProps {
  districtName: string
  divisionName?: string
  markers: MarkerItem[]
  entityType?: "all" | "fpo" | "apu"
  onSelectMarker: (markerId: number) => void
  onClose: () => void
}

export default function DistrictUnitsDrawer({
  districtName,
  divisionName,
  markers,
  entityType = "all",
  onSelectMarker,
  onClose,
}: DistrictUnitsDrawerProps) {
  const [typeFilter, setTypeFilter] = useState<"all" | "fpo" | "apu">("all")
  const [search, setSearch] = useState("")
  const [selectedCrop, setSelectedCrop] = useState<string>("all")
  const activeTypeFilter = entityType === "all" ? typeFilter : entityType

  // Keep the directory in sync with the map's global type filter.
  const scopedMarkers = useMemo(
    () => entityType === "all" ? markers : markers.filter((marker) => marker.type === entityType),
    [markers, entityType],
  )

  // Counts
  const fpos = useMemo(() => scopedMarkers.filter((m) => m.type === "fpo"), [scopedMarkers])
  const apus = useMemo(() => scopedMarkers.filter((m) => m.type === "apu"), [scopedMarkers])

  const totalMembers = useMemo(
    () => fpos.reduce((acc, m) => acc + (m.members || 0), 0),
    [fpos]
  )

  const totalCapacityOrYield = useMemo(() => {
    const fpoYield = fpos.reduce((acc, m) => acc + (m.production || 0), 0)
    const apuCap = apus.reduce((acc, m) => acc + (m.capacity || 0), 0)
    return fpoYield + apuCap
  }, [fpos, apus])

  // Extract unique crops present in this district
  const districtCrops = useMemo(() => {
    const set = new Set<string>()
    scopedMarkers.forEach((m) => m.crops.forEach((c) => set.add(c)))
    return Array.from(set).slice(0, 8)
  }, [scopedMarkers])

  // Filtered list
  const filteredMarkers = useMemo(() => {
    return scopedMarkers.filter((m) => {
      if (entityType === "all" && typeFilter !== "all" && m.type !== typeFilter) return false
      if (selectedCrop !== "all" && !m.crops.some(crop => normalizeCommodity(crop) === normalizeCommodity(selectedCrop))) return false
      if (search.trim()) {
        const q = search.toLowerCase()
        const matchesName = m.name.toLowerCase().includes(q)
        const matchesCrop = m.crops.some((c) => c.toLowerCase().includes(q))
        const matchesOfficer = m.officer?.toLowerCase().includes(q)
        const matchesCin = m.cin?.toLowerCase().includes(q)
        const matchesPincode = m.pincode?.includes(q)
        if (!matchesName && !matchesCrop && !matchesOfficer && !matchesCin && !matchesPincode) {
          return false
        }
      }
      return true
    })
  }, [scopedMarkers, entityType, typeFilter, search, selectedCrop])

  return (
    <aside className="profile-drawer profile-drawer--district">
      {/* ── 1. Drawer Header ────────────────────────────────────────── */}
      <div className="district-drawer-header">
        <div className="district-drawer-top">
          <div className="district-badge">
            <Icon name="location" size={13} />
            <span>District Directory</span>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            title="Close district panel"
          >
            <Icon name="x" size={17} />
          </button>
        </div>

        <div className="district-drawer-title">
          <h2>{districtName}</h2>
          <p>
            <Icon name="map" size={12} />
            <span>{divisionName ? `${divisionName} · ` : ""}Chhattisgarh</span>
            <span style={{ color: "#cbd5e1" }}>·</span>
            <strong>{scopedMarkers.length} Total Registered Units</strong>
          </p>
        </div>

        {/* Aggregate KPI Summary Grid */}
        <div className="district-kpis-grid">
          <div className="district-kpi-box">
            <small>🌾 FPOs</small>
            <strong style={{ color: "var(--primary)" }}>{fpos.length}</strong>
          </div>
          <div className="district-kpi-box">
            <small>🏭 APUs</small>
            <strong style={{ color: "var(--orange-600)" }}>{apus.length}</strong>
          </div>
          <div className="district-kpi-box">
            <small>👥 Members</small>
            <strong>{totalMembers > 0 ? totalMembers.toLocaleString() : "—"}</strong>
          </div>
        </div>
      </div>

      {/* ── 2. Filters & Search Controls ────────────────────────────── */}
      <div className="district-controls">
        {/* Type Filter segmented control */}
        <div className="district-type-pills">
          <button
            type="button"
            className={`district-type-pill ${activeTypeFilter === "all" ? "district-type-pill--active" : ""}`}
            disabled={entityType !== "all"}
            onClick={() => setTypeFilter("all")}
          >
            All Units ({scopedMarkers.length})
          </button>
          <button
            type="button"
            className={`district-type-pill ${activeTypeFilter === "fpo" ? "district-type-pill--active" : ""}`}
            disabled={entityType !== "all"}
            onClick={() => setTypeFilter("fpo")}
          >
            🌾 FPOs ({fpos.length})
          </button>
          <button
            type="button"
            className={`district-type-pill ${activeTypeFilter === "apu" ? "district-type-pill--active" : ""}`}
            disabled={entityType !== "all"}
            onClick={() => setTypeFilter("apu")}
          >
            🏭 APUs ({apus.length})
          </button>
        </div>

        {/* Search input inside district */}
        <div style={{ position: "relative" }}>
          <span
            style={{
              position: "absolute",
              left: 10,
              top: "50%",
              transform: "translateY(-50%)",
              color: "var(--slate-400)",
              pointerEvents: "none",
            }}
          >
            <Icon name="search" size={14} />
          </span>
          <input
            type="text"
            className="district-search-input"
            placeholder={`Search in ${districtName}...`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              style={{
                position: "absolute",
                right: 8,
                top: "50%",
                transform: "translateY(-50%)",
                background: "transparent",
                border: "none",
                color: "var(--slate-400)",
                cursor: "pointer",
              }}
            >
              <Icon name="x" size={13} />
            </button>
          )}
        </div>

        {/* District Crops Chips */}
        {districtCrops.length > 0 && (
          <div style={{ display: "flex", alignItems: "center", gap: 5, overflowX: "auto", paddingBottom: 2 }}>
            <span style={{ fontSize: 10, fontWeight: 700, color: "var(--slate-500)", textTransform: "uppercase" }}>
              Crops:
            </span>
            <button
              type="button"
              className={`district-unit-crop-pill ${selectedCrop === "all" ? "district-type-pill--active" : ""}`}
              onClick={() => setSelectedCrop("all")}
              style={{ cursor: "pointer", border: "1px solid var(--border)" }}
            >
              All
            </button>
            {districtCrops.map((crop) => (
              <button
                key={crop}
                type="button"
                className={`district-unit-crop-pill ${selectedCrop === crop ? "district-type-pill--active" : ""}`}
                onClick={() => setSelectedCrop(selectedCrop === crop ? "all" : crop)}
                style={{ cursor: "pointer", border: "1px solid var(--border)", whiteSpace: "nowrap" }}
              >
                <CropIcon crop={crop} size={13} />
                {crop}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ── 3. Units List ────────────────────────────────────────────── */}
      <div className="district-units-list">
        {filteredMarkers.length === 0 ? (
          <div style={{ padding: "40px 20px", textAlign: "center", color: "var(--slate-500)" }}>
            <div style={{ fontSize: 32, marginBottom: 8 }}>🌾</div>
            <strong style={{ display: "block", color: "var(--slate-800)", marginBottom: 4 }}>
              No units found
            </strong>
            <p style={{ fontSize: 12, margin: 0 }}>
              No FPOs or APUs match your search in {districtName}.
            </p>
            <button
              type="button"
              onClick={() => {
                setTypeFilter("all")
                setSearch("")
                setSelectedCrop("all")
              }}
              style={{
                marginTop: 12,
                padding: "6px 12px",
                fontSize: 11.5,
                fontWeight: 700,
                color: "var(--primary)",
                background: "var(--green-50)",
                border: "1px solid rgba(22, 163, 74, 0.2)",
                borderRadius: 6,
                cursor: "pointer",
              }}
            >
              Reset Filters
            </button>
          </div>
        ) : (
          filteredMarkers.map((m) => {
            const isFpo = m.type === "fpo"
            return (
              <div
                key={m.id}
                className={`district-unit-card ${isFpo ? "district-unit-card--fpo" : "district-unit-card--apu"}`}
                onClick={() => onSelectMarker(m.id)}
              >
                {/* Header row */}
                <div className="district-unit-card__head">
                  <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                    <Tag tone={isFpo ? "green" : "orange"}>
                      {isFpo ? "🌾 FPO" : "🏭 APU"}
                    </Tag>
                    {m.verified && (
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 700,
                          color: "#166534",
                          background: "#dcfce7",
                          padding: "2px 6px",
                          borderRadius: 4,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 3,
                        }}
                      >
                        ✓ Verified
                      </span>
                    )}
                  </div>

                </div>

                {/* Name */}
                <div className="district-unit-card__name">{m.name}</div>

                {/* Location / PIN */}
                <div style={{ fontSize: 11, color: "var(--slate-500)", display: "flex", alignItems: "center", gap: 4 }}>
                  <Icon name="location" size={11} />
                  <span>{formatOrganizationLocation(m)}</span>
                </div>

                {/* Crops */}
                <div className="district-unit-card__crops">
                  {m.crops.map((c) => (
                    <span key={c} className="district-unit-crop-pill">
                      <CropIcon crop={c} size={13} />
                      {commodityLabel(c)}
                    </span>
                  ))}
                </div>

                {/* Metrics */}
                <div className="district-unit-card__metrics">
                  <div>
                    <small>{isFpo ? "Farmer Members" : "Processing Capacity"}</small>
                    <strong>{isFpo ? (m.members ? `${m.members.toLocaleString()} Farmers` : "Active") : (m.capacity ? `${m.capacity} KG` : "Operational")}</strong>
                  </div>
                  <div>
                    <small>Annual Turnover</small>
                    <strong>{m.turnover || (m.lastYearTurnoverLakhs || "—")}</strong>
                  </div>
                </div>

                {/* CIN preview if available */}
                {m.cin && (
                  <div
                    style={{
                      fontSize: 10,
                      fontFamily: "ui-monospace, monospace",
                      color: "var(--slate-600)",
                      background: "var(--slate-100)",
                      padding: "2px 6px",
                      borderRadius: 4,
                      width: "fit-content",
                    }}
                  >
                    CIN: {m.cin}
                  </div>
                )}

                {/* Card footer CTA */}
                <div className="district-unit-card__footer">
                  <span>View Details & MCA Records</span>
                  <Icon name="arrow" size={13} />
                </div>
              </div>
            )
          })
        )}
      </div>
    </aside>
  )
}
