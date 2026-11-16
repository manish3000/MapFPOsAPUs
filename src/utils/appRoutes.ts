import type { AdminTab } from "../admin/adminTypes"

export const ADMIN_TAB_ROUTES: Record<AdminTab, string> = {
  analytics: "/admin/dashboard",
  reports: "/reports",
  fpos: "/admin/fpos",
  apus: "/admin/apus",
  users: "/admin/users",
  "bulk-upload": "/admin/bulk-upload",
  settings: "/admin/settings",
  "audit-logs": "/admin/audit-logs",
  registrations: "/admin/approvals",
  alerts: "/admin/alerts",
}

const PATH_TAB: Record<string, AdminTab> = Object.fromEntries(
  Object.entries(ADMIN_TAB_ROUTES).map(([tab, path]) => [path, tab]),
) as Record<string, AdminTab>

export function adminTabForPath(path: string): AdminTab {
  const normalized = path.replace(/\/$/, "") || "/"
  if (normalized === "/settings") return "settings"
  return PATH_TAB[normalized] || "analytics"
}

export function dashboardPathForRole(role: string | undefined): string {
  if (role === "apu_user") return "/apu/dashboard"
  if (role === "fpo_user") return "/fpo/dashboard"
  return "/admin/dashboard"
}
