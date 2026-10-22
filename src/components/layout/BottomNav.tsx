import { useState } from "react"
import Icon from "../common/Icon"

type NavTab = "map" | "search" | "insights" | "menu"

interface BottomNavProps {
  onSearchClick?: () => void
  onInsightsClick?: () => void
  onMenuClick?: () => void
}

export default function BottomNav({
  onSearchClick,
  onInsightsClick,
  onMenuClick,
}: BottomNavProps) {
  const [activeTab, setActiveTab] = useState<NavTab>("map")

  return (
    <nav className="bottom-nav">
      <button
        className={activeTab === "map" ? "active" : ""}
        onClick={() => setActiveTab("map")}
        type="button"
      >
        <Icon name="map" />
        <span>Map</span>
      </button>

      <button
        className={activeTab === "search" ? "active" : ""}
        onClick={() => {
          setActiveTab("search")
          onSearchClick?.()
        }}
        type="button"
      >
        <Icon name="search" />
        <span>Search</span>
      </button>

      <button
        className={activeTab === "insights" ? "active" : ""}
        onClick={() => {
          setActiveTab("insights")
          onInsightsClick?.()
        }}
        type="button"
      >
        <Icon name="spark" />
        <span>Insights</span>
      </button>

      <button
        className={activeTab === "menu" ? "active" : ""}
        onClick={() => {
          setActiveTab("menu")
          onMenuClick?.()
        }}
        type="button"
      >
        <Icon name="layers" />
        <span>Menu</span>
      </button>
    </nav>
  )
}
