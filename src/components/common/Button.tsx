import React from "react"
import Icon from "./Icon"
import type { ButtonKind, IconName } from "../../types"

interface ButtonProps {
  children?: React.ReactNode
  kind?: ButtonKind
  icon?: IconName
  className?: string
  onClick?: () => void
  title?: string
}

export default function Button({
  children,
  kind = "secondary",
  icon,
  className = "",
  onClick,
  title,
}: ButtonProps) {
  return (
    <button
      title={title}
      className={`button button--${kind} ${className}`}
      onClick={onClick}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  )
}
