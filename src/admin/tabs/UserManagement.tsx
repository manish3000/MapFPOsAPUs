// ── User Management Tab (Auth-integrated) ──────────────────────────
// Super Admin can: create users with roles, assign districts,
// reset passwords, deactivate/lock accounts, view login status.

import { useState } from "react"
import {
  useAuthStore,
  adminCreateUser,
  adminUpdateUser,
  adminDeleteUser,
  adminResetPassword,
  hasPermission,
} from "../authStore"
import type { AuthRole, AuthUser } from "../authTypes"
import { ROLE_LABELS } from "../authTypes"

export default function UserManagement() {
  const auth = useAuthStore()
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [formData, setFormData] = useState<{
    username: string
    fullName: string
    email: string
    role: AuthRole
    district?: string
    active: boolean
    password: string
  }>({
    username: "",
    fullName: "",
    email: "",
    role: "admin",
    district: "",
    active: true,
    password: "",
  })
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null)
  const [resetPwId, setResetPwId] = useState<string | null>(null)
  const [resetPwValue, setResetPwValue] = useState("")
  const [actionMsg, setActionMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null)
  const [showPw, setShowPw] = useState(false)

  if (!hasPermission("canManageUsers")) {
    return (
      <div className="admin-tab-content" style={{ textAlign: "center", padding: 60 }}>
        <div style={{ fontSize: 48, marginBottom: 16 }}>🔒</div>
        <h2>Access Denied</h2>
        <p style={{ color: "var(--muted)" }}>Admin privileges required to manage users.</p>
      </div>
    )
  }

  const users = auth.users

  const showMsg = (type: "ok" | "err", text: string) => {
    setActionMsg({ type, text })
    setTimeout(() => setActionMsg(null), 3000)
  }

  const handleNew = () => {
    setEditingId(null)
    setFormData({
      username: "",
      fullName: "",
      email: "",
      role: "admin",
      district: "",
      active: true,
      password: "",
    })
    setShowForm(true)
  }

  const handleEdit = (user: AuthUser) => {
    setEditingId(user.id)
    setFormData({
      username: user.username,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      district: user.district || "",
      active: user.active,
      password: "",
    })
    setShowForm(true)
  }

  const handleSave = async () => {
    if (!formData.username.trim()) return showMsg("err", "Username is required")
    if (!formData.fullName.trim()) return showMsg("err", "Full Name is required")
    if (!formData.email.trim()) return showMsg("err", "Email is required")

    if (editingId) {
      const result = await adminUpdateUser(editingId, {
        fullName: formData.fullName,
        email: formData.email,
        role: formData.role,
        district: undefined,
        active: formData.active,
      })
      if (result.success) {
        showMsg("ok", "User updated successfully")
        setShowForm(false)
      } else {
        showMsg("err", result.error || "Update failed")
      }
    } else {
      if (!formData.password || formData.password.length < 12) {
        return showMsg("err", "Password must be at least 12 characters")
      }
      const result = await adminCreateUser({
        username: formData.username,
        email: formData.email,
        fullName: formData.fullName,
        role: formData.role,
        district: undefined,
        password: formData.password,
      })
      if (result.success) {
        showMsg("ok", "User created (must change password on first login)")
        setShowForm(false)
      } else {
        showMsg("err", result.error || "Creation failed")
      }
    }
  }

  const handleDelete = async (id: string) => {
    const result = await adminDeleteUser(id)
    if (result.success) {
      showMsg("ok", "User deleted")
    } else {
      showMsg("err", result.error || "Delete failed")
    }
    setDeleteConfirm(null)
  }

  const handleResetPassword = async () => {
    if (!resetPwId || !resetPwValue || resetPwValue.length < 12) {
      return showMsg("err", "New password must be at least 12 characters")
    }
    const result = await adminResetPassword(resetPwId, resetPwValue)
    if (result.success) {
      showMsg("ok", "Password reset (user must change on next login)")
    } else {
      showMsg("err", result.error || "Reset failed")
    }
    setResetPwId(null)
    setResetPwValue("")
  }

  const roleColors: Record<string, string> = {
    admin: "admin-role--admin",
    fpo_user: "admin-role--editor",
    apu_user: "admin-role--editor",
  }

  const getStatusLabel = (user: AuthUser) => {
    if (user.accountStatus === "pending") return { label: "Pending approval", cls: "admin-status-dot--inactive" }
    if (user.accountStatus === "suspended") return { label: "Suspended", cls: "admin-status-dot--locked" }
    if (user.accountStatus === "deactivated" || !user.active) return { label: "Deactivated", cls: "admin-status-dot--inactive" }
    if (user.locked) return { label: "Locked", cls: "admin-status-dot--locked" }
    return { label: "Active", cls: "admin-status-dot--active" }
  }

  const setAccountStatus = async (user: AuthUser, accountStatus: "approved" | "suspended" | "deactivated") => {
    const result = await adminUpdateUser(user.id, { accountStatus, active: accountStatus !== "deactivated" })
    if (result.success) showMsg("ok", `Account ${accountStatus}.`)
    else showMsg("err", result.error || "Status update failed")
  }

  // ── Form ──────────────────────────────────────────────────────────
  if (showForm) {
    return (
      <div className="admin-form-container">
        <div className="admin-form-header">
          <h2>{editingId ? "Edit User" : "Create New User"}</h2>
          <button className="admin-btn admin-btn--ghost" onClick={() => setShowForm(false)}>
            ✕ Cancel
          </button>
        </div>

        {actionMsg && (
          <div className={`login-${actionMsg.type === "ok" ? "success" : "error"}`} style={{ marginBottom: 12 }}>
            {actionMsg.text}
          </div>
        )}

        <div className="admin-form-grid">
          <div className="admin-field">
            <label>Username *</label>
            <input
              value={formData.username}
              onChange={(e) => setFormData((d) => ({ ...d, username: e.target.value }))}
              placeholder="e.g. john.doe"
              disabled={!!editingId}
            />
            {editingId && (
              <small className="admin-field__hint">Username cannot be changed</small>
            )}
          </div>
          <div className="admin-field">
            <label>Full Name *</label>
            <input
              value={formData.fullName}
              onChange={(e) => setFormData((d) => ({ ...d, fullName: e.target.value }))}
              placeholder="John Doe"
            />
          </div>
          <div className="admin-field">
            <label>Email *</label>
            <input
              type="email"
              value={formData.email}
              onChange={(e) => setFormData((d) => ({ ...d, email: e.target.value }))}
              placeholder="john@cgagri.gov.in"
            />
          </div>
          <div className="admin-field">
            <label>Role *</label>
            <select
              value={formData.role}
              onChange={(e) => setFormData((d) => ({ ...d, role: e.target.value as AuthRole }))}
            >
              <option value="admin">Admin — Full Administrative Access</option>
              <option value="fpo_user" disabled={!editingId}>FPO organization user (registration required)</option>
              <option value="apu_user" disabled={!editingId}>APU organization user (registration required)</option>
            </select>
          </div>

          {!editingId && (
            <div className="admin-field">
              <label>Initial Password *</label>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  type={showPw ? "text" : "password"}
                  value={formData.password}
                  onChange={(e) => setFormData((d) => ({ ...d, password: e.target.value }))}
                  placeholder="Min 6 characters"
                  style={{ flex: 1 }}
                />
                <button
                  type="button"
                  className="admin-btn admin-btn--ghost"
                  onClick={() => setShowPw(!showPw)}
                  style={{ padding: "4px 8px" }}
                >
                  {showPw ? "🙈" : "👁️"}
                </button>
              </div>
              <small className="admin-field__hint">
                User will be forced to change password on first login
              </small>
            </div>
          )}

          <div className="admin-field admin-field--checkbox">
            <label>
              <input
                type="checkbox"
                checked={formData.active}
                onChange={(e) => setFormData((d) => ({ ...d, active: e.target.checked }))}
              />
              <span>Active Account</span>
            </label>
          </div>
        </div>

        <div className="admin-form-actions">
          <button className="admin-btn admin-btn--ghost" onClick={() => setShowForm(false)}>
            Cancel
          </button>
          <button className="admin-btn admin-btn--primary" onClick={handleSave}>
            {editingId ? "💾 Save Changes" : "➕ Create User"}
          </button>
        </div>
      </div>
    )
  }

  // ── Table ─────────────────────────────────────────────────────────
  return (
    <div className="admin-tab-content">
      {actionMsg && (
        <div
          className={`login-${actionMsg.type === "ok" ? "success" : "error"}`}
          style={{ marginBottom: 12 }}
        >
          {actionMsg.text}
        </div>
      )}

      <div className="admin-toolbar">
        <div className="admin-toolbar__left">
          <h3 style={{ margin: 0, fontSize: 14 }}>
            👥 {users.length} Registered Users
          </h3>
        </div>
        <div className="admin-toolbar__right">
          <button className="admin-btn admin-btn--primary" onClick={handleNew}>
            ➕ Create User
          </button>
        </div>
      </div>

      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Username</th>
              <th>Full Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>District</th>
              <th>Status</th>
              <th>Last Login</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => {
              const status = getStatusLabel(user)
              return (
                <tr key={user.id}>
                  <td className="admin-td--mono">@{user.username}</td>
                  <td className="admin-td--name">{user.fullName}</td>
                  <td>{user.email}</td>
                  <td>
                    <span className={`admin-role-tag ${roleColors[user.role] || ""}`}>
                      {ROLE_LABELS[user.role] || user.role}
                    </span>
                  </td>
                  <td>{user.district || "—"}</td>
                  <td>
                    <span className={`admin-status-dot ${status.cls}`}>
                      {status.label}
                    </span>
                  </td>
                  <td className="admin-td--date">
                    {user.lastLogin
                      ? new Date(user.lastLogin).toLocaleDateString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "Never"}
                  </td>
                  <td>
                    <div className="admin-actions">
                      <button
                        className="admin-action-btn admin-action-btn--edit"
                        onClick={() => handleEdit(user)}
                        title="Edit user"
                      >
                        ✏️
                      </button>
                      {user.id !== auth.currentUser?.id && user.role !== "admin" && user.accountStatus !== "pending" && (
                        user.accountStatus === "approved" || !user.accountStatus
                          ? <><button className="admin-action-btn" title="Suspend account" onClick={() => void setAccountStatus(user, "suspended")}>⏸</button><button className="admin-action-btn admin-action-btn--delete" title="Deactivate account" onClick={() => void setAccountStatus(user, "deactivated")}>⏻</button></>
                          : <button className="admin-action-btn" title="Activate account" onClick={() => void setAccountStatus(user, "approved")}>✓</button>
                      )}
                      <button
                        className="admin-action-btn"
                        onClick={() => {
                          setResetPwId(user.id)
                          setResetPwValue("")
                        }}
                        title="Reset password"
                        style={{ background: "#fef3c7" }}
                      >
                        🔑
                      </button>
                      <button
                        className="admin-action-btn admin-action-btn--delete"
                        onClick={() => setDeleteConfirm(user.id)}
                        title="Delete user"
                        disabled={user.id === auth.currentUser?.id}
                      >
                        🗑️
                      </button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Auth Audit Logs (recent login activity) */}
      {auth.auditLogs.length > 0 && (
        <div style={{ marginTop: 20 }}>
          <h3 style={{ fontSize: 14, marginBottom: 8 }}>🔐 Recent Auth Activity</h3>
          <div className="audit-log-list">
            {auth.auditLogs.slice(0, 10).map((log) => (
              <div key={log.id} className="audit-entry" style={{ cursor: "default" }}>
                <div className="audit-entry__main">
                  <span
                    className={`audit-action-badge ${
                      log.success ? "audit-action--verify" : "audit-action--delete"
                    }`}
                  >
                    {log.success ? "✓" : "✗"} {log.action.replace(/_/g, " ")}
                  </span>
                  <span className="audit-details">{log.details}</span>
                  <span className="audit-user">@{log.username}</span>
                  <span className="audit-time">
                    {new Date(log.timestamp).toLocaleString("en-IN", {
                      day: "2-digit",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      {deleteConfirm && (
        <div className="admin-modal-overlay">
          <div className="admin-modal admin-modal--sm">
            <h3>⚠️ Delete User?</h3>
            <p>This will permanently remove the user and revoke all access. This cannot be undone.</p>
            <div className="admin-modal-actions">
              <button className="admin-btn admin-btn--ghost" onClick={() => setDeleteConfirm(null)}>
                Cancel
              </button>
              <button
                className="admin-btn admin-btn--danger"
                onClick={() => handleDelete(deleteConfirm)}
              >
                🗑️ Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetPwId && (
        <div className="admin-modal-overlay">
          <div className="admin-modal admin-modal--sm">
            <h3>🔑 Reset User Password</h3>
            <p>Set a new temporary password. The user will be forced to change it on next login.</p>
            <div className="admin-field" style={{ marginBottom: 16 }}>
              <label>New Password</label>
              <input
                type="text"
                value={resetPwValue}
                onChange={(e) => setResetPwValue(e.target.value)}
                placeholder="Min 6 characters"
                autoFocus
                style={{
                  padding: "8px 10px",
                  border: "1px solid var(--border)",
                  borderRadius: "var(--radius-sm)",
                  fontSize: 13,
                  width: "100%",
                }}
              />
            </div>
            <div className="admin-modal-actions">
              <button
                className="admin-btn admin-btn--ghost"
                onClick={() => {
                  setResetPwId(null)
                  setResetPwValue("")
                }}
              >
                Cancel
              </button>
              <button className="admin-btn admin-btn--primary" onClick={handleResetPassword}>
                🔑 Reset Password
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
