import Marker from "./Marker"
import { markers } from "../../data/markers"

interface MapArtProps {
  selectedId: number | null
  onSelect: (id: number) => void
}

export default function MapArt({ selectedId, onSelect }: MapArtProps) {
  return (
    <div className="map-art">
      <svg
        className="terrain"
        viewBox="0 0 1000 700"
        preserveAspectRatio="none"
        aria-label="Stylized map of Chhattisgarh and border districts"
      >
        <defs>
          <pattern
            id="grid"
            width="28"
            height="28"
            patternUnits="userSpaceOnUse"
          >
            <path d="M28 0H0v28" />
          </pattern>
          <filter id="shadow">
            <feDropShadow dx="0" dy="4" stdDeviation="5" floodOpacity=".15" />
          </filter>
        </defs>
        <rect width="1000" height="700" fill="url(#grid)" />
        <path
          className="road road--major"
          d="M110 520C280 470 330 360 485 345S700 210 920 180"
        />
        <path
          className="road"
          d="M60 230c180 40 240 150 385 170s290 10 490 170"
        />
        <path
          className="road"
          d="M310 40c-15 140 115 190 100 330S330 580 390 700"
        />
        <path
          className="river"
          d="M270 0c100 120 40 190 150 260s240 55 280 180 130 90 250 100"
        />
        <g className="border-districts">
          <path d="M320 54 445 25l95 58-19 92-98 20-104-55Z" />
          <path d="m540 83 133 28 53 98-81 59-124-93Z" />
          <path d="m673 209 112 41 39 103-105 58-91-78 17-65Z" />
          <path d="m719 411 112 30 42 129-125 64-84-75Z" />
          <path d="m248 511 55 116-87 61-127-74 18-100Z" />
          <path d="m201 314 77 35-30 162-141 3-35-106Z" />
        </g>
        <g className="cg-shape" filter="url(#shadow)">
          <path d="M423 130c40-13 93 4 98 45l-8 83c-3 30 33 43 51 66 20 25 10 58 45 74 45 21 78 56 75 104-3 50-48 70-54 122-4 35-42 48-70 25-38-32-77-45-119-64-34-16-73-40-76-81-3-37 23-66 0-100-27-39-75-49-87-94-10-38 25-66 38-97 17-40 59-68 107-83Z" />
          <path
            className="district-line"
            d="m315 215 104 65 94-22M278 310l124 42 108-24M365 404l116-50 101 35M365 504l132-51 117 27M441 585l56-132 110 95M402 352l17-72M481 354l16 99"
          />
        </g>
        <g className="map-labels">
          <text x="428" y="212">
            BILASPUR
          </text>
          <text x="471" y="322">
            RAIPUR
          </text>
          <text x="347" y="380">
            DURG
          </text>
          <text x="399" y="495">
            KANKER
          </text>
          <text x="475" y="570">
            BASTAR
          </text>
          <text x="600" y="300" className="state-label">
            ODISHA
          </text>
          <text x="177" y="459" className="state-label">
            MAHARASHTRA
          </text>
          <text x="663" y="534" className="state-label">
            ODISHA
          </text>
          <text x="370" y="95" className="state-label">
            MADHYA PRADESH
          </text>
        </g>
        <text
          className="state-name"
          x="455"
          y="420"
          transform="rotate(68 455 420)"
        >
          CHHATTISGARH
        </text>
        <g className="towns">
          <circle cx="485" cy="344" r="3" />
          <text x="493" y="340">
            Raipur
          </text>
          <circle cx="402" cy="352" r="3" />
          <text x="410" y="348">
            Durg
          </text>
          <circle cx="445" cy="241" r="3" />
          <text x="453" y="237">
            Bilaspur
          </text>
          <circle cx="480" cy="536" r="3" />
          <text x="488" y="532">
            Jagdalpur
          </text>
        </g>
      </svg>
      {markers.map((marker) => (
        <Marker
          key={marker.id}
          marker={marker}
          selected={selectedId === marker.id}
          onClick={() => onSelect(marker.id)}
        />
      ))}
      <button className="cluster" style={{ left: "48%", top: "39%" }} type="button">
        <strong>18</strong>
        <span>Raipur cluster</span>
      </button>
    </div>
  )
}
