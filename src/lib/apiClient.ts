// ── API Client ─────────────────────────────────────────────────────────
// Centralised fetch wrapper that communicates with the FastAPI backend.
// All registry data is read from and written to the FastAPI service.

const API_BASE = import.meta.env.VITE_API_BASE_URL || ""

// ── Token storage ───────────────────────────────────────────────────
const TOKEN_KEY = "cg-api-access-token"
const REFRESH_KEY = "cg-api-refresh-token"

export function getAccessToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY)
}

export function setTokens(access: string, refresh: string) {
  sessionStorage.setItem(TOKEN_KEY, access)
  sessionStorage.setItem(REFRESH_KEY, refresh)
}

export function clearTokens() {
  sessionStorage.removeItem(TOKEN_KEY)
  sessionStorage.removeItem(REFRESH_KEY)
}

export function getRefreshToken(): string | null {
  return sessionStorage.getItem(REFRESH_KEY)
}

// ── Core fetch wrapper ──────────────────────────────────────────────
async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  retry = true,
): Promise<T> {
  const token = getAccessToken()
  const headers: Record<string, string> = {
    ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
    ...(options.headers as Record<string, string>),
  }
  if (token) headers["Authorization"] = `Bearer ${token}`

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers })

  // Auto-refresh on 401
  if (res.status === 401 && retry) {
    const refreshToken = getRefreshToken()
    if (refreshToken) {
      const refreshRes = await fetch(`${API_BASE}/api/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      })
      if (refreshRes.ok) {
        const data = await refreshRes.json()
        setTokens(data.access_token, data.refresh_token)
        return apiFetch<T>(path, options, false)
      } else {
        clearTokens()
        window.dispatchEvent(new Event("cg-session-expired"))
        throw new Error("Session expired — please log in again")
      }
    }
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }))
    const detail = Array.isArray(err.detail)
      ? err.detail.map((item: unknown) => {
          if (!item || typeof item !== "object") return String(item)
          const issue = item as { loc?: unknown[]; msg?: string }
          const field = issue.loc?.slice(1).map(String).join(" → ")
          return `${field ? `${field}: ` : ""}${issue.msg || "Invalid value"}`
        }).join("; ")
      : err.detail
    throw new Error(detail || `API error ${res.status}`)
  }

  if (res.status === 204) return undefined as unknown as T
  return res.json() as Promise<T>
}

// ── Auth API ────────────────────────────────────────────────────────
export const authApi = {
  register(data: Record<string, unknown>) {
    return apiFetch<{ status: string }>("/api/auth/register", { method: "POST", body: JSON.stringify(data) })
  },
  testCredentials() {
    return apiFetch<{ admin: { username: string; password: string } }>("/api/auth/test-credentials")
  },
  async login(username: string, password: string) {
    const data = await apiFetch<{
      access_token: string
      refresh_token: string
      user: Record<string, unknown>
    }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    })
    setTokens(data.access_token, data.refresh_token)
    // Keep the token pair and user together; authStore consumes result.user.
    return data
  },

  async logout() {
    clearTokens()
  },

  async getMe() {
    return apiFetch<Record<string, unknown>>("/api/auth/me")
  },

  async changePassword(currentPassword: string, newPassword: string) {
    return apiFetch("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
    })
  },
}

// RBAC endpoints: the API must derive organization scope from the authenticated token.
export const rbacApi = {
  registrations() { return apiFetch<{ items: Record<string, unknown>[] }>("/api/admin/registrations") },
  organizationOptions() { return apiFetch<{ items: Record<string, unknown>[] }>("/api/admin/registration-organizations") },
  registrationAction(id: string, action: "approve" | "reject" | "info-required", note?: string, organizationId?: string) {
    return apiFetch(`/api/admin/registrations/${encodeURIComponent(id)}/${action}`, {
      method: "POST",
      body: JSON.stringify({ note, organization_id: organizationId }),
    })
  },
  myOrganization() { return apiFetch<Record<string, unknown>>("/api/my/organization") },
  updateMyOrganization(data: Record<string, unknown>) { return apiFetch<Record<string, unknown>>("/api/my/organization", { method: "PUT", body: JSON.stringify(data) }) },
  alerts() { return apiFetch<{ items: Record<string, unknown>[] }>("/api/admin/alerts") },
  reviewAlert(id: string, status: "approved" | "rejected" | "flagged", note?: string) { return apiFetch(`/api/admin/alerts/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status, note }) }) },
  thresholds() { return apiFetch<{ thresholds: Record<string, number> }>("/api/admin/thresholds") },
  updateThresholds(thresholds: Record<string, number>) { return apiFetch("/api/admin/thresholds", { method: "PUT", body: JSON.stringify({ thresholds }) }) },
  validateEntry(data: Record<string, unknown>) { return apiFetch<{ warnings: { field: string; severity: string; message: string; previous_value?: number; average?: number; deviation_pct?: number; requires_justification?: boolean }[] }>("/api/validate/entry", { method: "POST", body: JSON.stringify(data) }) },
  submitEntry(data: Record<string, unknown>) { return apiFetch("/api/my/data-entries", { method: "POST", body: JSON.stringify(data) }) },
  editEntry(id: string, data: Record<string, unknown>) { return apiFetch(`/api/my/data-entries/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(data) }) },
  async bulkUpload(file: File) {
    const form = new FormData(); form.append("file", file)
    const token = getAccessToken()
    const response = await fetch(`${API_BASE}/api/my/bulk-upload`, { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: form })
    if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.detail || "Bulk upload failed") }
    return response.json() as Promise<{ created: number }>
  },
  myEntries() { return apiFetch<{ items: Record<string, unknown>[] }>("/api/my/data-entries") },
  myAnalytics() { return apiFetch<Record<string, unknown>>("/api/my/analytics") },
}

// ── FPO API ─────────────────────────────────────────────────────────
export const masterApi = {
  imports() { return apiFetch<{ items: Record<string, unknown>[] }>("/api/master/imports") },
  quality() { return apiFetch<{ items: Record<string, unknown>[] }>("/api/master/quality") },
  evidence(sheet: string) { return apiFetch<{ items: Record<string, unknown>[] }>(`/api/master/evidence?sheet=${encodeURIComponent(sheet)}`) },
  review(id: string, status: string, note: string) { return apiFetch(`/api/master/quality/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status, note }) }) },
  import(file: File, dryRun = true, approval?: { approved: boolean; previewToken: string }) {
    const form = new FormData(); form.append("file", file)
    const query = new URLSearchParams({ dry_run: String(dryRun) })
    if (approval) { query.set("approved", String(approval.approved)); query.set("preview_token", approval.previewToken) }
    return apiFetch<Record<string, unknown>>(`/api/master/import?${query}`, { method: "POST", body: form })
  },
}

export const fpoApi = {
  list(params?: { district?: string; search?: string; page?: number; page_size?: number }) {
    const q = new URLSearchParams(
      Object.fromEntries(Object.entries(params || {}).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)])),
    )
    return apiFetch<{ items: unknown[]; total: number; page: number; pages: number }>(`/api/fpos?${q}`)
  },
  get(id: string) {
    return apiFetch<Record<string, unknown>>(`/api/fpos/${id}`)
  },
  create(data: Record<string, unknown>) {
    return apiFetch("/api/fpos", { method: "POST", body: JSON.stringify(data) })
  },
  update(id: string, data: Record<string, unknown>) {
    return apiFetch(`/api/fpos/${id}`, { method: "PUT", body: JSON.stringify(data) })
  },
  delete(id: string) {
    return apiFetch(`/api/fpos/${id}`, { method: "DELETE" })
  },
  verify(id: string) {
    return apiFetch(`/api/fpos/${id}/verify`, { method: "PATCH" })
  },
}

// ── APU API ─────────────────────────────────────────────────────────
export const apuApi = {
  list(params?: { district?: string; search?: string; page?: number; page_size?: number }) {
    const q = new URLSearchParams(
      Object.fromEntries(Object.entries(params || {}).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)])),
    )
    return apiFetch<{ items: unknown[]; total: number; page: number; pages: number }>(`/api/apus?${q}`)
  },
  get(id: string) {
    return apiFetch<Record<string, unknown>>(`/api/apus/${id}`)
  },
  create(data: Record<string, unknown>) {
    return apiFetch("/api/apus", { method: "POST", body: JSON.stringify(data) })
  },
  update(id: string, data: Record<string, unknown>) {
    return apiFetch(`/api/apus/${id}`, { method: "PUT", body: JSON.stringify(data) })
  },
  delete(id: string) {
    return apiFetch(`/api/apus/${id}`, { method: "DELETE" })
  },
  verify(id: string) {
    return apiFetch(`/api/apus/${id}/verify`, { method: "PATCH" })
  },
}

// ── Markers API ─────────────────────────────────────────────────────
export const markersApi = {
  getAll() {
    return apiFetch<{ markers: unknown[]; total: number }>("/api/markers")
  },
}

// ── Analytics API ────────────────────────────────────────────────────
export const analyticsApi = {
  kpi() {
    return apiFetch<Record<string, unknown>>("/api/analytics/kpi")
  },
  districts() {
    return apiFetch<{ districts: unknown[] }>("/api/analytics/districts")
  },
  distance(fpo_id: string, apu_id: string) {
    return apiFetch<{ distance_km: number }>(`/api/analytics/distance?fpo_id=${fpo_id}&apu_id=${apu_id}`)
  },
  matching(params: { fpo_id?: string; apu_id?: string; max_distance_km?: number; crop?: string; district?: string; verified?: boolean; limit?: number }) {
    const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value != null).map(([key, value]) => [key, String(value)]))
    return apiFetch<{ matches: { id: string; type: "fpo" | "apu"; distance_km: number; shared_crops: string[]; score: number }[] }>(`/api/analytics/matching?${query}`)
  },
}

// ── Bulk Import API ─────────────────────────────────────────────────
async function bulkErrorMessage(res: Response, fallback: string): Promise<string> {
  const body = await res.text()
  if (body) {
    try {
      const parsed = JSON.parse(body)
      if (parsed.detail != null) {
        return typeof parsed.detail === "string" ? parsed.detail : JSON.stringify(parsed.detail)
      }
    } catch {
      return body
    }
  }
  return fallback
}

export const bulkApi = {
  seed(fpos: Record<string, unknown>[], apus: Record<string, unknown>[]) {
    return apiFetch<{ seeded: boolean }>("/api/bulk/initial-seed", { method: "POST", body: JSON.stringify({ fpos, apus }) })
  },
  addSeedData() {
    return apiFetch<{ added_fpos: number; added_apus: number; updated_fpos: number; updated_apus: number }>("/api/bulk/seed-data", { method: "POST" })
  },
  deleteSeedData(entityType?: "fpo" | "apu") {
    const query = entityType ? `?entity_type=${entityType}` : ""
    return apiFetch<{ deleted_fpos: number; deleted_apus: number }>(`/api/bulk/seed-data${query}`, { method: "DELETE" })
  },
  deleteOriginalData(entityType?: "fpo" | "apu") {
    const query = entityType ? `?entity_type=${entityType}` : ""
    return apiFetch<{ deleted_fpos: number; deleted_apus: number }>(`/api/bulk/original-data${query}`, { method: "DELETE" })
  },
  async importFPOs(file: File, mode: "insert" | "update" | "upsert" = "insert", approval?: { dryRun: boolean; approved?: boolean; previewToken?: string }) {
    const form = new FormData()
    form.append("file", file)
    form.append("mode", mode)
    form.append("dry_run", String(approval?.dryRun ?? false))
    form.append("approved", String(approval?.approved ?? false))
    form.append("preview_token", approval?.previewToken || "")
    const token = getAccessToken()
    const res = await fetch(`${API_BASE}/api/bulk/fpos`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    })
    if (!res.ok) throw new Error(await bulkErrorMessage(res, "Bulk import failed"))
    return res.json()
  },

  async importAPUs(file: File, mode: "insert" | "update" | "upsert" = "insert", approval?: { dryRun: boolean; approved?: boolean; previewToken?: string }) {
    const form = new FormData()
    form.append("file", file)
    form.append("mode", mode)
    form.append("dry_run", String(approval?.dryRun ?? false))
    form.append("approved", String(approval?.approved ?? false))
    form.append("preview_token", approval?.previewToken || "")
    const token = getAccessToken()
    const res = await fetch(`${API_BASE}/api/bulk/apus`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    })
    if (!res.ok) throw new Error(await bulkErrorMessage(res, "Bulk import failed"))
    return res.json()
  },

  async preview(file: File, entityType: "fpo" | "apu" = "fpo") {
    const form = new FormData()
    form.append("file", file)
    form.append("entity_type", entityType)
    const token = getAccessToken()
    const res = await fetch(`${API_BASE}/api/bulk/preview`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    })
    if (!res.ok) throw new Error(await bulkErrorMessage(res, "Preview failed"))
    return res.json() as Promise<{
      columns: string[]
      total_rows: number
      preview: Record<string, string | null>[]
      extraction: import("../admin/adminTypes").ExtractionAudit[]
    }>
  },
}

// ── Audit API ────────────────────────────────────────────────────────
export const auditApi = {
  list(page = 1) { return apiFetch<{ items: unknown[]; total: number; pages: number }>(`/api/audit?page=${page}&page_size=200`) },
  create(data: Record<string, unknown>) { return apiFetch("/api/audit", { method: "POST", body: JSON.stringify(data) }) },
}

// ── Users API ────────────────────────────────────────────────────────
export const usersApi = {
  list(page = 1) {
    return apiFetch<{ items: unknown[]; total: number }>(`/api/users?page=${page}&page_size=100`)
  },
  create(data: Record<string, unknown>) {
    return apiFetch("/api/users", { method: "POST", body: JSON.stringify(data) })
  },
  update(id: string, data: Record<string, unknown>) {
    return apiFetch(`/api/users/${id}`, { method: "PUT", body: JSON.stringify(data) })
  },
  updateStatus(id: string, status: string) { return apiFetch(`/api/users/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }) },
  delete(id: string) {
    return apiFetch(`/api/users/${id}`, { method: "DELETE" })
  },
  resetPassword(id: string, password: string) {
    return apiFetch(`/api/users/${id}/password`, { method: "PUT", body: JSON.stringify({ password }) })
  },
}

export const settingsApi = {
  get() { return apiFetch<{ value: Record<string, unknown> }>("/api/settings") },
  update(value: Record<string, unknown>) { return apiFetch<{ value: Record<string, unknown> }>("/api/settings", { method: "PUT", body: JSON.stringify({ value }) }) },
}

// ── Health check ────────────────────────────────────────────────────
export async function checkApiHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/api/health`, { signal: AbortSignal.timeout(3000) })
    return res.ok
  } catch {
    return false
  }
}
