// ── Admin Dashboard ──────────────────────────────────────────────────
// Full admin dashboard with role-based tab visibility, session info,
// logout, and all management tabs.

import { useState, useMemo, useCallback, useEffect } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import type { AdminTab } from "./adminTypes"
import { useAdminStore } from "./adminStore"
import { analyticsApi, rbacApi, masterApi } from "../lib/apiClient"
import { useAuthStore, logout, hasPermission } from "./authStore"
import { ROLE_LABELS } from "./authTypes"
import FPOManagement from "./tabs/FPOManagement"
import FPOAnalytics from "./tabs/FPOAnalytics"
import APUManagement from "./tabs/APUManagement"
import UserManagement from "./tabs/UserManagement"
import BulkUpload from "./tabs/BulkUpload"
import DashboardSettingsTab from "./tabs/DashboardSettingsTab"
import AuditLogs from "./tabs/AuditLogs"
import SessionTimeoutWarning from "./SessionTimeoutWarning"
import AccessReview from "./tabs/AccessReview"
import { ADMIN_TAB_ROUTES, adminTabForPath } from "../utils/appRoutes"

interface AdminDashboardProps {
  onClose: () => void
}

interface TabConfig {
  key: AdminTab
  label: string
  icon: string
  permissionKey?: string
}

const ALL_TABS: TabConfig[] = [
  { key: "reports", label: "Reports", icon: "↗", permissionKey: "canExport" },
  { key: "analytics", label: "Analytics & KPIs", icon: "📊" },
  { key: "fpos", label: "FPOs & Products", icon: "🌿" },
  { key: "apus", label: "APUs", icon: "🏭" },
  { key: "users", label: "Users", icon: "👥", permissionKey: "canManageUsers" },
  { key: "bulk-upload", label: "Bulk Upload", icon: "📤", permissionKey: "canBulkUpload" },
  { key: "settings", label: "Settings", icon: "⚙️", permissionKey: "canManageSettings" },
  { key: "audit-logs", label: "Audit Logs", icon: "📋", permissionKey: "canViewAuditLogs" },
  { key: "registrations", label: "Registrations", icon: "✓", permissionKey: "canManageUsers" },
  { key: "alerts", label: "Abnormalities", icon: "⚠", permissionKey: "canManageUsers" },
]

export default function AdminDashboard({ onClose }: AdminDashboardProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const store = useAdminStore()
  const auth = useAuthStore()
  const [serverKpi, setServerKpi] = useState<Record<string, number> | null>(null)
  const [reviewCounts, setReviewCounts] = useState({ registrations: 0, alerts: 0 })

  useEffect(() => {
    let active = true
    analyticsApi.kpi().then((result) => { if (active) setServerKpi(result as Record<string, number>) })
      .catch((error) => console.error("Dashboard KPI request failed", error))
    return () => { active = false }
  }, [store.fpos.length, store.apus.length, store.users.length])

  useEffect(() => {
    let active = true
    Promise.all([rbacApi.registrations(), rbacApi.alerts(), masterApi.quality()]).then(([registrations, alerts, quality]) => {
      if (active) setReviewCounts({ registrations: registrations.items.length, alerts: alerts.items.filter((row) => ["pending_review", "flagged"].includes(String(row.status))).length + quality.items.filter(row => row.status === "pending").length })
    }).catch((error) => console.error("Admin review counts request failed", error))
    return () => { active = false }
  }, [])

  // Filter tabs based on user permissions
  const visibleTabs = useMemo(() => {
    return ALL_TABS.filter((tab) => {
      if (!tab.permissionKey) return true
      return hasPermission(tab.permissionKey as any)
    })
  }, [auth.currentUser])

  const activeTab: AdminTab = adminTabForPath(location.pathname)

  const stats = useMemo(
    () => ({
      totalFPOs: serverKpi?.fpo_total ?? store.fpos.length,
      totalAPUs: serverKpi?.apu_total ?? store.apus.length,
      verifiedFPOs: serverKpi?.fpo_verified ?? store.fpos.filter((f) => f.verified).length,
      verifiedAPUs: serverKpi?.apu_verified ?? store.apus.filter((a) => a.verified).length,
      totalUsers: store.users.length,
      recentLogs: store.auditLogs.length,
    }),
    [store, serverKpi]
  )

  const canEdit = hasPermission("canEditFPOs")
  const canDelete = hasPermission("canDeleteFPOs")
  const canVerify = hasPermission("canVerifyFPOs")
  const canExport = hasPermission("canExport")

  const renderTab = useCallback(() => {
    switch (activeTab) {
      case "analytics":
        return <FPOAnalytics />
      case "reports":
        return <FPOAnalytics />
      case "fpos":
        return <FPOManagement />
      case "apus":
        return <APUManagement />
      case "users":
        return hasPermission("canManageUsers") ? <UserManagement /> : <NoAccess />
      case "bulk-upload":
        return hasPermission("canBulkUpload") ? <BulkUpload /> : <NoAccess />
      case "settings":
        return hasPermission("canManageSettings") ? <DashboardSettingsTab /> : <NoAccess />
      case "audit-logs":
        return hasPermission("canViewAuditLogs") ? <AuditLogs /> : <NoAccess />
      case "registrations":
        return hasPermission("canManageUsers") ? <AccessReview mode="registrations" /> : <NoAccess />
      case "alerts":
        return hasPermission("canManageUsers") ? <AccessReview mode="alerts" /> : <NoAccess />
      default:
        return null
    }
  }, [activeTab])

  const handleLogout = () => {
    logout()
    onClose()
  }

  const userRole = auth.currentUser?.role
  const roleLabel = userRole ? ROLE_LABELS[userRole] : "Unknown"

  return (
    <div className="admin-overlay">
      <div className="admin-backdrop" onClick={onClose} />
      <div className="admin-panel">
        {/* Compact Admin Header */}
        <header className="admin-header">
          <div className="admin-header__brand">
            <div className="admin-header__logo">
              <span>🛡️</span>
            </div>
            <div>
              <h1 className="admin-header__title">CG FPO & APU Admin Portal</h1>
              <p className="admin-header__sub">State Agriculture Registry · Operations & Matching Hub</p>
            </div>
          </div>

          <div className="admin-header__stats">
            <div className="admin-stat" title="Total Farmer Producer Organizations">
              <span style={{ fontSize: 11 }}>🌿</span>
              <span className="admin-stat__value">{stats.totalFPOs}</span>
              <span className="admin-stat__label">FPOs</span>
            </div>
            <div className="admin-stat" title="Total Agro Processing Units">
              <span style={{ fontSize: 11 }}>🏭</span>
              <span className="admin-stat__value">{stats.totalAPUs}</span>
              <span className="admin-stat__label">APUs</span>
            </div>
            <div className="admin-stat" title="Total Verified Records">
              <span style={{ fontSize: 11, color: "#86efac" }}>✓</span>
              <span className="admin-stat__value">{stats.verifiedFPOs + stats.verifiedAPUs}</span>
              <span className="admin-stat__label">Verified</span>
            </div>
            <div className="admin-stat" title="Registered Admin Users">
              <span style={{ fontSize: 11 }}>👥</span>
              <span className="admin-stat__value">{stats.totalUsers}</span>
              <span className="admin-stat__label">Users</span>
            </div>
          </div>

          {/* User session info */}
          <div className="admin-header__user">
            <div className="admin-header__user-info">
              <strong>{auth.currentUser?.fullName || "Admin"}</strong>
              <span className="admin-header__role-badge">{roleLabel}</span>
              {auth.currentUser?.district && (
                <small className="admin-header__district">📍 {auth.currentUser.district}</small>
              )}
            </div>
            <button
              className="admin-logout-btn"
              onClick={onClose}
              title="Return to Public Map / Close tab"
              style={{
                background: "rgba(255, 255, 255, 0.16)",
                borderColor: "rgba(255, 255, 255, 0.28)",
                color: "white",
              }}
            >
              🗺️ Public Map
            </button>
            <button
              className="admin-logout-btn"
              onClick={handleLogout}
              title="Sign out of Session"
            >
              Sign Out
            </button>
          </div>

          <button className="admin-close-btn" onClick={onClose} title="Close Dashboard / Return to Map (Esc)">
            ✕
          </button>
        </header>

        <div className="admin-workspace">
        {/* Side navigation — only shows sections the user can access */}
        <nav className="admin-tabs admin-sidebar" aria-label="Admin sections">
          {visibleTabs.map((tab) => (
            <button
              key={tab.key}
              className={`admin-tab ${activeTab === tab.key ? "admin-tab--active" : ""}`}
              onClick={() => navigate(ADMIN_TAB_ROUTES[tab.key])}
            >
              <span className="admin-tab__icon">{tab.icon}</span>
              <span className="admin-tab__label">{tab.label}</span>
              {tab.key === "fpos" && (
                <span className="admin-tab__badge">{stats.totalFPOs}</span>
              )}
              {tab.key === "apus" && (
                <span className="admin-tab__badge">{stats.totalAPUs}</span>
              )}
              {tab.key === "audit-logs" && stats.recentLogs > 0 && (
                <span className="admin-tab__badge admin-tab__badge--muted">
                  {stats.recentLogs > 99 ? "99+" : stats.recentLogs}
                </span>
              )}
              {tab.key === "registrations" && reviewCounts.registrations > 0 && <span className="admin-tab__badge">{reviewCounts.registrations > 99 ? "99+" : reviewCounts.registrations}</span>}
              {tab.key === "alerts" && reviewCounts.alerts > 0 && <span className="admin-tab__badge">{reviewCounts.alerts > 99 ? "99+" : reviewCounts.alerts}</span>}
            </button>
          ))}
        </nav>
        <div className="admin-main">

        {/* Recent auth activity banner (for Super Admin) */}
        {hasPermission("canViewAuditLogs") && auth.auditLogs.length > 0 && (
          <div className="admin-auth-activity">
            <span>🔐</span>
            <span>
              Recent: {auth.auditLogs[0].action} by <strong>{auth.auditLogs[0].username}</strong>
              {" — "}
              {new Date(auth.auditLogs[0].timestamp).toLocaleString("en-IN", {
                hour: "2-digit",
                minute: "2-digit",
                day: "2-digit",
                month: "short",
              })}
            </span>
          </div>
        )}

        {/* Tab Content */}
        <div className="admin-content">{renderTab()}</div>
        </div>
        </div>
      </div>

      {/* Session Timeout Warning */}
      <SessionTimeoutWarning />
    </div>
  )
}

function NoAccess() {
  return (
    <div className="admin-tab-content" style={{ textAlign: "center", padding: 60 }}>
      <div style={{ fontSize: 48, marginBottom: 16 }}>🔒</div>
      <h2 style={{ margin: "0 0 8px", color: "var(--primary-dark)" }}>Access Denied</h2>
      <p style={{ color: "var(--muted)", fontSize: 14 }}>
        You do not have permission to access this section.
        <br />
        Contact your administrator to request access.
      </p>
    </div>
  )
}
