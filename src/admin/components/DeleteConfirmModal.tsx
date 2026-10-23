// ── Delete Confirmation Modal Component ─────────────────────────────
// Displays a strict confirmation dialog before individual or bulk deletion.

interface DeleteConfirmModalProps {
  isOpen: boolean
  onClose: () => void
  onConfirm: () => void
  title?: string
  entityType?: "FPO" | "APU" | "records"
  names?: string[]
  count?: number
  loading?: boolean
}

export default function DeleteConfirmModal({
  isOpen,
  onClose,
  onConfirm,
  title = "Confirm Deletion",
  entityType = "records",
  names = [],
  count = 1,
  loading = false,
}: DeleteConfirmModalProps) {
  if (!isOpen) return null

  const isBulk = count > 1

  return (
    <div className="admin-modal-overlay">
      <div className="admin-modal admin-modal--danger">
        <div className="admin-modal-danger-icon">
          <span>⚠️</span>
        </div>

        <h3 className="admin-modal-title">{title}</h3>

        <div className="admin-modal-body">
          <p className="admin-modal-desc">
            {isBulk ? (
              <>
                You are about to permanently delete <strong>{count} {entityType}</strong>.
              </>
            ) : (
              <>
                Are you sure you want to permanently delete this {entityType}?
              </>
            )}
          </p>

          {names.length > 0 && (
            <div className="admin-modal-delete-list">
              <span className="admin-modal-delete-list-title">
                {isBulk ? "Selected entities to be deleted:" : "Entity:"}
              </span>
              <ul>
                {names.slice(0, 5).map((n, i) => (
                  <li key={i}>
                    <strong>{n}</strong>
                  </li>
                ))}
                {names.length > 5 && (
                  <li className="admin-modal-delete-more">
                    ...and {names.length - 5} more records
                  </li>
                )}
              </ul>
            </div>
          )}

          <div className="admin-modal-warning-box">
            <span>
              ⚡ This will remove the selected {entityType} from the database, interactive map, dashboard KPIs, filters, and smart matchmaker. This action <strong>cannot be undone</strong>.
            </span>
          </div>
        </div>

        <div className="admin-modal-actions">
          <button
            type="button"
            className="admin-btn admin-btn--ghost"
            onClick={onClose}
            disabled={loading}
          >
            Cancel
          </button>
          <button
            type="button"
            className="admin-btn admin-btn--danger"
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? "Deleting..." : isBulk ? `🗑️ Delete All ${count} Records` : "🗑️ Delete Record"}
          </button>
        </div>
      </div>
    </div>
  )
}
