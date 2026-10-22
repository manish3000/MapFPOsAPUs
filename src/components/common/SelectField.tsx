import Icon from "./Icon"

interface SelectFieldProps {
  label: string
  value: string
  badge?: string
  onClick?: () => void
}

export default function SelectField({
  label,
  value,
  badge,
  onClick,
}: SelectFieldProps) {
  return (
    <button className="select-field" onClick={onClick} type="button">
      <span>
        <small>{label}</small>
        <strong>{value}</strong>
      </span>
      {badge && <em>{badge}</em>}
      <Icon name="chevron" />
    </button>
  )
}
