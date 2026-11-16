// ── Auth Store ───────────────────────────────────────────────────────
// Complete client-side authentication engine with:
// - SHA-256 password hashing (browser-native SubtleCrypto)
// - Token-based sessions with refresh tokens
// - Auto-logout after 20 min inactivity with 2-min warning
// - Account locking after 5 failed attempts (15 min lockout)
// - Rate limiting
// - OTP for Super Admin / Admin roles
// - Force password change on first login
// - Full audit logging of every auth event

import { useSyncExternalStore } from "react"
import type {
  AuthUser,
  AuthSession,
  AuthAuditEntry,
  AuthRole,
  OTPRecord,
  PasswordStrength,
  RolePermissions,
} from "./authTypes"
import { ROLE_PERMISSIONS, AUTH_CONFIG } from "./authTypes"
import { authApi, auditApi, clearTokens, getAccessToken, usersApi } from "../lib/apiClient"

// ── Crypto Helpers ──────────────────────────────────────────────────
async function sha256(message: string): Promise<string> {
  const msgBuffer = new TextEncoder().encode(message)
  const hashBuffer = await crypto.subtle.digest("SHA-256", msgBuffer)
  const hashArray = Array.from(new Uint8Array(hashBuffer))
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("")
}

function generateToken(): string {
  const arr = new Uint8Array(32)
  crypto.getRandomValues(arr)
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("")
}

function generateOTP(): string {
  return String(Math.floor(100000 + Math.random() * 900000))
}

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function now(): string {
  return new Date().toISOString()
}

function normalizeRole(value: unknown): AuthRole {
  if (value === "admin" || value === "super_admin") return "admin"
  if (value === "apu_user" || value === "apu") return "apu_user"
  return "fpo_user"
}

function getClientIP(): string {
  return "127.0.0.1" // Client-side only — real IP would come from backend
}

// ── Password Strength Checker ───────────────────────────────────────
export function checkPasswordStrength(password: string): PasswordStrength {
  const feedback: string[] = []
  let score = 0

  if (password.length >= 8) score++
  else feedback.push("At least 8 characters required")

  if (password.length >= 12) score++

  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score++
  else feedback.push("Mix of uppercase and lowercase letters")

  if (/[0-9]/.test(password)) score++
  else feedback.push("At least one number")

  if (/[^A-Za-z0-9]/.test(password)) score++
  else feedback.push("At least one special character (!@#$%...)")

  // Cap at 4
  score = Math.min(score, 4)

  const labels = ["Very Weak", "Weak", "Fair", "Strong", "Very Strong"]
  const colors = ["#ef4444", "#f97316", "#eab308", "#22c55e", "#16a34a"]

  return { score, label: labels[score], color: colors[score], feedback }
}

// ── Storage Keys ────────────────────────────────────────────────────
const AUTH_KEYS = {
  users: "cg-auth-users",
  session: "cg-auth-session",
  auditLogs: "cg-auth-audit-logs",
  otps: "cg-auth-otps",
  rateLimits: "cg-auth-rate-limits",
} as const

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function saveJson(key: string, data: unknown): void {
  localStorage.setItem(key, JSON.stringify(data))
}

async function seedDefaultUsers(): Promise<AuthUser[]> { return [] }
// ── Auth State ──────────────────────────────────────────────────────
interface AuthState {
  initialized: boolean
  users: AuthUser[]
  session: AuthSession | null
  currentUser: AuthUser | null
  auditLogs: AuthAuditEntry[]
  otps: OTPRecord[]
  pendingOTP: boolean           // waiting for OTP verification
  pendingUserId: string | null  // user awaiting OTP
  forcePasswordChange: boolean  // redirect to change password
  sessionWarningVisible: boolean
  lastError: string | null
  loading: boolean
}

const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((l) => l())
}

let state: AuthState = {
  initialized: false,
  users: [],
  session: null,
  currentUser: null,
  auditLogs: [],
  otps: loadJson(AUTH_KEYS.otps, []),
  pendingOTP: false,
  pendingUserId: null,
  forcePasswordChange: false,
  sessionWarningVisible: false,
  lastError: null,
  loading: false,
}

function setState(patch: Partial<AuthState>) {
  state = { ...state, ...patch }
  emit()
}

// ── Cross-Tab Sync via BroadcastChannel & Storage Event ─────────────
let authBroadcast: BroadcastChannel | null = null
try {
  authBroadcast = new BroadcastChannel("cg_auth_channel")
  authBroadcast.onmessage = (event) => {
    if (event.data?.type === "AUTH_CHANGED") {
      syncAuthFromStorage()
    }
  }
} catch {
  // BroadcastChannel unavailable in some environments
}

export function broadcastAuthChange(): void {
  try {
    authBroadcast?.postMessage({ type: "AUTH_CHANGED", timestamp: Date.now() })
  } catch {
    // Ignore
  }
}

export function syncAuthFromStorage(): void {
  const storedUsers = loadJson<AuthUser[]>(AUTH_KEYS.users, [])
  const storedSession = loadJson<AuthSession | null>(AUTH_KEYS.session, null)
  let session: AuthSession | null = null
  let currentUser: AuthUser | null = null
  let forcePasswordChange = false

  if (storedSession) {
    const sessionExpiry = new Date(storedSession.expiresAt).getTime()
    const nowMs = Date.now()
    if (nowMs < sessionExpiry) {
      session = storedSession
      const usersList = storedUsers.length > 0 ? storedUsers : state.users
      currentUser = usersList.find((u) => u.id === storedSession.userId) || null
      if (currentUser?.mustChangePassword) forcePasswordChange = true
    }
  }

  setState({
    users: storedUsers.length > 0 ? storedUsers : state.users,
    session,
    currentUser,
    forcePasswordChange,
  })

  if (session && currentUser) {
    startInactivityTimer()
  } else {
    stopInactivityTimer()
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === AUTH_KEYS.session || e.key === AUTH_KEYS.users) {
      syncAuthFromStorage()
    }
  })
}

// ── Initialization ──────────────────────────────────────────────────
let _initPromise: Promise<void> | null = null

export function initAuth(): Promise<void> {
  if (_initPromise) return _initPromise
  _initPromise = (async () => {
    let serverCurrentUser: AuthUser | null = null
    const serverUsers: AuthUser[] = []
    if (getAccessToken()) {
      try {
        const remote = await authApi.getMe() as Record<string, unknown>
        serverCurrentUser = { id: String(remote.id), username: String(remote.username), email: String(remote.email), fullName: String(remote.fullName), role: normalizeRole(remote.role), accountStatus: (remote.accountStatus || remote.account_status || "approved") as AuthUser["accountStatus"], organizationId: String(remote.organizationId || remote.organization_id || "") || undefined, organizationName: String(remote.organizationName || remote.organization_name || "") || undefined, active: true, locked: false, failedAttempts: 0, passwordHash: "", mustChangePassword: Boolean(remote.forcePasswordChange), lastLogin: String(remote.lastLogin || ""), createdAt: "", updatedAt: "" }
        if (serverCurrentUser.role === "admin") {
          const response = await usersApi.list() as { items: Record<string, unknown>[] }
          serverUsers.push(...response.items.map((entry) => ({ id: String(entry.id), username: String(entry.username), email: String(entry.email), fullName: String(entry.fullName), role: normalizeRole(entry.role), accountStatus: entry.accountStatus as AuthUser["accountStatus"], organizationId: String(entry.organizationId || "") || undefined, organizationName: "", active: Boolean(entry.isActive), locked: false, failedAttempts: 0, passwordHash: "", mustChangePassword: false, lastLogin: String(entry.lastLogin || ""), createdAt: String(entry.createdAt || ""), updatedAt: "" })))
        }
      } catch { clearTokens() }
    }
    const serverSession = serverCurrentUser ? { userId: serverCurrentUser.id, token: getAccessToken()!, refreshToken: "", expiresAt: new Date(Date.now() + 3600000).toISOString(), refreshExpiresAt: "", createdAt: now(), lastActivity: now(), rememberMe: false, ip: "" } : null
    setState({ initialized: true, users: serverUsers, currentUser: serverCurrentUser, session: serverSession, forcePasswordChange: Boolean(serverCurrentUser?.mustChangePassword) })
    return
    /* Legacy browser-backed initialization removed.
    // Load stored users or seed defaults
    const storedUsers = loadJson<AuthUser[]>(AUTH_KEYS.users, [])
    let users: AuthUser[]
    if (storedUsers.length > 0) {
      // Normalize legacy roles (e.g. super_admin -> admin) for the two-role testing phase
      users = storedUsers.map((u) => {
        if ((u.role as string) === "super_admin") return { ...u, role: "admin" }
        return u
      })
      // Ensure viewer role user is always present
      const hasViewer = users.some((u) => u.username === "viewer" || u.email === "viewer@cgagri.gov.in")
      if (!hasViewer) {
        const defaultUsers = await seedDefaultUsers()
        const viewerUser = defaultUsers.find((u) => u.username === "viewer")
        if (viewerUser) {
          users.push(viewerUser)
          saveJson(AUTH_KEYS.users, users)
        }
      }
    } else {
      users = await seedDefaultUsers()
      saveJson(AUTH_KEYS.users, users)
    }

    // Restore session
    const storedSession = loadJson<AuthSession | null>(AUTH_KEYS.session, null)
    let session: AuthSession | null = null
    let currentUser: AuthUser | null = null
    let forcePasswordChange = false

    if (storedSession) {
      const sessionExpiry = new Date(storedSession.expiresAt).getTime()
      const refreshExpiry = new Date(storedSession.refreshExpiresAt).getTime()
      const nowMs = Date.now()

      if (nowMs < sessionExpiry) {
        // Session still valid
        session = storedSession
        currentUser = users.find((u) => u.id === storedSession.userId) || null
        if (currentUser?.mustChangePassword) forcePasswordChange = true
      } else if (nowMs < refreshExpiry && storedSession.rememberMe) {
        // Refresh the session
        session = {
          ...storedSession,
          token: generateToken(),
          expiresAt: new Date(nowMs + 20 * 60 * 1000).toISOString(),
          lastActivity: now(),
        }
        saveJson(AUTH_KEYS.session, session)
        currentUser = users.find((u) => u.id === storedSession.userId) || null
        if (currentUser?.mustChangePassword) forcePasswordChange = true
      } else {
        // Session expired
        localStorage.removeItem(AUTH_KEYS.session)
        addAuthAudit("SESSION_EXPIRED", storedSession.userId, users.find((u) => u.id === storedSession.userId)?.username || "unknown", "Session expired due to inactivity", false)
      }
    }

    setState({
      initialized: true,
      users,
      session,
      currentUser,
      forcePasswordChange,
    })
    */
  })()
  return _initPromise
}

// ── Audit Logging ───────────────────────────────────────────────────
function addAuthAudit(
  action: AuthAuditEntry["action"],
  userId: string | undefined,
  username: string,
  details: string,
  success: boolean
) {
  const entry: AuthAuditEntry = {
    id: generateId(),
    timestamp: now(),
    userId,
    username,
    action,
    ip: getClientIP(),
    details,
    success,
  }
  const logs = [entry, ...state.auditLogs].slice(0, 5000)
  state = { ...state, auditLogs: logs }
  if (getAccessToken()) void auditApi.create({ action, details: `${details}${success ? " (success)" : " (failure)"}` }).catch((error) => console.error("Could not write auth audit event", error))
}

// ── Rate Limiting ───────────────────────────────────────────────────
interface RateLimitEntry {
  ip: string
  attempts: number
  windowStart: string
}

function checkRateLimit(): { allowed: boolean; captchaRequired: boolean } {
  const limits = loadJson<RateLimitEntry[]>(AUTH_KEYS.rateLimits, [])
  const ip = getClientIP()
  const windowMs = 15 * 60 * 1000 // 15 minute window
  const nowMs = Date.now()

  const existing = limits.find(
    (l) => l.ip === ip && nowMs - new Date(l.windowStart).getTime() < windowMs
  )

  if (!existing) return { allowed: true, captchaRequired: false }
  if (existing.attempts >= 10) return { allowed: false, captchaRequired: true }
  if (existing.attempts >= 3) return { allowed: true, captchaRequired: true }
  return { allowed: true, captchaRequired: false }
}

function recordLoginAttempt() {
  const limits = loadJson<RateLimitEntry[]>(AUTH_KEYS.rateLimits, [])
  const ip = getClientIP()
  const windowMs = 15 * 60 * 1000
  const nowMs = Date.now()

  const idx = limits.findIndex(
    (l) => l.ip === ip && nowMs - new Date(l.windowStart).getTime() < windowMs
  )

  if (idx >= 0) {
    limits[idx].attempts++
  } else {
    limits.push({ ip, attempts: 1, windowStart: now() })
  }

  // Clean old entries
  const cleaned = limits.filter(
    (l) => nowMs - new Date(l.windowStart).getTime() < windowMs
  )
  saveJson(AUTH_KEYS.rateLimits, cleaned)
}

function clearRateLimitForIP() {
  const limits = loadJson<RateLimitEntry[]>(AUTH_KEYS.rateLimits, [])
  const ip = getClientIP()
  saveJson(AUTH_KEYS.rateLimits, limits.filter((l) => l.ip !== ip))
}

// ── Login ───────────────────────────────────────────────────────────
export async function login(
  usernameOrEmail: string,
  password: string,
  rememberMe: boolean
): Promise<{
  success: boolean
  error?: string
  requiresOTP?: boolean
  captchaRequired?: boolean
}> {
  setState({ loading: true, lastError: null })
  try {
    const result = await authApi.login(usernameOrEmail, password) as Record<string, unknown>
    const data = result.user as Record<string, unknown>
    const user: AuthUser = { id: String(data.id), username: String(data.username), email: String(data.email), fullName: String(data.fullName), role: normalizeRole(data.role), accountStatus: (data.accountStatus || data.account_status || "approved") as AuthUser["accountStatus"], organizationId: String(data.organizationId || data.organization_id || "") || undefined, organizationName: String(data.organizationName || data.organization_name || "") || undefined, active: true, locked: false, failedAttempts: 0, passwordHash: "", mustChangePassword: Boolean(data.forcePasswordChange), lastLogin: String(data.lastLogin || ""), createdAt: "", updatedAt: "" }
    let users = state.users
    if (user.role === "admin") {
      const response = await usersApi.list() as { items: Record<string, unknown>[] }
      users = response.items.map((entry) => ({ id: String(entry.id), username: String(entry.username), email: String(entry.email), fullName: String(entry.fullName), role: normalizeRole(entry.role), accountStatus: entry.accountStatus as AuthUser["accountStatus"], organizationId: String(entry.organizationId || "") || undefined, organizationName: "", active: Boolean(entry.isActive), locked: false, failedAttempts: 0, passwordHash: "", mustChangePassword: false, lastLogin: String(entry.lastLogin || ""), createdAt: String(entry.createdAt || ""), updatedAt: "" }))
    }
    if (user.accountStatus && user.accountStatus !== "approved") {
      await authApi.logout()
      const message = user.accountStatus === "pending" ? "Registration is pending administrator approval." : `This account is ${user.accountStatus}. Contact your administrator.`
      setState({ loading: false, lastError: message })
      return { success: false, error: message }
    }
    const session: AuthSession = { userId: user.id, token: getAccessToken() || "", refreshToken: "", expiresAt: new Date(Date.now() + 3600000).toISOString(), refreshExpiresAt: "", createdAt: now(), lastActivity: now(), rememberMe, ip: "" }
    setState({ initialized: true, loading: false, currentUser: user, users, session, forcePasswordChange: user.mustChangePassword, lastError: null })
    return { success: true }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Sign in failed"
    setState({ loading: false, lastError: message })
    return { success: false, error: message }
  }
}
/* Legacy browser-backed login removed.
  setState({ loading: true, lastError: null })

  // Rate limit check
  const rateCheck = checkRateLimit()
  if (!rateCheck.allowed) {
    setState({ loading: false, lastError: "Too many login attempts. Please try again in 15 minutes." })
    return { success: false, error: "Too many login attempts. Please try again in 15 minutes.", captchaRequired: true }
  }

  // Simulate network delay for realism
  await new Promise((r) => setTimeout(r, 800 + Math.random() * 400))

  const input = usernameOrEmail.toLowerCase().trim()
  const user = state.users.find(
    (u) => u.username.toLowerCase() === input || u.email.toLowerCase() === input
  )

  // Generic error to avoid revealing whether username exists
  const genericError = "Invalid credentials. Please check your username/email and password."

  if (!user) {
    recordLoginAttempt()
    addAuthAudit("LOGIN_FAILED", undefined, input, `Failed login: user not found`, false)
    setState({ loading: false, lastError: genericError })
    return { success: false, error: genericError, captchaRequired: rateCheck.captchaRequired }
  }

  // Check if account is locked
  if (user.locked && user.lockedUntil) {
    const lockExpiry = new Date(user.lockedUntil).getTime()
    if (Date.now() < lockExpiry) {
      const minutesLeft = Math.ceil((lockExpiry - Date.now()) / 60000)
      setState({ loading: false, lastError: `Account is locked. Try again in ${minutesLeft} minutes.` })
      return { success: false, error: `Account is locked. Try again in ${minutesLeft} minutes.` }
    } else {
      // Unlock
      user.locked = false
      user.lockedUntil = undefined
      user.failedAttempts = 0
      persistUsers()
      addAuthAudit("ACCOUNT_UNLOCKED", user.id, user.username, "Account auto-unlocked after lockout period", true)
    }
  }

  // Check if account is active
  if (!user.active) {
    recordLoginAttempt()
    addAuthAudit("LOGIN_FAILED", user.id, user.username, "Login failed: account deactivated", false)
    setState({ loading: false, lastError: "This account has been deactivated. Contact your administrator." })
    return { success: false, error: "This account has been deactivated. Contact your administrator." }
  }

  // Verify password
  const inputHash = await sha256(password)
  if (inputHash !== user.passwordHash) {
    user.failedAttempts++
    recordLoginAttempt()

    // Lock after 5 failed attempts
    if (user.failedAttempts >= 5) {
      user.locked = true
      user.lockedUntil = new Date(Date.now() + 15 * 60 * 1000).toISOString()
      persistUsers()
      addAuthAudit("ACCOUNT_LOCKED", user.id, user.username, `Account locked after ${user.failedAttempts} failed attempts`, false)
      setState({ loading: false, lastError: "Account locked for 15 minutes due to too many failed attempts." })
      return { success: false, error: "Account locked for 15 minutes due to too many failed attempts." }
    }

    persistUsers()
    addAuthAudit("LOGIN_FAILED", user.id, user.username, `Failed login attempt ${user.failedAttempts}/5`, false)
    const attemptsLeft = 5 - user.failedAttempts
    setState({
      loading: false,
      lastError: `${genericError} (${attemptsLeft} attempt${attemptsLeft !== 1 ? "s" : ""} remaining)`,
    })
    return {
      success: false,
      error: `${genericError} (${attemptsLeft} attempt${attemptsLeft !== 1 ? "s" : ""} remaining)`,
      captchaRequired: rateCheck.captchaRequired,
    }
  }

  // Password correct — check if OTP required
  // Testing mode: OTP is disabled for direct login
  if (!AUTH_CONFIG.TESTING_MODE && AUTH_CONFIG.REQUIRE_OTP && (user.role === "admin" || (user.role as string) === "super_admin")) {
    // Generate OTP for production mode
    const otpCode = generateOTP()
    const otp: OTPRecord = {
      userId: user.id,
      code: otpCode,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(), // 5 min
      verified: false,
      attempts: 0,
    }
    const otps = [...state.otps.filter((o) => o.userId !== user.id), otp]
    saveJson(AUTH_KEYS.otps, otps)

    console.log(`[AUTH] OTP for ${user.username}: ${otpCode}`)
    addAuthAudit("OTP_SENT", user.id, user.username, `OTP sent to ${user.email} (demo: ${otpCode})`, true)

    setState({
      loading: false,
      pendingOTP: true,
      pendingUserId: user.id,
      otps,
      lastError: null,
    })
    return { success: false, requiresOTP: true }
  }

  // Direct login for testing phase (no OTP needed)
  return await completeLogin(user, rememberMe)
}
*/

// ── Complete Login (after OTP if needed) ────────────────────────────
async function completeLogin(
  user: AuthUser,
  rememberMe: boolean
): Promise<{ success: boolean; error?: string }> {
  // Reset failed attempts
  user.failedAttempts = 0
  user.locked = false
  user.lockedUntil = undefined
  user.lastLogin = now()
  user.lastActivity = now()
  persistUsers()
  clearRateLimitForIP()

  // Create session
  const session: AuthSession = {
    userId: user.id,
    token: generateToken(),
    refreshToken: generateToken(),
    expiresAt: new Date(Date.now() + 20 * 60 * 1000).toISOString(), // 20 min
    refreshExpiresAt: rememberMe
      ? new Date(Date.now() + 7 * 24 * 60 * 1000).toISOString()    // 7 days
      : new Date(Date.now() + 60 * 60 * 1000).toISOString(),       // 1 hour
    createdAt: now(),
    lastActivity: now(),
    rememberMe,
    ip: getClientIP(),
  }
  // Authentication tokens are kept in this tab's session storage by the API client.

  addAuthAudit("LOGIN", user.id, user.username, `Successful login (${user.role})`, true)

  setState({
    loading: false,
    session,
    currentUser: user,
    pendingOTP: false,
    pendingUserId: null,
    forcePasswordChange: user.mustChangePassword,
    sessionWarningVisible: false,
    lastError: null,
  })

  // Start inactivity timer
  startInactivityTimer()

  broadcastAuthChange()

  return { success: true }
}

// ── OTP Verification ────────────────────────────────────────────────
export async function verifyOTP(
  code: string,
  rememberMe: boolean
): Promise<{ success: boolean; error?: string }> {
  setState({ loading: true, lastError: null })
  await new Promise((r) => setTimeout(r, 500))

  const userId = state.pendingUserId
  if (!userId) {
    setState({ loading: false, lastError: "No pending OTP verification." })
    return { success: false, error: "No pending OTP verification." }
  }

  const otp = state.otps.find((o) => o.userId === userId)
  if (!otp) {
    setState({ loading: false, lastError: "OTP expired. Please login again." })
    return { success: false, error: "OTP expired. Please login again." }
  }

  // Check expiry
  if (new Date(otp.expiresAt).getTime() < Date.now()) {
    setState({
      loading: false,
      lastError: "OTP has expired. Please login again.",
      pendingOTP: false,
      pendingUserId: null,
    })
    return { success: false, error: "OTP has expired. Please login again." }
  }

  // Check attempts
  otp.attempts++
  if (otp.attempts > 3) {
    setState({
      loading: false,
      lastError: "Too many OTP attempts. Please login again.",
      pendingOTP: false,
      pendingUserId: null,
    })
    return { success: false, error: "Too many OTP attempts. Please login again." }
  }

  if (otp.code !== code.trim()) {
    saveJson(AUTH_KEYS.otps, state.otps)
    setState({ loading: false, lastError: `Invalid OTP. ${3 - otp.attempts} attempt(s) remaining.` })
    return { success: false, error: `Invalid OTP. ${3 - otp.attempts} attempt(s) remaining.` }
  }

  // OTP verified
  otp.verified = true
  saveJson(AUTH_KEYS.otps, state.otps)

  const user = state.users.find((u) => u.id === userId)
  if (!user) {
    setState({ loading: false, lastError: "User not found." })
    return { success: false, error: "User not found." }
  }

  addAuthAudit("OTP_VERIFIED", user.id, user.username, "OTP verified successfully", true)
  return await completeLogin(user, rememberMe)
}

// ── Resend OTP ──────────────────────────────────────────────────────
export function resendOTP(): string | null {
  const userId = state.pendingUserId
  if (!userId) return null

  const user = state.users.find((u) => u.id === userId)
  if (!user) return null

  const otpCode = generateOTP()
  const otp: OTPRecord = {
    userId: user.id,
    code: otpCode,
    expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    verified: false,
    attempts: 0,
  }
  const otps = [...state.otps.filter((o) => o.userId !== user.id), otp]
  saveJson(AUTH_KEYS.otps, otps)

  console.log(`[AUTH] New OTP for ${user.username}: ${otpCode}`)
  addAuthAudit("OTP_SENT", user.id, user.username, `OTP resent (demo: ${otpCode})`, true)
  setState({ otps })

  return otpCode
}

// ── Logout ──────────────────────────────────────────────────────────
export function logout(): void {
  if (state.currentUser) {
    addAuthAudit("LOGOUT", state.currentUser.id, state.currentUser.username, "User logged out", true)
  }
  clearTokens()
  stopInactivityTimer()
  setState({
    session: null,
    currentUser: null,
    pendingOTP: false,
    pendingUserId: null,
    forcePasswordChange: false,
    sessionWarningVisible: false,
    lastError: null,
  })
  broadcastAuthChange()
}

// ── Change Password ─────────────────────────────────────────────────
export async function changePassword(
  currentPassword: string,
  newPassword: string
): Promise<{ success: boolean; error?: string }> {
  if (!state.currentUser) return { success: false, error: "Not authenticated." }

  const strength = checkPasswordStrength(newPassword)
  if (strength.score < 2) {
    return { success: false, error: "New password is too weak. " + strength.feedback.join(", ") }
  }

  try { await authApi.changePassword(currentPassword, newPassword) }
  catch (error) { return { success: false, error: error instanceof Error ? error.message : "Password change failed" } }
  const user = { ...state.currentUser, mustChangePassword: false, updatedAt: now() }

  addAuthAudit("PASSWORD_CHANGE", user.id, user.username, "Password changed successfully", true)

  setState({
    currentUser: { ...user },
    forcePasswordChange: false,
  })

  broadcastAuthChange()

  return { success: true }
}

// ── Forgot Password (request reset) ────────────────────────────────
export async function requestPasswordReset(
  email: string
): Promise<{ success: boolean; message: string; otpCode?: string }> {
  await new Promise((r) => setTimeout(r, 800))

  const user = state.users.find((u) => u.email.toLowerCase() === email.toLowerCase().trim())

  // Always return success message to avoid user enumeration
  const successMsg = "If an account with that email exists, a password reset code has been sent."

  if (!user) {
    addAuthAudit("PASSWORD_RESET_REQUEST", undefined, email, "Password reset requested for unknown email", false)
    return { success: true, message: successMsg }
  }

  const otpCode = generateOTP()
  const otp: OTPRecord = {
    userId: user.id,
    code: otpCode,
    expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(), // 10 min
    verified: false,
    attempts: 0,
  }
  const otps = [...state.otps.filter((o) => o.userId !== user.id), otp]
  saveJson(AUTH_KEYS.otps, otps)
  setState({ otps })

  console.log(`[AUTH] Password reset OTP for ${user.email}: ${otpCode}`)
  addAuthAudit("PASSWORD_RESET_REQUEST", user.id, user.username, `Password reset OTP sent (demo: ${otpCode})`, true)

  return { success: true, message: successMsg, otpCode }
}

// ── Reset Password with OTP ─────────────────────────────────────────
export async function resetPasswordWithOTP(
  email: string,
  otpCode: string,
  newPassword: string
): Promise<{ success: boolean; error?: string }> {
  const user = state.users.find((u) => u.email.toLowerCase() === email.toLowerCase().trim())
  if (!user) return { success: false, error: "Invalid reset attempt." }

  const otp = state.otps.find((o) => o.userId === user.id)
  if (!otp || otp.code !== otpCode.trim()) {
    return { success: false, error: "Invalid or expired reset code." }
  }

  if (new Date(otp.expiresAt).getTime() < Date.now()) {
    return { success: false, error: "Reset code has expired. Please request a new one." }
  }

  const strength = checkPasswordStrength(newPassword)
  if (strength.score < 2) {
    return { success: false, error: "Password is too weak. " + strength.feedback.join(", ") }
  }

  user.passwordHash = await sha256(newPassword)
  user.mustChangePassword = false
  user.failedAttempts = 0
  user.locked = false
  user.lockedUntil = undefined
  user.updatedAt = now()
  persistUsers()

  addAuthAudit("PASSWORD_RESET", user.id, user.username, "Password reset successfully via OTP", true)

  return { success: true }
}

// ── Admin User Management ───────────────────────────────────────────
export async function adminCreateUser(data: {
  username: string
  email: string
  fullName: string
  role: AuthRole
  district?: string
  password: string
}): Promise<{ success: boolean; error?: string }> {
  // Check permissions
  if (!state.currentUser || (state.currentUser.role !== "admin" && (state.currentUser.role as string) !== "super_admin")) {
    return { success: false, error: "Insufficient permissions. Admin access required." }
  }

  // Check duplicates
  if (state.users.some((u) => u.username.toLowerCase() === data.username.toLowerCase())) {
    return { success: false, error: "Username already exists." }
  }
  if (state.users.some((u) => u.email.toLowerCase() === data.email.toLowerCase())) {
    return { success: false, error: "Email already exists." }
  }

  const newUser: AuthUser = {
    id: generateId(),
    username: data.username,
    email: data.email,
    fullName: data.fullName,
    role: data.role,
    district: data.district,
    active: true,
    locked: false,
    failedAttempts: 0,
    passwordHash: await sha256(data.password),
    mustChangePassword: true, // Force change on first login
    createdAt: now(),
    updatedAt: now(),
  }

  try {
    const result = await usersApi.create({ username: data.username, email: data.email, full_name: data.fullName, role: data.role, password: data.password }) as Record<string, unknown>
    newUser.id = String(result.id)
  } catch (error) { return { success: false, error: error instanceof Error ? error.message : "User creation failed" } }

  const users = [...state.users, newUser]
  setState({ users })
  persistUsers()

  addAuthAudit("LOGIN", state.currentUser.id, state.currentUser.username, `Created user: ${data.username} (${data.role})`, true)

  return { success: true }
}

export async function adminUpdateUser(
  userId: string,
  updates: Partial<Pick<AuthUser, "fullName" | "email" | "role" | "district" | "active" | "accountStatus">>
): Promise<{ success: boolean; error?: string }> {
  if (!state.currentUser || (state.currentUser.role !== "admin" && (state.currentUser.role as string) !== "super_admin")) {
    return { success: false, error: "Insufficient permissions. Admin access required." }
  }

  const idx = state.users.findIndex((u) => u.id === userId)
  if (idx === -1) return { success: false, error: "User not found." }

  const old = state.users[idx]
  const roleChanged = updates.role && updates.role !== old.role

  try {
    if (updates.accountStatus) await usersApi.updateStatus(userId, updates.accountStatus)
    else await usersApi.update(userId, { full_name: updates.fullName, email: updates.email, role: updates.role, is_active: updates.active })
  }
  catch (error) { return { success: false, error: error instanceof Error ? error.message : "User update failed" } }

  const updated = { ...old, ...updates, updatedAt: now() }
  const users = [...state.users]
  users[idx] = updated
  setState({ users })
  persistUsers()

  if (roleChanged) {
    addAuthAudit("ROLE_CHANGE", old.id, old.username, `Role changed: ${old.role} → ${updates.role}`, true)
  }

  return { success: true }
}

export async function adminDeleteUser(userId: string): Promise<{ success: boolean; error?: string }> {
  if (!state.currentUser || (state.currentUser.role !== "admin" && (state.currentUser.role as string) !== "super_admin")) {
    return { success: false, error: "Insufficient permissions. Admin access required." }
  }

  const user = state.users.find((u) => u.id === userId)
  if (!user) return { success: false, error: "User not found." }

  if (user.id === state.currentUser.id) {
    return { success: false, error: "Cannot delete your own account." }
  }

  try { await usersApi.delete(userId) }
  catch (error) { return { success: false, error: error instanceof Error ? error.message : "User deactivation failed" } }
  setState({ users: state.users.filter((u) => u.id !== userId) })
  persistUsers()

  return { success: true }
}

export async function adminResetPassword(
  userId: string,
  newPassword: string
): Promise<{ success: boolean; error?: string }> {
  if (!state.currentUser || (state.currentUser.role !== "admin" && (state.currentUser.role as string) !== "super_admin")) {
    return { success: false, error: "Insufficient permissions. Admin access required." }
  }

  const idx = state.users.findIndex((u) => u.id === userId)
  if (idx === -1) return { success: false, error: "User not found." }

  try { await usersApi.resetPassword(userId, newPassword) }
  catch (error) { return { success: false, error: error instanceof Error ? error.message : "Password reset failed" } }

  const users = [...state.users]
  users[idx] = {
    ...users[idx],
    passwordHash: await sha256(newPassword),
    mustChangePassword: true,
    failedAttempts: 0,
    locked: false,
    lockedUntil: undefined,
    updatedAt: now(),
  }
  setState({ users })
  persistUsers()

  addAuthAudit("PASSWORD_RESET", state.currentUser.id, state.currentUser.username, `Admin reset password for: ${users[idx].username}`, true)

  return { success: true }
}

// ── Persistence ─────────────────────────────────────────────────────
function persistUsers() {
  saveJson(AUTH_KEYS.users, state.users)
}

// ── Inactivity Timer ────────────────────────────────────────────────
let _inactivityTimer: ReturnType<typeof setTimeout> | null = null
let _warningTimer: ReturnType<typeof setTimeout> | null = null
const INACTIVITY_TIMEOUT = 20 * 60 * 1000   // 20 minutes
const WARNING_BEFORE = 2 * 60 * 1000         // Show warning 2 min before

function startInactivityTimer() {
  stopInactivityTimer()

  // Warning at 18 min
  _warningTimer = setTimeout(() => {
    setState({ sessionWarningVisible: true })
  }, INACTIVITY_TIMEOUT - WARNING_BEFORE)

  // Logout at 20 min
  _inactivityTimer = setTimeout(() => {
    if (state.currentUser) {
      addAuthAudit("SESSION_EXPIRED", state.currentUser.id, state.currentUser.username, "Session expired due to inactivity", false)
    }
    logout()
  }, INACTIVITY_TIMEOUT)
}

function stopInactivityTimer() {
  if (_inactivityTimer) {
    clearTimeout(_inactivityTimer)
    _inactivityTimer = null
  }
  if (_warningTimer) {
    clearTimeout(_warningTimer)
    _warningTimer = null
  }
}

export function extendSession() {
  if (!state.session || !state.currentUser) return

  const session = {
    ...state.session,
    expiresAt: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
    lastActivity: now(),
  }
  // API access tokens are refreshed by apiClient; no browser-persisted session state.
  setState({ session, sessionWarningVisible: false })
  startInactivityTimer()
}

// Track user activity
if (typeof window !== "undefined") {
  const resetActivity = () => {
    if (state.session && state.currentUser && !state.sessionWarningVisible) {
      extendSession()
    }
  }

  // Debounce activity tracking
  let _activityTimeout: ReturnType<typeof setTimeout> | null = null
  const debouncedActivity = () => {
    if (_activityTimeout) clearTimeout(_activityTimeout)
    _activityTimeout = setTimeout(resetActivity, 30000) // Only reset every 30s of activity
  }

  window.addEventListener("mousemove", debouncedActivity, { passive: true })
  window.addEventListener("keydown", debouncedActivity, { passive: true })
  window.addEventListener("click", debouncedActivity, { passive: true })
  window.addEventListener("scroll", debouncedActivity, { passive: true })
}

// ── Permission Helpers ──────────────────────────────────────────────
export function getCurrentPermissions(): RolePermissions | null {
  if (!state.currentUser) return null
  return ROLE_PERMISSIONS[state.currentUser.role]
}

export function hasPermission(perm: keyof RolePermissions): boolean {
  const perms = getCurrentPermissions()
  if (!perms) return false
  return perms[perm] === true
}

export function isAuthenticated(): boolean {
  return state.session !== null && state.currentUser !== null
}

// ── React Hook ──────────────────────────────────────────────────────
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getState() {
  return state
}

export function useAuthStore(): AuthState {
  return useSyncExternalStore(subscribe, getState, getState)
}

export function getAuthState(): AuthState {
  return state
}

/**
 * Convenient 1-click login for Viewer testing credentials.
 */
export async function quickLoginAsViewer(rememberMe = false): Promise<{ success: boolean; error?: string }> {
  return { success: false, error: "Viewer accounts must be provisioned by a system administrator." }
}
