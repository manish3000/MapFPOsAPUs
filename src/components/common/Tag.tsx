import React from "react"
import type { TagTone } from "../../types"

interface TagProps {
  children: React.ReactNode
  tone?: TagTone
  className?: string
}

export default function Tag({
  children,
  tone = "neutral",
  className = "",
}: TagProps) {
  return <span className={`tag tag--${tone} ${className}`.trim()}>{children}</span>
}
