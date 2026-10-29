import { useState, useMemo } from "react"
import Icon from "../common/Icon"
import type { MarkerItem } from "../../types"
import { findMatches } from "../../utils/matching"
import { formatKm } from "../../utils/distance"
import CropIcon from "../common/CropIcon"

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
  const [targetType, setTargetType] = useState<"all" | "fpo" | "apu">("all")
  const [selectedCrop, setSelectedCrop] = useState<string>("all")
  const [sortBy, setSortBy] = useState<"score" | "distance">("score")
  const [maxDistance, setMaxDistance] = useState<number>(300)

  const selectedEntity = useMemo(() => {
    return allMarkers.find((m) => m.id === selectedEntityId) || allMarkers[0]
  }, [allMarkers, selectedEntityId])

  // Compute matches for the selected entity
  const matches = useMemo(() => {
    if (!selectedEntity) return []
    let list = findMatches(selectedEntity, allMarkers, sortBy)

    // filter by target type if specified
    if (targetType !== "all") {
      list = list.filter((m) => m.marker.type === targetType)
    }

    // filter by crop
    if (selectedCrop !== "all") {
      list = list.filter((m) => m.marker.crops.includes(selectedCrop))
    }

    // filter by distance
    list = list.filter((m) => m.distanceKm <= maxDistance)

    return list
  }, [selectedEntity, allMarkers, targetType, selectedCrop, maxDistance, sortBy])

  if (!isOpen) return null

  const isFpo = selectedEntity.type === "fpo"

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="matching-modal" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="matching-modal__header">
          <div className="matching-modal__title-group">
            <div className="matching-modal__icon">
              <Icon name="spark" size={20} />
            </div>
            <div>
              <h2>FPO ↔ APU Smart Matchmaker</h2>
              <p>Find vetted agro-processing buyers and farm collectives across Chhattisgarh</p>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} title="Close">
            <Icon name="x" size={18} />
          </button>
        </div>

        {/* Primary Entity Selector Bar */}
        <div className="matching-modal__entity-bar">
          <div className="entity-select-field">
            <label>Select Base Organization:</label>
            <select
              value={selectedEntityId}
              onChange={(e) => setSelectedEntityId(Number(e.target.value))}
              className="entity-dropdown"
            >
              <optgroup label="Chhattisgarh FPOs (Suppliers)">
                {allMarkers
                  .filter((m) => m.type === "fpo")
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      🌾 {m.name} ({m.district}) - Crops: {m.crops.join(", ")}
                    </option>
                  ))}
              </optgroup>
              <optgroup label="Agro Processing Units (Buyers)">
                {allMarkers
                  .filter((m) => m.type === "apu")
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      🏭 {m.name} ({m.district}) - Demands: {m.crops.join(", ")}
                    </option>
                  ))}
              </optgroup>
            </select>
          </div>

          <div className="entity-stat-pill">
            <span className={`entity-type-badge entity-type-badge--${selectedEntity.type}`}>
              {selectedEntity.type.toUpperCase()}
            </span>
            <div className="entity-stat-info">
              <strong>{selectedEntity.name}</strong>
              <small>
                {selectedEntity.district}, {selectedEntity.state} ·{" "}
                {isFpo ? `Yield: ${selectedEntity.production} MT` : `Capacity: ${selectedEntity.capacity} MT`}
              </small>
            </div>
          </div>
        </div>

        {/* Filter Controls Row */}
        <div className="matching-modal__controls">
          <div className="control-group">
            <label>Commodity / Crop:</label>
            <select
              value={selectedCrop}
              onChange={(e) => setSelectedCrop(e.target.value)}
              className="filter-select-sm"
            >
              <option value="all">All Commodities</option>
              {Array.from(new Set(allMarkers.flatMap((m) => m.crops))).sort().map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div className="control-group">
            <label>Max Distance: <strong>{maxDistance} km</strong></label>
            <input
              type="range"
              min={20}
              max={350}
              step={10}
              value={maxDistance}
              onChange={(e) => setMaxDistance(Number(e.target.value))}
              className="distance-range-slider"
            />
          </div>

          <div className="control-group">
            <label>Sort By:</label>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as "score" | "distance")}
              className="filter-select-sm"
            >
              <option value="score">Highest Match Score</option>
              <option value="distance">Shortest Distance</option>
            </select>
          </div>

          <div className="matches-count-pill">
            Found <strong>{matches.length}</strong> matching {isFpo ? "APUs" : "FPOs"}
          </div>
        </div>

        {/* Matches Grid */}
        <div className="matching-modal__results">
          {matches.length === 0 ? (
            <div className="no-matches-placeholder">
              <Icon name="info" size={32} />
              <p>No matching partners within {maxDistance} km for selected crop.</p>
              <button
                className="filter-btn filter-btn--ghost"
                onClick={() => {
                  setSelectedCrop("all")
                  setMaxDistance(350)
                }}
              >
                Reset Distance & Crop Filters
              </button>
            </div>
          ) : (
            matches.map(({ marker: partner, score, distanceKm, sharedCrops }) => {
              const partnerIsFpo = partner.type === "fpo"
              return (
                <div key={partner.id} className="match-result-card">
                  <div className="match-result-card__top">
                    <div className="match-score-bubble" style={{
                      background: score >= 80 ? "#15803d" : score >= 65 ? "#1b6b3a" : "#d97706"
                    }}>
                      <strong>{score}%</strong>
                      <small>MATCH</small>
                    </div>

                    <div className="match-result-card__info">
                      <div className="match-card-tags">
                        <span className={`mini-badge mini-badge--${partner.type}`}>
                          {partner.type.toUpperCase()}
                        </span>
                        {partner.verified && (
                          <span className="mini-badge mini-badge--verified">✓ Verified</span>
                        )}
                        {partner.border && (
                          <span className="mini-badge mini-badge--border">Border Hub</span>
                        )}
                      </div>
                      <h3>{partner.name}</h3>
                      <p>
                        <Icon name="location" size={12} />
                        {partner.district}, {partner.state}
                        <span className="dot-sep">·</span>
                        <span className="dist-highlight">
                          <Icon name="ruler" size={11} /> {formatKm(distanceKm)} away
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="match-result-card__details">
                    <div className="shared-crops-row">
                      <span className="label">Shared Crops:</span>
                      <div className="crop-pills-list">
                        {sharedCrops.length > 0 ? (
                          sharedCrops.map((c) => (
                            <span key={c} className="crop-tag crop-tag--matched">
                              <CropIcon crop={c} size={13} />
                              ✓ {c}
                            </span>
                          ))
                        ) : (
                          <span className="crop-tag crop-tag--alt">Potential diversification</span>
                        )}
                      </div>
                    </div>

                    <div className="metrics-row">
                      <div>
                        <span>{partnerIsFpo ? "Farm Production" : "Processing Capacity"}</span>
                        <strong>
                          {partnerIsFpo ? `${partner.production} MT` : `${partner.capacity} MT/yr`}
                        </strong>
                      </div>
                      <div>
                        <span>Health Rating</span>
                        <strong style={{ color: "#16a34a" }}>{partner.score}/100</strong>
                      </div>
                      <div>
                        <span>Status</span>
                        <strong>{partner.availability}</strong>
                      </div>
                    </div>
                  </div>

                  <div className="match-result-card__footer">
                    <button
                      className="map-route-btn"
                      onClick={() => {
                        onConnect(selectedEntity, partner)
                        onClose()
                      }}
                    >
                      <Icon name="route" size={14} /> Map Supply Route ({formatKm(distanceKm)})
                    </button>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
