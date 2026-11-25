import { useState, useMemo, useEffect } from "react"
import Icon from "../common/Icon"
import type { MarkerItem } from "../../types"
import type { MatchResult } from "../../types"
import { formatKm } from "../../utils/distance"
import CropIcon from "../common/CropIcon"
import { analyticsApi } from "../../lib/apiClient"
import { formatOrganizationLocation } from "../../utils/organizationLocation"
import { commodityBalances, findMatches } from "../../utils/matching"
import { commodityLabel, normalizeCommodity } from "../../utils/commodities"

interface MatchingModalProps {
  isOpen: boolean
  onClose: () => void
  allMarkers: MarkerItem[]
  onConnect: (source: MarkerItem, target: MarkerItem) => void
  initialSelectedId?: number | null
}

export default function MatchingModal({
  isOpen,
  onClose,
  allMarkers,
  onConnect,
  initialSelectedId,
}: MatchingModalProps) {
  const [selectedEntityId, setSelectedEntityId] = useState<number>(
    initialSelectedId || allMarkers[0]?.id || 1
  )
  const [selectedCrop, setSelectedCrop] = useState<string>("all")
  const [destinationSearch, setDestinationSearch] = useState("")
  const [hoveredDestination, setHoveredDestination] = useState<MarkerItem | null>(null)
  const [sortBy, setSortBy] = useState<"distance" | "capacity">("distance")
  const [maxDistance, setMaxDistance] = useState<number>(350)
  const [selectedDistrict, setSelectedDistrict] = useState("all")
  const [verification, setVerification] = useState<"all" | "verified" | "unverified">("all")
  const [organizationPickerOpen, setOrganizationPickerOpen] = useState(false)
  const [organizationQuery, setOrganizationQuery] = useState("")
  const [matches, setMatches] = useState<MatchResult[]>([])

  const selectedEntity = useMemo(() => {
    return allMarkers.find((m) => m.id === selectedEntityId) || allMarkers[0]
  }, [allMarkers, selectedEntityId])

  useEffect(() => {
    if (!isOpen || !selectedEntity?.apiId) { setMatches([]); return }
    let active = true
    const localMatches = () => findMatches(selectedEntity, allMarkers, "distance").filter((match) =>
      match.sharedCrops.length > 0
      && match.distanceKm <= maxDistance
      && (selectedCrop === "all" || match.sharedCrops.includes(normalizeCommodity(selectedCrop)))
      && (selectedDistrict === "all" || match.marker.district === selectedDistrict)
      && (verification === "all" || match.marker.verified === (verification === "verified")),
    )
    const rankMatches = (items: MatchResult[]) => {
      const coverage = (match: MatchResult) => {
        const balances = match.commodityBalances || []
        const comparable = balances.filter((balance) => balance.supplyKg !== null && balance.demandKg !== null)
        return comparable.length ? comparable.reduce((sum, balance) => sum + (balance.demandKg! > 0 ? Math.min(1, balance.supplyKg! / balance.demandKg!) : 0), 0) / comparable.length : 0
      }
      return items.sort((a, b) => sortBy === "capacity"
        ? coverage(b) - coverage(a) || a.distanceKm - b.distanceKm
        : a.distanceKm - b.distanceKm)
    }
    analyticsApi.matching({
      [selectedEntity.type === "fpo" ? "fpo_id" : "apu_id"]: selectedEntity.apiId,
      max_distance_km: maxDistance,
      crop: selectedCrop === "all" ? undefined : selectedCrop,
      district: selectedDistrict === "all" ? undefined : selectedDistrict,
      verified: verification === "all" ? undefined : verification === "verified",
      limit: 100,
    }).then(({ matches: records }) => {
      if (!active) return
      const mapped = records.flatMap((record) => {
        const marker = allMarkers.find((item) => item.apiId === record.id)
        if (!marker) return []
        const fpo = selectedEntity.type === "fpo" ? selectedEntity : marker
        const apu = selectedEntity.type === "apu" ? selectedEntity : marker
        return [{ marker, score: record.score, distanceKm: record.distance_km, sharedCrops: record.shared_crops, commodityBalances: commodityBalances(fpo, apu, record.shared_crops) }]
      })
      setMatches(rankMatches(mapped.length ? mapped : localMatches()))
    }).catch((error) => { if (active) { setMatches(rankMatches(localMatches())); console.error("Server matching request failed; showing registry-based candidates", error) } })
    return () => { active = false }
  }, [isOpen, selectedEntity, allMarkers, maxDistance, selectedCrop, selectedDistrict, verification, sortBy])

  const visibleMatches = useMemo(() => {
    const query = destinationSearch.trim().toLocaleLowerCase()
    if (!query) return matches
    return matches.filter(({ marker }) =>
      [marker.name, marker.type, marker.district, marker.state]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase()
        .includes(query)
    )
  }, [matches, destinationSearch])

  const filteredOrganizations = useMemo(() => {
    const query = organizationQuery.trim().toLocaleLowerCase()
    if (!query) return allMarkers
    return allMarkers.filter((organization) =>
      [organization.name, organization.district, organization.state, ...organization.crops]
        .join(" ")
        .toLocaleLowerCase()
        .includes(query)
    )
  }, [allMarkers, organizationQuery])

  if (!isOpen) return null

  if (!selectedEntity) return <div className="modal-backdrop" onClick={onClose}><div className="matching-modal" onClick={(event) => event.stopPropagation()}><div className="no-matches-placeholder"><p>No organizations are available to match.</p><button className="filter-btn filter-btn--ghost" onClick={onClose}>Close</button></div></div></div>

  const isFpo = selectedEntity.type === "fpo"
  const selectOrganization = (id: number) => {
    setSelectedEntityId(id)
    setSelectedCrop("all")
    setSelectedDistrict("all")
    setDestinationSearch("")
    setHoveredDestination(null)
    setOrganizationPickerOpen(false)
    setOrganizationQuery("")
  }
  const clearFilters = () => {
    setSelectedCrop("all")
    setMaxDistance(350)
    setSelectedDistrict("all")
    setVerification("all")
    setDestinationSearch("")
    setHoveredDestination(null)
    setSortBy("distance")
  }
  const districts = Array.from(new Set(allMarkers.filter((marker) => marker.type !== selectedEntity.type).map((marker) => marker.district))).sort()
  const activeFilters = [
    ...(selectedCrop !== "all" ? [{ label: `Crop: ${selectedCrop}`, clear: () => setSelectedCrop("all") }] : []),
    ...(maxDistance < 350 ? [{ label: `Within ${maxDistance} km`, clear: () => setMaxDistance(350) }] : []),
    ...(selectedDistrict !== "all" ? [{ label: `District: ${selectedDistrict}`, clear: () => setSelectedDistrict("all") }] : []),
    ...(verification !== "all" ? [{ label: verification === "verified" ? "Verified only" : "Unverified only", clear: () => setVerification("all") }] : []),
  ]

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="matching-modal" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="matching-modal__header">
          <button className="icon-btn" onClick={onClose} title="Close">
            <Icon name="x" size={18} />
          </button>
        </div>

        <div className="matcher-workspace">
          <aside className="matcher-filter-panel" aria-label="Organization and match filters">
            {/* Primary Entity Selector Bar */}
        <div className="matching-modal__entity-bar">
          <div className="entity-stat-pill matcher-direction-card">
            <div className="entity-stat-info">
              <span className="matcher-direction-label">MATCHING DIRECTION</span>
              <strong>
                {isFpo ? "FPO supplier" : "APU buyer"}
                <span className="matcher-direction-arrow" aria-hidden="true">→</span>
                {isFpo ? "APU buyer" : "FPO supplier"}
              </strong>
              <small>Crop fit and distance shape the score</small>
            </div>
          </div>
        </div>

        <div className="matcher-controls-heading"><div><h3>Find a partner</h3><p>Adjust crop, distance, and organization filters.</p></div></div>

        {/* Filter Controls Row */}
        <div className="matching-modal__controls">
          <div className="control-group">
            <label htmlFor="matcher-crop">Commodity / Crop:</label>
            <select
              id="matcher-crop"
              value={selectedCrop}
              onChange={(e) => setSelectedCrop(e.target.value)}
              className="filter-select-sm"
            >
              <option value="all">All Commodities</option>
              {Array.from(new Set(selectedEntity.crops.map(normalizeCommodity).filter(Boolean))).sort().map((c) => (
                <option key={c} value={c}>{commodityLabel(c)}</option>
              ))}
            </select>
          </div>

          <div className="control-group">
            <label htmlFor="matcher-distance">Max Distance: <strong>{maxDistance} km</strong></label>
            <input
              id="matcher-distance"
              type="range"
              min={0}
              max={350}
              step={5}
              value={maxDistance}
              onChange={(e) => setMaxDistance(Number(e.target.value))}
              className="distance-range-slider"
              aria-label="Maximum distance in kilometres"
            />
          </div>

          <div className="control-group">
            <label htmlFor="matcher-district">District:</label>
            <select id="matcher-district" value={selectedDistrict} onChange={(e) => setSelectedDistrict(e.target.value)} className="filter-select-sm">
              <option value="all">All districts</option>
              {districts.map((district) => <option key={district} value={district}>{district}</option>)}
            </select>
          </div>

          <div className="control-group">
            <label htmlFor="matcher-verification">Verification:</label>
            <select id="matcher-verification" value={verification} onChange={(e) => setVerification(e.target.value as "all" | "verified" | "unverified")} className="filter-select-sm">
              <option value="all">Any status</option>
              <option value="verified">Verified only</option>
              <option value="unverified">Unverified only</option>
            </select>
          </div>

          <div className="control-group">
            <label htmlFor="matcher-sort">Sort by:</label>
            <select
              id="matcher-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as "distance" | "capacity")}
              className="filter-select-sm"
            >
              <option value="distance">Shortest Distance</option>
              <option value="capacity">Best supply coverage</option>
            </select>
          </div>

          <div className="matcher-filter-actions">
            <button type="button" className="matcher-clear-filters" onClick={clearFilters}>Clear all filters</button>
          </div>
        </div>

        {activeFilters.length > 0 && <div className="matcher-active-filters" aria-label="Active filters">
          <span>Filters:</span>
          {activeFilters.map((filter) => <button type="button" className="matcher-filter-chip" key={filter.label} onClick={filter.clear} title={`Remove ${filter.label}`}>{filter.label}<span aria-hidden="true">{"\u00d7"}</span></button>)}
          <button type="button" className="matcher-clear-inline" onClick={clearFilters}>Clear all</button>
        </div>}

          </aside>

          <section className="matcher-results-panel" aria-label="Best-fit partners">

        <div className="matcher-list-title">
          <div className="matching-modal__icon"><Icon name="spark" size={18} /></div>
          <div>
            <h2>FPO–APU Matcher</h2>
            <p>Find vetted agro-processing buyers and farm collectives across Chhattisgarh</p>
          </div>
        </div>

        <div className="matcher-results-heading">
          <div className="matcher-location-preview" aria-live="polite">
            <div className="matcher-location-preview__point">
              <span>Start location</span>
              <div className="entity-select-field">
            <button
              type="button"
              className="entity-dropdown entity-dropdown__trigger"
              title={selectedEntity.name}
              aria-haspopup="listbox"
              aria-expanded={organizationPickerOpen}
              onClick={() => {
                setOrganizationPickerOpen((open) => !open)
                setOrganizationQuery("")
              }}
            >
              <span className="entity-dropdown__current">
                <span className={`entity-type-badge entity-type-badge--${selectedEntity.type}`}>{selectedEntity.type.toUpperCase()}</span>
                <span className="entity-dropdown__current-copy">
                  <strong>{selectedEntity.name}</strong>
                  <small>{formatOrganizationLocation(selectedEntity)} · {selectedEntity.crops.slice(0, 3).join(", ") || "No crops listed"}</small>
                </span>
              </span>
              <Icon name="chevron" size={16} />
            </button>
            {organizationPickerOpen && (
              <div className="organization-picker">
                <div className="organization-picker__search">
                  <Icon name="search" size={15} />
                  <input
                    autoFocus
                    type="search"
                    value={organizationQuery}
                    onChange={(event) => setOrganizationQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") setOrganizationPickerOpen(false)
                      if (event.key === "Enter" && filteredOrganizations[0]) {
                        selectOrganization(filteredOrganizations[0].id)
                      }
                    }}
                    placeholder="Search by organization, district, or crop"
                    aria-label="Search organizations"
                  />
                </div>
                <div className="organization-picker__options" role="listbox" aria-label="Organizations">
                  {(["fpo", "apu"] as const).map((type) => {
                    const group = filteredOrganizations.filter((organization) => organization.type === type)
                    if (!group.length) return null
                    return <div className="organization-picker__group" key={type}>
                      <span className="organization-picker__group-label">{type === "fpo" ? "FPOs · Suppliers" : "APUs · Processing units"} <span>{group.length}</span></span>
                      {group.map((organization) => (
                        <button
                          type="button"
                          role="option"
                          aria-selected={organization.id === selectedEntityId}
                          className={`organization-picker__option ${organization.id === selectedEntityId ? "is-selected" : ""}`}
                          title={organization.name}
                          key={organization.id}
                          onClick={() => {
                            selectOrganization(organization.id)
                          }}
                        >
                          <span className={`entity-type-badge entity-type-badge--${organization.type}`}>{organization.type.toUpperCase()}</span>
                          <span className="organization-picker__option-copy">
                            <strong>{organization.name}</strong>
                            <small>{formatOrganizationLocation(organization)} · {organization.crops.slice(0, 4).join(", ") || "No crops listed"}</small>
                          </span>
                          {organization.id === selectedEntityId && <span className="organization-picker__check" aria-hidden="true">✓</span>}
                        </button>
                      ))}
                    </div>
                  })}
                  {filteredOrganizations.length === 0 && <p className="organization-picker__empty">No organizations match that search.</p>}
                </div>
              </div>
            )}
          </div>
            </div>
            <span className="matcher-location-preview__arrow" aria-hidden="true">→</span>
            <div className="matcher-location-preview__point">
              <span>Destination</span>
              <input
                type="search"
                className="matcher-destination-search"
                value={hoveredDestination?.name ?? destinationSearch}
                onChange={(event) => {
                  setHoveredDestination(null)
                  setDestinationSearch(event.target.value)
                }}
                placeholder="Search FPO or APU"
                aria-label="Search destination FPOs and APUs"
              />
              <small>
                {hoveredDestination
                  ? `${hoveredDestination.type.toUpperCase()} · ${hoveredDestination.district}, ${hoveredDestination.state}`
                  : "Search destination organizations"}
              </small>
            </div>
          </div>
          <span className="matcher-result-count"><strong>{visibleMatches.length}</strong> {isFpo ? "APUs" : "FPOs"} found</span>
        </div>

        {/* Matches Grid */}
        <div className="matching-modal__results">
          {visibleMatches.length === 0 ? (
            <div className="no-matches-placeholder">
              <Icon name="info" size={32} />
              <h3>{destinationSearch ? "No destinations found" : "No matching organizations found"}</h3>
              <p>{destinationSearch ? "Try another organization name, district, or state." : `Try widening the distance or clearing filters to see more ${isFpo ? "APUs" : "FPOs"}.`}</p>
              <button type="button" className="filter-btn filter-btn--ghost" onClick={destinationSearch ? () => setDestinationSearch("") : clearFilters}>{destinationSearch ? "Clear search" : "Clear all filters"}</button>
            </div>
          ) : (
            visibleMatches.map(({ marker: partner, score, distanceKm, sharedCrops, commodityBalances: balances = [] }) => {
              const fpo = isFpo ? selectedEntity : partner
              const apu = isFpo ? partner : selectedEntity
              return (
                <div
                  key={partner.id}
                  className="match-result-card"
                  onMouseEnter={() => setHoveredDestination(partner)}
                  onMouseLeave={() => setHoveredDestination(null)}
                >
                  <div className="match-result-card__top">
                    <div className="match-score-bubble" style={{
                      background: score >= 80 ? "#15803d" : score >= 65 ? "#1b6b3a" : "#d97706"
                    }}>
                      <strong>{score}%</strong>
                      <small>MATCH</small>
                    </div>

                    <div className="match-result-card__info">
                      <div className="match-card-tags">
                        <span className="mini-badge mini-badge--fpo">FPO supplier</span>
                        <span className="mini-badge mini-badge--apu">APU buyer</span>
                        {fpo.verified && apu.verified && (
                          <span className="mini-badge mini-badge--verified">✓ Verified</span>
                        )}
                        {apu.border && (
                          <span className="mini-badge mini-badge--border">Border Hub</span>
                        )}
                      </div>
                      <h3>{partner.name}</h3>
                      <p>
                        <Icon name="location" size={12} />
                        FPO: {fpo.district} · APU: {apu.district}
                        <span className="dot-sep">·</span>
                        <span className="dist-highlight">
                          <Icon name="ruler" size={11} /> {formatKm(distanceKm)} direct
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="match-result-card__details">
                    <div className="shared-crops-row">
                      <span className="label">Matched commodities:</span>
                      <div className="crop-pills-list">
                        {sharedCrops.length > 0 ? (
                          sharedCrops.map((c) => (
                            <span key={c} className="crop-tag crop-tag--matched">
                              <CropIcon crop={c} size={13} />
                              ✓ {commodityLabel(c)}
                            </span>
                          ))
                        ) : (
                          <span className="crop-tag crop-tag--alt">Potential diversification</span>
                        )}
                      </div>
                    </div>

                    <div className="commodity-balance-list" aria-label="Commodity supply and demand in kilograms">
                      {balances.length ? balances.map((balance) => (
                        <div className="commodity-balance-row" key={balance.commodity}>
                          <strong>{commodityLabel(balance.commodity)}</strong>
                          <span>Supply: {balance.supplyKg == null ? <em>Missing</em> : `${balance.supplyKg.toLocaleString()} KG`}{balance.supplyStatus === "estimated" && <em> Estimated</em>}</span>
                          <span>Demand: {balance.demandKg == null ? <em>Missing</em> : `${balance.demandKg.toLocaleString()} KG`}{balance.demandStatus === "estimated" && <em> Estimated</em>}</span>
                          <span>Gap: {balance.gapKg == null ? <em>Unavailable</em> : `${Math.abs(balance.gapKg).toLocaleString()} KG ${balance.gapKg > 0 ? "shortage" : balance.gapKg < 0 ? "surplus" : "balanced"}`}</span>
                        </div>
                      )) : <div className="commodity-balance-row"><strong>Quantity status</strong><span>Supply: <em>Missing commodity quantity</em></span><span>Demand: <em>Missing commodity quantity</em></span><span>Gap: <em>Unavailable</em></span></div>}
                    </div>
                  </div>

                  <div className="match-result-card__footer">
                    <button
                      className="map-route-btn"
                      onClick={() => {
                        onConnect(fpo, apu)
                        onClose()
                      }}
                    >
                      <Icon name="route" size={14} /> Map road route
                    </button>
                  </div>
                </div>
              )
            })
          )}
        </div>
          </section>
        </div>
      </div>
    </div>
  )
}
