import { useState } from "react"
import Button from "../common/Button"
import Icon from "../common/Icon"
import Toggle from "../common/Toggle"
import SelectField from "../common/SelectField"

interface FilterPanelProps {
  close?: () => void
  onReset?: () => void
  onApply?: () => void
}

export default function FilterPanel({
  close,
  onReset,
  onApply,
}: FilterPanelProps) {
  const [verified, setVerified] = useState(true)

  return (
    <aside className="filter-panel">
      <div className="panel-heading">
        <div>
          <p>Explore the network</p>
          <span>Sample data · Updated 12 Jun 2025</span>
        </div>
        {close && (
          <Button kind="icon" icon="x" onClick={close} title="Close filters" />
        )}
      </div>

      <div className="quick-find">
        <div className="quick-find__icon">
          <Icon name="spark" />
        </div>
        <div>
          <strong>Find a supplier</strong>
          <span>Crop, quantity, place — in 3 steps</span>
        </div>
        <Icon name="arrow" />
      </div>

      <div className="field-grid">
        <SelectField label="Region" value="Both regions" badge="New" />
        <SelectField label="District" value="All districts" />
        <SelectField label="Type" value="FPO & APU" />
        <SelectField label="Crop / product" value="All crops" />
        <SelectField label="Neighbouring state" value="All states" />
        <SelectField label="Lifecycle stage" value="All stages" />
      </div>

      <div className="range-block">
        <div className="range-label">
          <span>Health score</span>
          <strong>40 – 100</strong>
        </div>
        <div className="range">
          <i />
          <i />
        </div>
        <div className="range-scale">
          <span>Critical</span>
          <span>Strong</span>
        </div>
      </div>

      <div className="range-block compact">
        <div className="range-label">
          <span>Distance from CG border</span>
          <strong>50 km</strong>
        </div>
        <div className="range range--distance">
          <i />
        </div>
      </div>

      <div className="verify-row">
        <span>
          <Icon name="check" />
          <span>
            <strong>Verified only</strong>
            <small>Government-verified records</small>
          </span>
        </span>
        <Toggle on={verified} onClick={() => setVerified(!verified)} />
      </div>

      <button className="more-filters" type="button">
        <Icon name="plus" /> More filters{" "}
        <span>Facilities, sponsor, bottleneck</span>
      </button>

      <div className="filter-actions">
        <Button kind="ghost" onClick={onReset}>
          Reset
        </Button>
        <Button kind="primary" onClick={onApply}>
          Show 364 results
        </Button>
      </div>
    </aside>
  )
}
