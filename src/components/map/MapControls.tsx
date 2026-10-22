import { useState } from "react"
import Button from "../common/Button"
import Toggle from "../common/Toggle"

interface MapControlsProps {
  onZoomIn?: () => void
  onZoomOut?: () => void
  onLocateMe?: () => void
  onFullscreen?: () => void
}

const defaultLayers = [
  "District boundaries",
  "Mandis / e-NAM",
  "Warehouses & cold storage",
  "Roads & rail",
  "Crop production",
  "Bottleneck heatmap",
]

export default function MapControls({
  onZoomIn,
  onZoomOut,
  onLocateMe,
  onFullscreen,
}: MapControlsProps) {
  const [layersOpen, setLayersOpen] = useState(false)
  const [activeLayers, setActiveLayers] = useState<Record<string, boolean>>({
    "District boundaries": true,
    "Mandis / e-NAM": true,
    "Warehouses & cold storage": true,
    "Roads & rail": true,
    "Crop production": false,
    "Bottleneck heatmap": false,
  })

  const toggleLayer = (layerName: string) => {
    setActiveLayers((prev) => ({
      ...prev,
      [layerName]: !prev[layerName],
    }))
  }

  const enabledCount = Object.values(activeLayers).filter(Boolean).length

  return (
    <>
      <div className="layer-wrap">
        <Button
          kind="secondary"
          icon="layers"
          onClick={() => setLayersOpen(!layersOpen)}
        >
          Layers <span className="count">{enabledCount}</span>
        </Button>
        {layersOpen && (
          <div className="layer-popover">
            <strong>Map layers</strong>
            {defaultLayers.map((layer) => (
              <div key={layer}>
                <span>{layer}</span>
                <Toggle
                  on={!!activeLayers[layer]}
                  onClick={() => toggleLayer(layer)}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="zoom-controls">
        <Button kind="icon" icon="plus" title="Zoom in" onClick={onZoomIn} />
        <Button kind="icon" icon="minus" title="Zoom out" onClick={onZoomOut} />
      </div>

      <div className="map-actions">
        <Button kind="secondary" icon="location" onClick={onLocateMe}>
          Locate me
        </Button>
        <Button kind="icon" icon="expand" title="Fullscreen" onClick={onFullscreen} />
      </div>
    </>
  )
}
