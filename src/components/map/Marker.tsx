import Icon from "../common/Icon"
import type { MarkerItem } from "../../types"
import { commodityLabel } from "../../utils/commodities"

interface MarkerProps {
  marker: MarkerItem
  selected: boolean
  onClick: () => void
}

export default function Marker({ marker, selected, onClick }: MarkerProps) {
  return (
    <button
      type="button"
      aria-label={`${marker.name}, ${marker.type.toUpperCase()}`}
      className={`marker marker--${marker.type} ${
        marker.border ? "marker--border" : ""
      } ${selected ? "marker--selected" : ""}`}
      style={{ left: `${marker.x}%`, top: `${marker.y}%` }}
      onClick={onClick}
    >
      <Icon name={marker.type === "fpo" ? "leaf" : "factory"} size={15} />
      <span className="marker-tooltip">
        <strong>{marker.name}</strong>
        <small>{marker.crops.map(commodityLabel).join(", ")}</small>
        <em>{marker.score} · Strong</em>
      </span>
    </button>
  )
}
