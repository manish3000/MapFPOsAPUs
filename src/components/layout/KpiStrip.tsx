import Icon from "../common/Icon"

interface KpiStripProps {
  borderMode: boolean
  onToggleBorderMode: (enabled: boolean) => void
  totalShowing?: number
  totalCount?: number
}

export default function KpiStrip({
  borderMode,
  onToggleBorderMode,
  totalShowing = 364,
  totalCount = 519,
}: KpiStripProps) {
  return (
    <section className="kpi-strip">
      <div className="scope-mode">
        <button
          className={!borderMode ? "active" : ""}
          onClick={() => onToggleBorderMode(false)}
          type="button"
        >
          Chhattisgarh
        </button>
        <button
          className={borderMode ? "active" : ""}
          onClick={() => onToggleBorderMode(true)}
          type="button"
        >
          With border districts
        </button>
      </div>

      <div className="kpi-group">
        <span className="kpi-symbol kpi-symbol--fpo">
          <Icon name="leaf" size={13} />
        </span>
        <p>
          <small>Chhattisgarh</small>
          <strong>
            328 <em>FPOs</em>
          </strong>
        </p>
        <i />
        <p>
          <strong>
            74 <em>APUs</em>
          </strong>
        </p>
      </div>

      <div className="kpi-group kpi-group--border">
        <span className="kpi-symbol kpi-symbol--border">
          <Icon name="building" size={13} />
        </span>
        <p>
          <small>Border districts</small>
          <strong>
            86 <em>FPOs</em>
          </strong>
        </p>
        <i />
        <p>
          <strong>
            31 <em>APUs</em>
          </strong>
        </p>
      </div>

      <div className="members-kpi">
        <small>Total members</small>
        <strong>1.82 lakh</strong>
      </div>

      <div className="showing">
        <span className="live-dot" /> Showing <strong>{totalShowing}</strong> of {totalCount}{" "}
        organizations
      </div>
    </section>
  )
}
