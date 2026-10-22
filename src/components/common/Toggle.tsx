interface ToggleProps {
  on?: boolean
  onClick?: () => void
  ariaLabel?: string
}

export default function Toggle({
  on = false,
  onClick,
  ariaLabel = "Toggle switch",
}: ToggleProps) {
  return (
    <button
      role="switch"
      aria-label={ariaLabel}
      aria-checked={on}
      className={`toggle ${on ? "toggle--on" : ""}`}
      onClick={onClick}
    >
      <span />
    </button>
  )
}
