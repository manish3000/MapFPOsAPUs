// ── Audit Logs Tab ──────────────────────────────────────────────────
import { useState, useMemo } from "react"
import { useAdminStore, clearAuditLogs, exportAuditLogsCSV } from "../adminStore"
import { useAuthStore } from "../authStore"
import { downloadCSV } from "../csvParser"

const PAGE_SIZE = 25

const ACTION_ICONS: Record<string, string> = {
  CREATE: "➕",
  UPDATE: "✏️",
  DELETE: "🗑️",
  BULK_IMPORT: "📤",
  VERIFY: "✅",
  EXPORT: "📥",
  LOGIN: "🔑",
  LOGIN_FAILED: "❌",
  LOGOUT: "🚪",
  PASSWORD_CHANGE: "🔄",
  PASSWORD_RESET_REQUEST: "📩",
  PASSWORD_RESET: "🔐",
  ROLE_CHANGE: "👥",
  ACCOUNT_LOCKED: "🔒",
  ACCOUNT_UNLOCKED: "🔓",
  OTP_SENT: "📱",
  OTP_VERIFIED: "✅",
  SESSION_EXPIRED: "⏳",
  FORCE_LOGOUT: "⛔",
  SETTINGS_CHANGE: "⚙️",
}

const ACTION_COLORS: Record<string, string> = {
  CREATE: "audit-action--create",
  UPDATE: "audit-action--update",
  DELETE: "audit-action--delete",
  BULK_IMPORT: "audit-action--import",
  VERIFY: "audit-action--verify",
  EXPORT: "audit-action--export",
  LOGIN: "audit-action--login",
  LOGIN_FAILED: "audit-action--delete",
  LOGOUT: "audit-action--settings",
  PASSWORD_CHANGE: "audit-action--update",
  ROLE_CHANGE: "audit-action--import",
  ACCOUNT_LOCKED: "audit-action--delete",
  ACCOUNT_UNLOCKED: "audit-action--verify",
  OTP_SENT: "audit-action--settings",
  OTP_VERIFIED: "audit-action--verify",
  SESSION_EXPIRED: "audit-action--settings",
  SETTINGS_CHANGE: "audit-action--settings",
}

export default function AuditLogs() {
  const { auditLogs: dataLogs } = useAdminStore()
  const auth = useAuthStore()
  const [logCategory, setLogCategory] = useState<"all" | "auth" | "data">("all")
  const [search, setSearch] = useState("")
  const [filterAction, setFilterAction] = useState("all")
  const [page, setPage] = useState(0)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [clearConfirm, setClearConfirm] = useState(false)

  // Unify audit log entries
  const allLogs = useMemo(() => {
    const formattedAuthLogs = (auth.auditLogs || []).map((l) => ({
      id: l.id,
      timestamp: l.timestamp,
      action: l.action,
      entityType: "Security / Auth",
      entityName: l.username,
      details: l.details,
      user: l.username,
      ip: l.ip,
      success: l.success,
      isAuth: true,
    }))

    const formattedDataLogs = dataLogs.map((l) => ({
      ...l,
      ip: "127.0.0.1",
      success: true,
      isAuth: false,
    }))

    if (logCategory === "auth") return formattedAuthLogs
    if (logCategory === "data") return formattedDataLogs

    // "all" - interleave and sort by timestamp descending
    return [...formattedAuthLogs, ...formattedDataLogs].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    )
  }, [dataLogs, auth.auditLogs, logCategory])

  const filtered = useMemo(() => {
    let result = [...allLogs]

    if (search.trim()) {
      const q = search.toLowerCase()
      result = result.filter(
        (l) =>
          l.details.toLowerCase().includes(q) ||
          l.user.toLowerCase().includes(q) ||
          (l.entityName && l.entityName.toLowerCase().includes(q)) ||
          (l.ip && l.ip.toLowerCase().includes(q))
      )
    }

    if (filterAction !== "all") {
      result = result.filter((l) => l.action === filterAction)
    }

    return result
  }, [allLogs, search, filterAction])

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE)
  const paged = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  const handleExport = () => {
    // Generate unified CSV
    const rows = [
      ["Timestamp", "Category", "Action", "User", "IP Address", "Status", "Details"],
      ...filtered.map((l) => [
        l.timestamp,
        l.entityType,
        l.action,
        l.user,
        l.ip || "127.0.0.1",
        l.success !== false ? "SUCCESS" : "FAILED",
        `"${(l.details || "").replace(/"/g, '""')}"`,
      ]),
    ]
    const csvContent = rows.map((r) => r.join(",")).join("\n")
    downloadCSV(csvContent, `audit-logs-full-${new Date().toISOString().slice(0, 10)}.csv`)
  }

  const handleClear = () => {
    clearAuditLogs()
    setClearConfirm(false)
  }

  return (
    <div className="admin-tab-content">
      {/* Category Pills */}
      <div className="admin-audit-categories">
        <button
          className={`admin-audit-cat ${logCategory === "all" ? "admin-audit-cat--active" : ""}`}
          onClick={() => {
            setLogCategory("all")
            setPage(0)
          }}
        >
          📋 All Audit Activity
        </button>
        <button
          className={`admin-audit-cat ${logCategory === "auth" ? "admin-audit-cat--active" : ""}`}
          onClick={() => {
            setLogCategory("auth")
            setPage(0)
          }}
        >
          🔐 Authentication & Security ({auth.auditLogs?.length || 0})
        </button>
        <button
          className={`admin-audit-cat ${logCategory === "data" ? "admin-audit-cat--active" : ""}`}
          onClick={() => {
            setLogCategory("data")
            setPage(0)
          }}
        >
          🌿 Data Modifications ({dataLogs?.length || 0})
        </button>
      </div>

      <div className="admin-toolbar">
        <div className="admin-toolbar__left">
          <div className="admin-search-box">
            <span>🔍</span>
            <input
              placeholder="Search by user, IP, action, details..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(0)
              }}
            />
          </div>
          <select
            className="admin-filter-select"
            value={filterAction}
            onChange={(e) => {
              setFilterAction(e.target.value)
              setPage(0)
            }}
          >
            <option value="all">All Actions</option>
            <optgroup label="Authentication & Security">
              <option value="LOGIN">LOGIN</option>
              <option value="LOGIN_FAILED">LOGIN_FAILED</option>
              <option value="LOGOUT">LOGOUT</option>
              <option value="PASSWORD_CHANGE">PASSWORD_CHANGE</option>
              <option value="PASSWORD_RESET_REQUEST">PASSWORD_RESET_REQUEST</option>
              <option value="PASSWORD_RESET">PASSWORD_RESET</option>
              <option value="ROLE_CHANGE">ROLE_CHANGE</option>
              <option value="ACCOUNT_LOCKED">ACCOUNT_LOCKED</option>
              <option value="ACCOUNT_UNLOCKED">ACCOUNT_UNLOCKED</option>
              <option value="OTP_SENT">OTP_SENT</option>
              <option value="OTP_VERIFIED">OTP_VERIFIED</option>
              <option value="SESSION_EXPIRED">SESSION_EXPIRED</option>
            </optgroup>
            <optgroup label="Data Management">
              <option value="CREATE">CREATE</option>
              <option value="UPDATE">UPDATE</option>
              <option value="DELETE">DELETE</option>
              <option value="BULK_IMPORT">BULK_IMPORT</option>
              <option value="VERIFY">VERIFY</option>
              <option value="EXPORT">EXPORT</option>
              <option value="SETTINGS_CHANGE">SETTINGS_CHANGE</option>
            </optgroup>
          </select>
        </div>
        <div className="admin-toolbar__right">
          <button className="admin-btn admin-btn--secondary" onClick={handleExport}>
            📥 Export CSV
          </button>
          <button
            className="admin-btn admin-btn--danger"
            onClick={() => setClearConfirm(true)}
            disabled={allLogs.length === 0}
          >
            🗑️ Clear Logs
          </button>
        </div>
      </div>

      <div className="admin-results-info">
        <strong>{filtered.length}</strong> {logCategory === "auth" ? "security/auth" : logCategory === "data" ? "data change" : "total"} log entries
      </div>

      <div className="audit-log-list">
        {paged.length === 0 ? (
          <div className="admin-empty" style={{ padding: 40, textAlign: "center" }}>
            No audit log entries found
          </div>
        ) : (
          paged.map((log: any) => (
            <div
              key={log.id}
              className={`audit-entry ${expandedId === log.id ? "audit-entry--expanded" : ""}`}
              onClick={() => setExpandedId(expandedId === log.id ? null : log.id)}
            >
              <div className="audit-entry__main">
                <span className={`audit-action-badge ${ACTION_COLORS[log.action] || ""}`}>
                  {ACTION_ICONS[log.action] || "•"} {log.action}
                </span>
                <span className="audit-entity-badge">{log.entityType}</span>
                <span className="audit-ip-badge" title="Client IP Address">
                  🌐 {log.ip || "127.0.0.1"}
                </span>
                {log.success === false && (
                  <span className="audit-failed-badge">FAILED</span>
                )}
                <span className="audit-details">{log.details}</span>
                <span className="audit-user">by <strong>{log.user}</strong></span>
                <span className="audit-time">
                  {new Date(log.timestamp).toLocaleString("en-IN", {
                    day: "2-digit",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                  })}
                </span>
              </div>

              {expandedId === log.id && log.changes && (
                <div className="audit-changes">
                  <h4>Changes:</h4>
                  <table className="audit-changes-table">
                    <thead>
                      <tr>
                        <th>Field</th>
                        <th>Before</th>
                        <th>After</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(log.changes as Record<string, { before: any; after: any }>).map(([field, { before, after }]) => (
                        <tr key={field}>
                          <td className="admin-td--mono">{field}</td>
                          <td className="audit-val--before">{String(before ?? "–")}</td>
                          <td className="audit-val--after">{String(after ?? "–")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {totalPages > 1 && (
        <div className="admin-pagination">
          <button className="admin-page-btn" disabled={page === 0} onClick={() => setPage(0)}>
            «
          </button>
          <button
            className="admin-page-btn"
            disabled={page === 0}
            onClick={() => setPage((p) => p - 1)}
          >
            ‹
          </button>
          <span className="admin-page-info">
            Page {page + 1} of {totalPages}
          </span>
          <button
            className="admin-page-btn"
            disabled={page >= totalPages - 1}
            onClick={() => setPage((p) => p + 1)}
          >
            ›
          </button>
          <button
            className="admin-page-btn"
            disabled={page >= totalPages - 1}
            onClick={() => setPage(totalPages - 1)}
          >
            »
          </button>
        </div>
      )}

      {clearConfirm && (
        <div className="admin-modal-overlay">
          <div className="admin-modal admin-modal--sm">
            <h3>⚠️ Clear All Audit Logs?</h3>
            <p>This will permanently delete all {allLogs.length} audit log entries.</p>
            <div className="admin-modal-actions">
              <button className="admin-btn admin-btn--ghost" onClick={() => setClearConfirm(false)}>
                Cancel
              </button>
              <button className="admin-btn admin-btn--danger" onClick={handleClear}>
                🗑️ Clear All
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
