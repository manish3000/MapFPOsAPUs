import Icon from "./Icon"

interface HelpModalProps {
  isOpen: boolean
  onClose: () => void
}

export default function HelpModal({ isOpen, onClose }: HelpModalProps) {
  if (!isOpen) return null

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="help-modal" onClick={(e) => e.stopPropagation()}>
        <div className="matching-modal__header">
          <div className="matching-modal__title-group">
            <div className="matching-modal__icon">
              <Icon name="help" size={20} />
            </div>
            <div>
              <h2>How to Use the CG FPO & APU Dashboard</h2>
              <p>Guide to exploring entities, finding buyers, and calculating transport corridors</p>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} title="Close">
            <Icon name="x" size={18} />
          </button>
        </div>

        <div className="help-grid">
          <div className="help-step-card">
            <div className="step-num">1</div>
            <h4>Explore Organizations on the Map</h4>
            <p>
              Green teardrop markers represent <strong>FPOs</strong> (Farmer Producer Organizations)
              and orange square markers represent <strong>APUs</strong> (Agro Processing Units).
              Click any marker on the map to view its detailed health score, production capacity,
              and crop profile.
            </p>
          </div>

          <div className="help-step-card">
            <div className="step-num">2</div>
            <h4>Filter by Division, District & Commodity</h4>
            <p>
              Use the sidebar to explore across all <strong>5 Administrative Divisions</strong> and <strong>33 Districts</strong>.
              Selecting any district automatically highlights its official boundary and zooms into its territory.
            </p>
          </div>

          <div className="help-step-card">
            <div className="step-num">3</div>
            <h4>FPO ↔ APU Smart Matching</h4>
            <p>
              Click <strong>&quot;Find Supplier&quot;</strong> in the topbar or open an entity&apos;s drawer to
              switch to the <strong>&quot;Partner Matches&quot;</strong> tab. The matchmaker compares crop
              types, production volumes, and proximity to calculate a 0–100% compatibility score.
            </p>
          </div>

          <div className="help-step-card">
            <div className="step-num">4</div>
            <h4>Distance Calculation & Route Mapping</h4>
            <p>
              Select any matching partner to display the exact Haversine road distance in kilometers,
              an interactive dashed connecting route polyline, and estimated transit hours.
            </p>
          </div>
        </div>

        <div className="help-footer">
          <button className="filter-btn filter-btn--primary" onClick={onClose}>
            Got it, Let&apos;s Explore!
          </button>
        </div>
      </div>
    </div>
  )
}
