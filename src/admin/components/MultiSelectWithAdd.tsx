// ── Multi-Select with "Add Another" Component ────────────────────────
// Tag-based multi-selector with instant chip toggling, search filter,
// and "+ Add another" custom entry creation with autocomplete memory.

import { useState, useRef, useMemo } from "react"
import Icon from "../../components/common/Icon"
import CropIcon from "../../components/common/CropIcon"

interface MultiSelectWithAddProps {
  label?: string
  selected: string[]
  options: string[]
  onChange: (items: string[]) => void
  placeholder?: string
  addPromptText?: string
  required?: boolean
  hint?: string
  error?: string
  previousSuggestions?: string[]
  className?: string
}

export default function MultiSelectWithAdd({
  label,
  selected = [],
  options,
  onChange,
  placeholder = "Select or type to add...",
  addPromptText = "Add another item...",
  required = false,
  hint,
  error,
  previousSuggestions = [],
  className = "",
}: MultiSelectWithAddProps) {
  const [customInput, setCustomInput] = useState("")
  const [showInput, setShowInput] = useState(false)
  const [searchFilter, setSearchFilter] = useState("")
  const inputRef = useRef<HTMLInputElement>(null)

  // Combined pool of available options + previous suggestions
  const allAvailableOptions = useMemo(() => {
    const set = new Set([...options, ...previousSuggestions])
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [options, previousSuggestions])

  // Filter options not yet selected
  const unselectedOptions = useMemo(() => {
    const selectedSet = new Set(selected.map((s) => s.toLowerCase()))
    return allAvailableOptions.filter((opt) => !selectedSet.has(opt.toLowerCase()))
  }, [allAvailableOptions, selected])

  // Matching options for search/autocomplete
  const matchingSuggestions = useMemo(() => {
    const q = customInput.trim().toLowerCase()
    if (!q) return []
    return unselectedOptions.filter((opt) => opt.toLowerCase().includes(q)).slice(0, 8)
  }, [unselectedOptions, customInput])

  // Add an item
  const addItem = (item: string) => {
    const trimmed = item.trim()
    if (!trimmed) return
    const exists = selected.some((s) => s.toLowerCase() === trimmed.toLowerCase())
    if (!exists) {
      onChange([...selected, trimmed])
    }
    setCustomInput("")
  }

  // Remove an item
  const removeItem = (item: string) => {
    onChange(selected.filter((s) => s !== item))
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault()
      if (matchingSuggestions.length > 0) {
        addItem(matchingSuggestions[0])
      } else if (customInput.trim()) {
        addItem(customInput)
      }
    } else if (e.key === "Escape") {
      setShowInput(false)
      setCustomInput("")
    }
  }

  return (
    <div className={`admin-field multi-select-add-field ${className}`}>
      {label && (
        <div className="multi-select-add-header">
          <label className="admin-field__label">
            {label} {required && <span className="admin-field__required">*</span>}
          </label>
          {selected.length > 0 && (
            <div className="multi-select-header-actions">
              <span className="multi-select-count">{selected.length} selected</span>
              <button
                type="button"
                className="multi-select-clear-all"
                onClick={() => onChange([])}
              >
                Clear all
              </button>
            </div>
          )}
        </div>
      )}

      {/* Selected Tags Area */}
      <div className={`multi-select-tags-box ${error ? "multi-select-tags-box--error" : ""}`}>
        {selected.length === 0 ? (
          <span className="multi-select-empty-hint">{placeholder}</span>
        ) : (
          selected.map((item) => (
            <span key={item} className="multi-select-tag" title={item}>
              <CropIcon crop={item} className="multi-select-crop-icon" />
              <span className="multi-select-tag-text">{item}</span>
              <button
                type="button"
                className="multi-select-tag-remove"
                onClick={() => removeItem(item)}
                title={`Remove ${item}`}
              >
                ✕
              </button>
            </span>
          ))
        )}

        {/* "+ Add Another" Inline Button / Input Trigger */}
        {!showInput ? (
          <button
            type="button"
            className="multi-select-add-trigger-btn"
            onClick={() => {
              setShowInput(true)
              setTimeout(() => inputRef.current?.focus(), 50)
            }}
          >
            <span>➕ Add another</span>
          </button>
        ) : (
          <div className="multi-select-inline-input-wrap">
            <input
              ref={inputRef}
              type="text"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={addPromptText}
              className="multi-select-inline-input"
            />
            {customInput.trim() && (
              <button
                type="button"
                className="multi-select-inline-confirm-btn"
                onClick={() => addItem(customInput)}
                title="Add item"
              >
                Add
              </button>
            )}
            <button
              type="button"
              className="multi-select-inline-cancel-btn"
              onClick={() => {
                setShowInput(false)
                setCustomInput("")
              }}
              title="Cancel"
            >
              ✕
            </button>

            {/* Autocomplete Dropdown for custom input */}
            {matchingSuggestions.length > 0 && (
              <div className="multi-select-autocomplete-popover">
                <div className="multi-select-popover-title">
                  <small>Previous & standard matches:</small>
                </div>
                {matchingSuggestions.map((sug) => (
                  <button
                    type="button"
                    key={sug}
                    className="multi-select-autocomplete-item"
                    onClick={() => addItem(sug)}
                    title={sug}
                  >
                    <span className="multi-select-crop-suggestion"><CropIcon crop={sug} />{sug}</span>
                    <span className="multi-select-add-icon">➕</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Quick-Pick Popular Chips */}
      <div className="multi-select-quick-picks">
        <span className="multi-select-quick-label">Popular Suggestions:</span>
        <div className="multi-select-chips-scroller">
          {unselectedOptions.slice(0, 10).map((opt) => (
            <button
              key={opt}
              type="button"
              className="multi-select-chip-btn"
              onClick={() => addItem(opt)}
              title={opt}
            >
              <span className="multi-select-crop-suggestion"><CropIcon crop={opt} />+ {opt}</span>
            </button>
          ))}
        </div>
      </div>

      {error && <span className="admin-field__error">{error}</span>}
      {hint && !error && <small className="admin-field__hint">{hint}</small>}
    </div>
  )
}
