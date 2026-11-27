import { useState, useMemo } from "react"
import Icon from "../common/Icon"
import Toggle from "../common/Toggle"
import type { AppFilters, MarkerItem } from "../../types"
import { ALL_CROPS, ALL_DISTRICTS, ALL_STATES, CG_DIVISIONS, CG_DIVISION_NAMES } from "../../data/markers"
import { getBlocksForDistrict, PROMOTING_AGENCIES } from "../../admin/components/geoData"
import CropIcon from "../common/CropIcon"
import { commodityGroup, commodityGroupLabel, commodityGroups, commodityItems, commodityLabel, normalizeCommodity, resolveCommodity, isMatchableCommodity } from "../../utils/commodities"

const BORDER_DISTRICT_COUNTS: Record<string, number> = {
  Odisha: 2,
  Maharashtra: 2,
  "Madhya Pradesh": 2,
  Jharkhand: 2,
  Telangana: 1,
  "Andhra Pradesh": 1,
  "Uttar Pradesh": 1,
}

interface FilterSidebarProps {
  filters: AppFilters
  setFilters: React.Dispatch<React.SetStateAction<AppFilters>>
  onReset: () => void
  onOpenMatchmaker: () => void
  onClose?: () => void
  visibleMarkers?: MarkerItem[]
  allMarkers?: MarkerItem[]
  selectedId?: number | null
  onSelectMarker?: (id: number) => void
  className?: string
  searchQuery?: string
  setSearchQuery?: (query: string) => void
  highlightedCommodity?: string | null
  onHighlightCommodity?: (commodity: string | null) => void
}

export default function FilterSidebar({
  filters,
  setFilters,
  onReset,
  onOpenMatchmaker,
  onClose,
  visibleMarkers,
  allMarkers,
  selectedId,
  onSelectMarker,
  className,
  searchQuery,
  setSearchQuery,
  highlightedCommodity = null,
  onHighlightCommodity,
}: FilterSidebarProps) {
  const [showMoreFilters, setShowMoreFilters] = useState(false)
  const [selectedCommodityGroup, setSelectedCommodityGroup] = useState("all")

  const cropOptions = useMemo(() => {
    const crops = new Map<string, string>()
    for (const crop of [...commodityItems.filter(item => item.kind === "crop").map(item => item.id), ...ALL_CROPS, ...(allMarkers || []).flatMap((marker) => marker.crops || []), ...(highlightedCommodity ? [highlightedCommodity] : [])]) {
      const value = crop.trim()
      if (resolveCommodity(value).kind === "group") continue
      const canonical = isMatchableCommodity(value) ? normalizeCommodity(value) : value
      if (canonical && !crops.has(canonical)) crops.set(canonical, canonical)
    }
    return Array.from(crops.values())
  }, [allMarkers, highlightedCommodity])

  const groupedCropOptions = useMemo(() => {
    const grouped = new Map<string, string[]>()
    for (const crop of cropOptions) {
      const group = commodityGroup(crop) || "other_crops"
      grouped.set(group, [...(grouped.get(group) || []), crop])
    }
    return commodityGroups.map(group => ({ ...group, crops: grouped.get(group.id) || [] }))
  }, [cropOptions])
  const visibleCropOptions = selectedCommodityGroup === "all" ? cropOptions : groupedCropOptions.find(group => group.id === selectedCommodityGroup)?.crops || []

  const availableBlocks = useMemo(() => {
    if (!filters.district || filters.district === "all") return []
    return getBlocksForDistrict(filters.district)
  }, [filters.district])

  const sortedVisibleMarkers = useMemo(
    () => [...(visibleMarkers || [])].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })),
    [visibleMarkers],
  )

  const districtCount =
    !filters.state || filters.state === "all" || filters.state === "Chhattisgarh"
      ? ALL_DISTRICTS.length
      : BORDER_DISTRICT_COUNTS[filters.state] || 0

  const toggleCrop = (crop: string) => {
    setFilters((prev) => {
      const exists = prev.crops.includes(crop)
      return {
        ...prev,
        crops: exists ? prev.crops.filter((c) => c !== crop) : [...prev.crops, crop],
      }
    })
  }

  const clearCrops = () => {
    setFilters((prev) => ({ ...prev, crops: [] }))
    onHighlightCommodity?.(null)
  }

  const selectAllCrops = () => {
    setFilters((prev) => ({ ...prev, crops: [...new Set([...prev.crops, ...visibleCropOptions])] }))
  }

  const toggleCropGroup = (crops: string[]) => {
    setFilters((prev) => {
      const allSelected = crops.every((crop) => prev.crops.includes(crop))
      return { ...prev, crops: allSelected ? prev.crops.filter((crop) => !crops.includes(crop)) : [...new Set([...prev.crops, ...crops])] }
    })
  }

  return (
    <aside className={`filter-sidebar ${className || ""}`}>
      {/* Search Bar (Search by District, FPO, APU Name) */}
      <div className="sidebar-search-box">
        <div className="sidebar-search-input-wrapper">
          <Icon name="search" size={14} className="sidebar-search-icon" />
          <input
            type="text"
            className="sidebar-search-input"
            value={searchQuery || ""}
            onChange={(e) => setSearchQuery?.(e.target.value)}
            placeholder="Search District, FPO, APU name…"
            aria-label="Search by district and FPO and APU name"
          />
          {searchQuery && (
            <button
              type="button"
              className="sidebar-search-clear"
              onClick={() => setSearchQuery?.("")}
              title="Clear search"
            >
              <Icon name="close" size={12} />
            </button>
          )}
        </div>
        {onClose && (
          <button className="icon-btn" onClick={onClose} type="button" title="Close">
            <Icon name="x" size={16} />
          </button>
        )}
      </div>

      <AppliedFilters
        filters={filters}
        searchQuery={searchQuery || ""}
        setSearchQuery={setSearchQuery}
        setFilters={setFilters}
        onReset={() => { onReset(); onHighlightCommodity?.(null) }}
        highlightedCommodity={highlightedCommodity}
        onHighlightCommodity={onHighlightCommodity}
      />

      {/* Grid Filters */}
      <div className="filter-controls-stack">
        <div className="filter-group">
          <label className="filter-label">Entity Type</label>
          <div className="segmented-control entity-type-control" role="group" aria-label="Filter by entity type">
            {([
              ["all", "All"],
              ["fpo", "FPO"],
              ["apu", "APU"],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`segmented-btn entity-type-btn entity-type-btn--${value} ${filters.type === value ? "segmented-btn--active" : ""}`}
                onClick={() => setFilters((f) => ({ ...f, type: value }))}
                aria-pressed={filters.type === value}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Data Source Filter: Official vs Sample */}
        <div className="filter-group">
          <label className="filter-label">Data Registry Source</label>
          <button type="button" className={`segmented-btn ${filters.dataSource === "master" ? "segmented-btn--active" : ""}`} onClick={() => setFilters((f) => ({ ...f, dataSource: "master" }))}>Cleaned FPO master + APUs</button>
          <div className="segmented-control">
            <button
              type="button"
              className={`segmented-btn ${(!filters.dataSource || filters.dataSource === "all") ? "segmented-btn--active" : ""}`}
              onClick={() => setFilters((f) => ({ ...f, dataSource: "all" }))}
            >
              All Data
            </button>
            <button
              type="button"
              className={`segmented-btn ${filters.dataSource === "official" ? "segmented-btn--active" : ""}`}
              onClick={() => setFilters((f) => ({ ...f, dataSource: "official" }))}
              title="Official Government & Registered Records"
            >
              🏛️ Official
            </button>
            <button
              type="button"
              className={`segmented-btn ${filters.dataSource === "sample" ? "segmented-btn--active" : ""}`}
              onClick={() => setFilters((f) => ({ ...f, dataSource: "sample" }))}
              title="Sample / Demo Records"
            >
              🧪 Sample
            </button>
          </div>
        </div>

        <div className="location-filter-group">
          <div className="location-filter-heading">
            <Icon name="map" size={13} />
            <span>Location</span>
          </div>
        {/* State Selection */}
        <div className="filter-group location-filter-control">
          <div className="filter-label-row">
            <div className="location-filter-label-group">
              <label className="filter-label">State Focus</label>
              <span className="filter-count-badge" aria-label={`${ALL_STATES.length} states available`}>
                {ALL_STATES.length}
              </span>
            </div>
            {filters.state && filters.state !== "all" && (
              <button
                type="button"
                className="clear-link-sm location-reset-btn"
                title="Reset to all states and districts"
                onClick={() =>
                  setFilters((f) => ({
                    ...f,
                    state: "all",
                    district: "all",
                    tehsil: "all",
                    block: "all",
                    division: "all",
                  }))
                }
              >
                Reset
              </button>
            )}
          </div>
          <select
            value={filters.state || "all"}
            onChange={(e) => {
              const newState = e.target.value
              setFilters((f) => ({
                ...f,
                state: newState,
                district: "all",
                tehsil: "all",
                block: "all",
                division: "all",
              }))
            }}
            className="filter-input-select"
          >
            <option value="all">All States</option>
            <option value="Chhattisgarh">Chhattisgarh — 33 districts</option>
            <optgroup label="Neighboring States (Supply Corridors)">
              {ALL_STATES.filter((s) => s !== "Chhattisgarh").map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </optgroup>
          </select>
        </div>

        <div className="location-filter-divider" aria-hidden="true" />
        {/* District Selector */}
        <div className="filter-group location-filter-control">
          <div className="filter-label-row">
            <div className="location-filter-label-group">
              <label className="filter-label">District</label>
              <span className="filter-count-badge" aria-label={`${districtCount} districts available`}>
                {districtCount}
              </span>
            </div>
            {filters.district !== "all" && (
              <button
                type="button"
                className="clear-link-sm location-reset-btn"
                title="Reset district and block filters"
                onClick={() => setFilters((f) => ({ ...f, district: "all", block: "all", tehsil: "all", division: "all" }))}
              >
                Reset
              </button>
            )}
          </div>
          <select
            value={filters.district}
            onChange={(e) => {
              const newDistrict = e.target.value
              setFilters((f) => ({ ...f, district: newDistrict, block: "all", tehsil: "all", division: "all" }))
            }}
            className="filter-input-select"
          >
            {(!filters.state || filters.state === "all" || filters.state === "Chhattisgarh") ? (
              <>
                <option value="all">All Districts</option>
                {CG_DIVISION_NAMES.map((divName) => (
                  <optgroup key={divName} label={divName}>
                    {CG_DIVISIONS[divName].map((d) => (
                      <option key={d} value={d}>
                        📍 {d}
                      </option>
                    ))}
                  </optgroup>
                ))}
                {(!filters.state || filters.state === "all") && (
                  <optgroup label="Neighboring Border Corridors">
                    <option value="Koraput">📍 Koraput (Odisha)</option>
                    <option value="Bargarh">📍 Bargarh (Odisha)</option>
                    <option value="Gadchiroli">📍 Gadchiroli (Maharashtra)</option>
                    <option value="Gondia">📍 Gondia (Maharashtra)</option>
                    <option value="Balaghat">📍 Balaghat (Madhya Pradesh)</option>
                    <option value="Anuppur">📍 Anuppur (Madhya Pradesh)</option>
                    <option value="Simdega">📍 Simdega (Jharkhand)</option>
                    <option value="Garhwa">📍 Garhwa (Jharkhand)</option>
                    <option value="Bhadradri Kothagudem">📍 Bhadradri Kothagudem (Telangana)</option>
                    <option value="Alluri Sitharama Raju">📍 Alluri Sitharama Raju (Andhra Pradesh)</option>
                    <option value="Sonbhadra">📍 Sonbhadra (Uttar Pradesh)</option>
                  </optgroup>
                )}
              </>
            ) : (
              <>
                <option value="all">All Districts</option>
                {filters.state === "Odisha" && (
                  <>
                    <option value="Koraput">📍 Koraput</option>
                    <option value="Bargarh">📍 Bargarh</option>
                  </>
                )}
                {filters.state === "Maharashtra" && (
                  <>
                    <option value="Gadchiroli">📍 Gadchiroli</option>
                    <option value="Gondia">📍 Gondia</option>
                  </>
                )}
                {filters.state === "Madhya Pradesh" && (
                  <>
                    <option value="Balaghat">📍 Balaghat</option>
                    <option value="Anuppur">📍 Anuppur</option>
                  </>
                )}
                {filters.state === "Jharkhand" && (
                  <>
                    <option value="Simdega">📍 Simdega</option>
                    <option value="Garhwa">📍 Garhwa</option>
                  </>
                )}
                {filters.state === "Telangana" && (
                  <option value="Bhadradri Kothagudem">📍 Bhadradri Kothagudem</option>
                )}
                {filters.state === "Andhra Pradesh" && (
                  <option value="Alluri Sitharama Raju">📍 Alluri Sitharama Raju</option>
                )}
                {filters.state === "Uttar Pradesh" && (
                  <option value="Sonbhadra">📍 Sonbhadra</option>
                )}
              </>
            )}
          </select>
        </div>
        </div>

        {/* Block Selector (cascading when district selected) */}
        {availableBlocks.length > 0 && (
          <div className="filter-group">
            <div className="filter-label-row">
              <label className="filter-label">Block ({availableBlocks.length})</label>
              {filters.block && filters.block !== "all" && (
                <button
                  type="button"
                  className="clear-link-sm"
                  onClick={() => setFilters((f) => ({ ...f, block: "all" }))}
                >
                  All Blocks
                </button>
              )}
            </div>
            <select
              value={filters.block || "all"}
              onChange={(e) => setFilters((f) => ({ ...f, block: e.target.value }))}
              className="filter-input-select"
            >
              <option value="all">All Blocks in {filters.district}</option>
              {availableBlocks.map((b) => (
                <option key={b} value={b}>
                  📍 {b}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Multi-Select Crops */}
        <div className="filter-group">
          <div className="filter-label-row">
            <label className="filter-label">
              Commodity / Crops {filters.crops.length > 0 && `(${filters.crops.length})`}
            </label>
            <div className="crop-filter-actions">
              {filters.crops.length > 0 ? (
                <button type="button" className="clear-link-sm" onClick={clearCrops}>
                  Clear
                </button>
              ) : (
                <button type="button" className="clear-link-sm" onClick={selectAllCrops}>
                  Select All
                </button>
              )}
                <select aria-label="Filter crops by commodity group" value={selectedCommodityGroup} onChange={event => setSelectedCommodityGroup(event.target.value)}>
                  <option value="all">All groups</option>
                  {groupedCropOptions.map(group => <option key={group.id} value={group.id}>{commodityGroupLabel(group.id)}</option>)}
                </select>
                {selectedCommodityGroup !== "all" && <button type="button" className="clear-link-sm" onClick={() => toggleCropGroup(visibleCropOptions)}>{visibleCropOptions.every(crop => filters.crops.includes(crop)) ? "Clear group" : "Select group"}</button>}
            </div>
          </div>
          <div className="crops-chips-container">
            {visibleCropOptions.map((crop) => {
              const cropHighlighted = Boolean(highlightedCommodity && normalizeCommodity(highlightedCommodity) === crop)
              const active = filters.crops.includes(crop) || cropHighlighted
              return (
                <button
                  key={crop}
                  type="button"
                  onClick={() => cropHighlighted ? onHighlightCommodity?.(null) : toggleCrop(crop)}
                  className={`crop-chip ${filters.crops.includes(crop) ? "crop-chip--active" : ""} ${cropHighlighted ? "crop-chip--highlighted" : ""}`}
                  title={cropHighlighted ? `${commodityLabel(crop)} highlighted on map` : commodityLabel(crop)}
                  aria-label={`${commodityLabel(crop)}${active ? ", selected" : ""}`}
                  aria-pressed={active}
                >
                  <CropIcon crop={crop} className="crop-chip-symbol" />
                  <span>{commodityLabel(crop)}</span>
                  {active && <span aria-hidden="true">✓</span>}
                </button>
              )
            })}
          </div>
        </div>

        {/* Health Score Slider */}
        <div className="filter-group">
          <div className="filter-label-row">
            <label className="filter-label">Min Health Score</label>
            <strong className="filter-val-badge">{filters.healthMin} – 100</strong>
          </div>
          <input
            type="range"
            min={40}
            max={95}
            step={5}
            value={filters.healthMin}
            onChange={(event) => setFilters((previous) => ({ ...previous, healthMin: Number(event.target.value) }))}
            aria-label="Minimum health score"
            className="interactive-slider"
          />
          <div className="slider-ticks">
            <span>Critical (40)</span>
            <span>Fair (60)</span>
            <span>Good (75)</span>
            <span>Strong (90+)</span>
          </div>
        </div>

        {/* Border Distance Slider */}
        <div className="filter-group">
          <div className="filter-label-row">
            <label className="filter-label">Border Proximity Radius</label>
            <strong className="filter-val-badge">{filters.maxDistance} km</strong>
          </div>
          <input
            type="range"
            min={20}
            max={200}
            step={10}
            value={filters.maxDistance}
            onChange={(event) => setFilters((previous) => ({ ...previous, maxDistance: Number(event.target.value) }))}
            aria-label="Maximum distance from the Chhattisgarh border for neighboring-state organizations"
            className="interactive-slider"
          />
        </div>

        {/* Verified Only Toggle */}
        <div className="verified-toggle">
          <div className="verified-toggle__label">
            <span className="verified-check">
              <Icon name="check" size={13} />
            </span>
            <span>
              <strong>Government-Verified only</strong>
              <small>Display vetted official registry records</small>
            </span>
          </div>
          <Toggle
            on={filters.verifiedOnly}
            onClick={() => setFilters((f) => ({ ...f, verifiedOnly: !f.verifiedOnly }))}
          />
        </div>

        {/* More filters dropdown (Lifecycle, Availability) */}
        <button
          className="more-filters-btn"
          type="button"
          onClick={() => setShowMoreFilters((v) => !v)}
        >
          <Icon name={showMoreFilters ? "minus" : "plus"} size={14} />
          <span>{showMoreFilters ? "Hide extra filters" : "More filters"}</span>
          <em>Facility, Contract, Agency & Lifecycle</em>
        </button>

        {showMoreFilters && (
          <div className="extra-filters-dropdown">
            <div className="filter-group">
              <label className="filter-label">Lifecycle Stage</label>
              <select
                value={filters.lifecycle}
                onChange={(e) => setFilters((f) => ({ ...f, lifecycle: e.target.value }))}
                className="filter-input-select"
              >
                <option value="all">All Stages</option>
                <option value="New">New</option>
                <option value="Growing">Growing</option>
                <option value="Active">Active</option>
                <option value="Established">Established</option>
              </select>
            </div>

            <div className="filter-group">
              <label className="filter-label">Harvest / Demand Availability</label>
              <select
                value={filters.availability}
                onChange={(e) => setFilters((f) => ({ ...f, availability: e.target.value }))}
                className="filter-input-select"
              >
                <option value="all">All Availability States</option>
                <option value="Available">Available Now</option>
                <option value="Seasonal">Seasonal Supply</option>
                <option value="Pre-season">Pre-season Booking</option>
                <option value="At capacity">At Capacity</option>
              </select>
            </div>

            {/* Processing Facility */}
            <div className="filter-group">
              <label className="filter-label">Processing Facility</label>
              <select
                value={filters.processingFacility || "all"}
                onChange={(e) => setFilters((f) => ({ ...f, processingFacility: e.target.value as any }))}
                className="filter-input-select"
              >
                <option value="all">All (Facility Any)</option>
                <option value="yes">🏭 Has Processing Facility (Yes)</option>
                <option value="no">❌ No Processing Facility (No)</option>
              </select>
            </div>

            {/* Pilot / Contract Farming */}
            <div className="filter-group">
              <label className="filter-label">Pilot / Contract Farming</label>
              <select
                value={filters.willingContractFarming || "all"}
                onChange={(e) => setFilters((f) => ({ ...f, willingContractFarming: e.target.value as any }))}
                className="filter-input-select"
              >
                <option value="all">All (Willingness Any)</option>
                <option value="yes">🤝 Willing for Pilot / Contract (Yes)</option>
                <option value="no">⛔ Not Willing (No)</option>
              </select>
            </div>

            {/* Promoting Agency */}
            <div className="filter-group">
              <label className="filter-label">Promoting Agency</label>
              <select
                value={filters.promotingAgency || "all"}
                onChange={(e) => setFilters((f) => ({ ...f, promotingAgency: e.target.value }))}
                className="filter-input-select"
              >
                <option value="all">All Promoting Agencies</option>
                {PROMOTING_AGENCIES.map((agency) => (
                  <option key={agency} value={agency}>
                    {agency}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>

      {/* Entity Directory Results */}
      {sortedVisibleMarkers.length > 0 && (
        <div style={{ marginTop: "12px", borderTop: "1px solid var(--border)", paddingTop: "12px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
            <label className="filter-label" style={{ margin: 0 }}>
              Entities ({sortedVisibleMarkers.length})
            </label>
            <span style={{ fontSize: "11px", color: "var(--slate-500)" }}>Click to focus map</span>
          </div>
          <div style={{ maxHeight: "200px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "6px" }}>
            {sortedVisibleMarkers.slice(0, 30).map((m) => (
              <div
                key={m.id}
                onClick={() => onSelectMarker?.(m.id)}
                style={{
                  padding: "7px 10px",
                  borderRadius: "7px",
                  background: m.id === selectedId ? "#f0fdf4" : "#ffffff",
                  border: m.id === selectedId ? "1.5px solid var(--primary)" : "1px solid var(--border)",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  transition: "all 0.15s ease",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "7px", overflow: "hidden" }}>
                  <span
                    style={{
                      width: "20px",
                      height: "20px",
                      borderRadius: "5px",
                      background: m.type === "fpo" ? "#1b6b3a" : "#e8710a",
                      color: "white",
                      display: "grid",
                      placeItems: "center",
                      fontSize: "9px",
                      fontWeight: 800,
                      flexShrink: 0,
                    }}
                  >
                    {m.type === "fpo" ? "F" : "A"}
                  </span>
                  <div style={{ overflow: "hidden" }}>
                    <div
                      style={{
                        fontSize: "11px",
                        fontWeight: 700,
                        color: "var(--text)",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {m.name}
                    </div>
                    <div style={{ fontSize: "9.5px", color: "var(--slate-500)" }}>
                      📍 {m.district} · {m.crops.slice(0, 2).join(", ")}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

    </aside>
  )
}

interface AppliedFiltersProps {
  filters: AppFilters
  searchQuery: string
  setSearchQuery?: (query: string) => void
  setFilters: React.Dispatch<React.SetStateAction<AppFilters>>
  onReset: () => void
  highlightedCommodity?: string | null
  onHighlightCommodity?: (commodity: string | null) => void
}

function AppliedFilters({
  filters,
  searchQuery,
  setSearchQuery,
  setFilters,
  onReset,
  highlightedCommodity,
  onHighlightCommodity,
}: AppliedFiltersProps) {
  const items: { key: string; label: string; remove: () => void; crop?: string }[] = []
  const add = (key: string, label: string, remove: () => void) => items.push({ key, label, remove })
  if (filters.type !== "all") {
    add("type", `Type: ${filters.type === "fpo" ? "FPO" : "APU"}`, () => setFilters((f) => ({ ...f, type: "all" })))
  }
  if (filters.state && filters.state !== "all") {
    add("state", `State: ${filters.state}`, () => setFilters((f) => ({ ...f, state: "all", district: "all", block: "all", tehsil: "all", division: "all" })))
  }
  if (filters.division && filters.division !== "all") add("division", `Division: ${filters.division}`, () => setFilters((f) => ({ ...f, division: "all" })))
  if (filters.district !== "all") add("district", `District: ${filters.district}`, () => setFilters((f) => ({ ...f, district: "all", block: "all", tehsil: "all", division: "all" })))
  if (filters.block && filters.block !== "all") add("block", `Block: ${filters.block}`, () => setFilters((f) => ({ ...f, block: "all" })))
  if (filters.tehsil && filters.tehsil !== "all") add("tehsil", `Tehsil: ${filters.tehsil}`, () => setFilters((f) => ({ ...f, tehsil: "all" })))
  if (filters.processingFacility && filters.processingFacility !== "all") {
    add("facility", `Facility: ${filters.processingFacility === "yes" ? "With Processing" : "No Facility"}`, () => setFilters((f) => ({ ...f, processingFacility: "all" })))
  }
  if (filters.willingContractFarming && filters.willingContractFarming !== "all") {
    add("contract", `Contract: ${filters.willingContractFarming === "yes" ? "Willing" : "Not Willing"}`, () => setFilters((f) => ({ ...f, willingContractFarming: "all" })))
  }
  if (filters.promotingAgency && filters.promotingAgency !== "all") {
    add("agency", `Agency: ${filters.promotingAgency}`, () => setFilters((f) => ({ ...f, promotingAgency: "all" })))
  }
  if (filters.dataSource && filters.dataSource !== "all") {
    add("source", `Source: ${filters.dataSource === "master" ? "Cleaned master" : filters.dataSource === "official" ? "Official" : "Sample"}`, () => setFilters((f) => ({ ...f, dataSource: "all" })))
  }
  if (filters.lifecycle !== "all") add("lifecycle", `Stage: ${filters.lifecycle}`, () => setFilters((f) => ({ ...f, lifecycle: "all" })))
  if (filters.availability !== "all") add("availability", `Availability: ${filters.availability}`, () => setFilters((f) => ({ ...f, availability: "all" })))
  filters.crops.forEach((crop) => {
    items.push({
      key: `crop-${crop}`,
      label: crop,
      crop,
      remove: () => setFilters((f) => ({ ...f, crops: f.crops.filter((item) => item !== crop) })),
    })
  })
  if (highlightedCommodity && !filters.crops.some((crop) => crop.toLocaleLowerCase() === highlightedCommodity.toLocaleLowerCase())) {
    items.push({
      key: `highlight-crop-${highlightedCommodity}`,
      label: `Highlighted: ${highlightedCommodity}`,
      crop: highlightedCommodity,
      remove: () => onHighlightCommodity?.(null),
    })
  }
  if (filters.verifiedOnly) add("verified", "Verified only", () => setFilters((f) => ({ ...f, verifiedOnly: false })))
  if (searchQuery.trim()) add("search", `Search: “${searchQuery}”`, () => setSearchQuery?.(""))

  if (items.length === 0) return null

  return (
    <section className="applied-filters-panel" aria-label="Applied filters">
      <div className="applied-filters-heading">
        <span><Icon name="filter" size={13} /> Applied filters</span>
        <span className="applied-filters-count">{items.length}</span>
      </div>
      <div className="applied-filters-list">
        {items.map((item) => (
          <span key={item.key} className={`active-filter-chip ${item.crop ? "active-filter-chip--crop" : ""}`}>
            {item.crop && <CropIcon crop={item.crop} size={13} />}
            {item.crop ? `Crop: ${item.label}` : item.label}
            <button type="button" onClick={item.remove} aria-label={`Remove ${item.label} filter`} title={`Remove ${item.label}`}>
              ×
            </button>
          </span>
        ))}
      </div>
      <button className="applied-filters-clear" type="button" onClick={onReset}>
        Clear all filters
      </button>
    </section>
  )
}
