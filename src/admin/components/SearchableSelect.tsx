// ── Searchable Select Component ──────────────────────────────────────
// Searchable dropdown with keyboard support, clear action, and custom value entry.

import { useState, useRef, useEffect, useMemo } from "react"
import Icon from "../../components/common/Icon"

interface SearchableSelectProps {
  label?: string
  value: string
  options: string[]
  placeholder?: string
  searchPlaceholder?: string
  onChange: (value: string) => void
  allowCustom?: boolean
  required?: boolean
  hint?: string
  error?: string
  disabled?: boolean
  className?: string
}

export default function SearchableSelect({
  label,
  value,
  options,
  placeholder = "Select an option...",
  searchPlaceholder = "Type to search...",
  onChange,
  allowCustom = false,
  required = false,
  hint,
  error,
  disabled = false,
  className = "",
}: SearchableSelectProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [search, setSearch] = useState("")
  const containerRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  // Close when clicking outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  // Auto-focus search input when opened
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 50)
    } else {
      setSearch("")
    }
  }, [isOpen])

  // Filtered options
  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return options
    return options.filter((opt) => opt.toLowerCase().includes(q))
  }, [options, search])

  const exactMatchExists = useMemo(() => {
    const q = search.trim().toLowerCase()
    return options.some((opt) => opt.toLowerCase() === q)
  }, [options, search])

  const handleSelect = (val: string) => {
    onChange(val)
    setIsOpen(false)
  }

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation()
    onChange("")
  }

  return (
    <div className={`admin-field searchable-select-field ${className}`} ref={containerRef}>
      {label && (
        <label className="admin-field__label">
          {label} {required && <span className="admin-field__required">*</span>}
        </label>
      )}

      <div
        className={`searchable-select-trigger ${isOpen ? "searchable-select-trigger--open" : ""} ${
          error ? "searchable-select-trigger--error" : ""
        } ${disabled ? "searchable-select-trigger--disabled" : ""}`}
        onClick={() => !disabled && setIsOpen(!isOpen)}
        tabIndex={disabled ? -1 : 0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
            e.preventDefault()
            if (!disabled) setIsOpen(true)
          } else if (e.key === "Escape") {
            setIsOpen(false)
          }
        }}
      >
        <div className="searchable-select-value">
          {value ? (
            <span className="searchable-select-text">{value}</span>
          ) : (
            <span className="searchable-select-placeholder">{placeholder}</span>
          )}
        </div>

        <div className="searchable-select-actions">
          {value && !disabled && (
            <button
              type="button"
              className="searchable-select-clear"
              onClick={handleClear}
              title="Clear selection"
            >
              ✕
            </button>
          )}
          <span className="searchable-select-chevron">▾</span>
        </div>
      </div>

      {isOpen && (
        <div className="searchable-select-popover">
          <div className="searchable-select-search-wrap">
            <Icon name="search" size={13} />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={searchPlaceholder}
              className="searchable-select-search-input"
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setIsOpen(false)
                } else if (e.key === "Enter") {
                  e.preventDefault()
                  if (filteredOptions.length > 0) {
                    handleSelect(filteredOptions[0])
                  } else if (allowCustom && search.trim()) {
                    handleSelect(search.trim())
                  }
                }
              }}
            />
            {search && (
              <button
                type="button"
                className="searchable-select-search-clear"
                onClick={() => setSearch("")}
              >
                ✕
              </button>
            )}
          </div>

          <div className="searchable-select-options-list">
            {filteredOptions.length === 0 ? (
              <div className="searchable-select-empty">
                {allowCustom && search.trim() ? (
                  <button
                    type="button"
                    className="searchable-select-add-custom-btn"
                    onClick={() => handleSelect(search.trim())}
                  >
                    <span>➕ Use custom: </span>
                    <strong>"{search.trim()}"</strong>
                  </button>
                ) : (
                  <span>No matching options found</span>
                )}
              </div>
            ) : (
              <>
                {filteredOptions.map((opt) => {
                  const isSelected = opt === value
                  return (
                    <div
                      key={opt}
                      className={`searchable-select-option ${
                        isSelected ? "searchable-select-option--selected" : ""
                      }`}
                      onClick={() => handleSelect(opt)}
                    >
                      <span>{opt}</span>
                      {isSelected && <span className="searchable-select-check">✓</span>}
                    </div>
                  )
                })}

                {allowCustom && search.trim() && !exactMatchExists && (
                  <button
                    type="button"
                    className="searchable-select-add-custom-btn"
                    onClick={() => handleSelect(search.trim())}
                  >
                    <span>➕ Add custom: </span>
                    <strong>"{search.trim()}"</strong>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {error && <span className="admin-field__error">{error}</span>}
      {hint && !error && <small className="admin-field__hint">{hint}</small>}
    </div>
  )
}
