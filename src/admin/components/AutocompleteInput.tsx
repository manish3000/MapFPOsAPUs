// ── Autocomplete Input Component ─────────────────────────────────────
// Input with live autocomplete suggestions from previously saved entries
// to prevent spelling inconsistencies and avoid duplicate re-typing.

import { useState, useRef, useEffect, useMemo } from "react"
import Icon from "../../components/common/Icon"

interface AutocompleteInputProps {
  label?: string
  value: string
  onChange: (value: string) => void
  suggestions: string[]
  placeholder?: string
  required?: boolean
  hint?: string
  error?: string
  type?: string
  disabled?: boolean
  className?: string
}

export default function AutocompleteInput({
  label,
  value,
  onChange,
  suggestions = [],
  placeholder = "",
  required = false,
  hint,
  error,
  type = "text",
  disabled = false,
  className = "",
}: AutocompleteInputProps) {
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  // Filter unique suggestions matching query
  const matches = useMemo(() => {
    const q = value.trim().toLowerCase()
    if (!q) return []
    const unique = Array.from(new Set(suggestions)).filter(Boolean)
    return unique
      .filter((s) => s.toLowerCase().includes(q) && s.toLowerCase() !== q)
      .slice(0, 6)
  }, [suggestions, value])

  // Close when clicked outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  const handleSelect = (sug: string) => {
    onChange(sug)
    setIsOpen(false)
  }

  return (
    <div className={`admin-field autocomplete-input-field ${className}`} ref={containerRef}>
      {label && (
        <div className="autocomplete-header">
          <label className="admin-field__label">
            {label} {required && <span className="admin-field__required">*</span>}
          </label>
          {matches.length > 0 && isOpen && (
            <span className="autocomplete-match-badge">
              💡 {matches.length} previous match{matches.length > 1 ? "es" : ""}
            </span>
          )}
        </div>
      )}

      <div className="autocomplete-input-wrap">
        <input
          type={type}
          value={value}
          onChange={(e) => {
            onChange(e.target.value)
            setIsOpen(true)
          }}
          onFocus={() => setIsOpen(true)}
          placeholder={placeholder}
          disabled={disabled}
          className={`admin-input ${error ? "admin-input--error" : ""}`}
        />

        {value && !disabled && (
          <button
            type="button"
            className="autocomplete-clear-btn"
            onClick={() => onChange("")}
            title="Clear text"
          >
            ✕
          </button>
        )}
      </div>

      {isOpen && matches.length > 0 && (
        <div className="autocomplete-popover">
          <div className="autocomplete-popover-head">
            <small>Click to reuse previously saved entry:</small>
          </div>
          {matches.map((match) => (
            <div
              key={match}
              className="autocomplete-option"
              onClick={() => handleSelect(match)}
            >
              <span className="autocomplete-option-text">{match}</span>
              <span className="autocomplete-reuse-tag">Reuse ↵</span>
            </div>
          ))}
        </div>
      )}

      {error && <span className="admin-field__error">{error}</span>}
      {hint && !error && <small className="admin-field__hint">{hint}</small>}
    </div>
  )
}
