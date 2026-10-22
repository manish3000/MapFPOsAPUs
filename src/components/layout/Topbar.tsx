import Icon from "../common/Icon"

interface TopbarProps {
  onFindSupplier?: () => void
  onInsights?: () => void
}

export default function Topbar({ onFindSupplier, onInsights }: TopbarProps) {
  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark">
          <Icon name="leaf" size={22} />
          <i />
        </div>
        <div>
          <strong>
            CG FPO <span>&</span> APU Map
          </strong>
          <small>छत्तीसगढ़ किसान उत्पादक संगठन</small>
        </div>
      </div>

      <div className="global-search">
        <Icon name="search" />
        <input
          aria-label="Search"
          placeholder="Search FPO, APU, crop, district or block"
        />
        <kbd>⌘ K</kbd>
      </div>

      <nav className="topnav">
        <button onClick={onFindSupplier} type="button">
          <Icon name="spark" /> Find supplier
        </button>
        <button onClick={onInsights} type="button">
          <Icon name="map" /> Insights
        </button>
        <button className="language" type="button">
          <Icon name="globe" /> हिंदी <Icon name="chevron" size={14} />
        </button>
        <button className="help-button" aria-label="Help" type="button">
          <Icon name="help" />
        </button>
        <button className="user" type="button">
          <span>AK</span>
          <span>
            <small>Public access</small>
            <strong>Viewer</strong>
          </span>
          <Icon name="chevron" size={14} />
        </button>
      </nav>
    </header>
  )
}
