import Icon from "../common/Icon"
import Tag from "../common/Tag"

interface ActiveFiltersProps {
  onClearAll?: () => void
}

export default function ActiveFilters({ onClearAll }: ActiveFiltersProps) {
  return (
    <div className="active-filters">
      <span>
        <Icon name="filter" size={15} /> Active filters
      </span>
      <Tag tone="green">
        Verified <button type="button">×</button>
      </Tag>
      <Tag tone="green">
        Health 40–100 <button type="button">×</button>
      </Tag>
      <button className="clear" onClick={onClearAll} type="button">
        Clear all
      </button>
    </div>
  )
}
