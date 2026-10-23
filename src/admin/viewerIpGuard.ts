// ── Viewer IP Access Limit Guard ───────────────────────────────────────
// Enforces policy: Only ONE active viewer session per public IP address at a time.
// Features:
// - Automatic public IP detection (with fallback to local/network IP)
// - Heartbeat mechanism with 30-second TTL (graceful recovery if tab closes)
// - Shared network & changing IP support with "Take Over Session"
// - Cross-tab real-time synchronization via BroadcastChannel
// - Full bypass for authenticated Admins

import { AUTH_CONFIG } from "./authTypes"

export interface ViewerSessionRecord {
  sessionId: string
  ip: string
  claimedAt: number
  lastHeartbeat: number
  userAgent: string
}

export interface ViewerIPStatus {
  ip: string
  isBlocked: boolean
  currentSessionId: string
  activeSessionId: string | null
  lastChecked: number
  message?: string
  isDetectingIP: boolean
}

const STORAGE_KEY = "cg-viewer-active-sessions"
const SESSION_KEY = "cg-viewer-session-id"
const HEARTBEAT_INTERVAL_MS = 10_000   // Heartbeat every 10s
const LEASE_TTL_MS = 30_000             // Stale after 30s of no heartbeat

// Get or create unique session ID for this browser tab/window
export function getViewerSessionId(): string {
  try {
    let id = sessionStorage.getItem(SESSION_KEY)
    if (!id) {
      id = `v_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
      sessionStorage.setItem(SESSION_KEY, id)
    }
    return id
  } catch {
    return `v_${Date.now()}`
  }
}

// Cached public IP in memory
let _cachedIP = "127.0.0.1"
let _isDetecting = false

export async function detectPublicIP(): Promise<string> {
  if (_cachedIP !== "127.0.0.1" && _cachedIP) return _cachedIP
  if (_isDetecting) return _cachedIP

  _isDetecting = true
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 2500)
    const res = await fetch("https://api.ipify.org?format=json", {
      signal: controller.signal,
      cache: "no-store",
    })
    clearTimeout(timer)
    if (res.ok) {
      const data = await res.json()
      if (data?.ip) {
        _cachedIP = String(data.ip).trim()
      }
    }
  } catch {
    // Fallback gracefully to simulated or network IP
    _cachedIP = "127.0.0.1"
  } finally {
    _isDetecting = false
  }
  return _cachedIP
}

function loadSessionRegistry(): Record<string, ViewerSessionRecord> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    return JSON.parse(raw)
  } catch {
    return {}
  }
}

function saveSessionRegistry(registry: Record<string, ViewerSessionRecord>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(registry))
  } catch (err) {
    console.warn("[ViewerIPGuard] Failed to save registry", err)
  }
}

// Clean stale sessions older than TTL
function cleanStaleSessions(registry: Record<string, ViewerSessionRecord>, now: number): Record<string, ViewerSessionRecord> {
  const cleaned: Record<string, ViewerSessionRecord> = {}
  for (const [ip, session] of Object.entries(registry)) {
    if (now - session.lastHeartbeat < LEASE_TTL_MS) {
      cleaned[ip] = session
    }
  }
  return cleaned
}

// State
let status: ViewerIPStatus = {
  ip: "127.0.0.1",
  isBlocked: false,
  currentSessionId: getViewerSessionId(),
  activeSessionId: null,
  lastChecked: Date.now(),
  isDetectingIP: false,
}

const listeners = new Set<(s: ViewerIPStatus) => void>()
function emit() {
  for (const listener of listeners) {
    listener(status)
  }
}

// Broadcast channel for instantaneous cross-tab communication
let broadcast: BroadcastChannel | null = null
try {
  broadcast = new BroadcastChannel("cg_viewer_ip_sync")
  broadcast.onmessage = (event) => {
    const data = event.data
    if (!data) return

    if (data.type === "TAKEOVER" && data.ip === status.ip) {
      // Another tab on the same IP claimed the lease
      if (data.newSessionId !== status.currentSessionId) {
        status = {
          ...status,
          isBlocked: true,
          activeSessionId: data.newSessionId,
          message: "Another window or device on your network has taken over the active viewer session.",
        }
        emit()
      }
    } else if (data.type === "RELEASED" && data.ip === status.ip) {
      // Re-evaluate lease availability
      evaluateViewerAccess()
    }
  }
} catch {
  // BroadcastChannel not available in all environments
}

// Listen to storage events for cross-browser synchronization
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY) {
      evaluateViewerAccess()
    }
  })

  // Detect network reconnection / IP changes
  window.addEventListener("online", async () => {
    _cachedIP = "127.0.0.1" // Reset to re-detect
    await detectPublicIP()
    evaluateViewerAccess()
  })
}

// ── Heartbeat Runner ────────────────────────────────────────────────
let heartbeatTimer: NodeJS.Timeout | null = null

function startHeartbeat() {
  if (heartbeatTimer) clearInterval(heartbeatTimer)
  heartbeatTimer = setInterval(() => {
    if (!AUTH_CONFIG.ENFORCE_SINGLE_VIEWER_PER_IP) return
    if (status.isBlocked) return

    const now = Date.now()
    const registry = loadSessionRegistry()
    const active = registry[status.ip]

    if (active && active.sessionId === status.currentSessionId) {
      // Refresh lease
      active.lastHeartbeat = now
      saveSessionRegistry(registry)
    } else {
      // Lost lease
      evaluateViewerAccess()
    }
  }, HEARTBEAT_INTERVAL_MS)
}

// ── Evaluate & Claim ────────────────────────────────────────────────
export async function evaluateViewerAccess(forceClaim = false): Promise<ViewerIPStatus> {
  if (!AUTH_CONFIG.ENFORCE_SINGLE_VIEWER_PER_IP) {
    status = {
      ...status,
      isBlocked: false,
    }
    emit()
    return status
  }

  const mySessionId = getViewerSessionId()
  const now = Date.now()
  const ip = await detectPublicIP()

  let registry = loadSessionRegistry()
  registry = cleanStaleSessions(registry, now)

  const existing = registry[ip]

  if (forceClaim) {
    // User explicitly requested "Take Over Session"
    registry[ip] = {
      sessionId: mySessionId,
      ip,
      claimedAt: now,
      lastHeartbeat: now,
      userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
    }
    saveSessionRegistry(registry)

    // Notify other tabs
    try {
      broadcast?.postMessage({
        type: "TAKEOVER",
        ip,
        newSessionId: mySessionId,
      })
    } catch {
      // Ignore
    }

    status = {
      ip,
      isBlocked: false,
      currentSessionId: mySessionId,
      activeSessionId: mySessionId,
      lastChecked: now,
      message: undefined,
      isDetectingIP: false,
    }
    emit()
    startHeartbeat()
    return status
  }

  if (!existing || existing.sessionId === mySessionId) {
    // No active session or we already own the lease
    registry[ip] = {
      sessionId: mySessionId,
      ip,
      claimedAt: existing ? existing.claimedAt : now,
      lastHeartbeat: now,
      userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
    }
    saveSessionRegistry(registry)

    status = {
      ip,
      isBlocked: false,
      currentSessionId: mySessionId,
      activeSessionId: mySessionId,
      lastChecked: now,
      message: undefined,
      isDetectingIP: false,
    }
    emit()
    startHeartbeat()
    return status
  }

  // Another session on the same IP holds the active lease (< 30s heartbeat)
  status = {
    ip,
    isBlocked: true,
    currentSessionId: mySessionId,
    activeSessionId: existing.sessionId,
    lastChecked: now,
    message: "Another viewer session is currently active on your network (IP: " + ip + "). Only one simultaneous viewer is permitted per IP address.",
    isDetectingIP: false,
  }
  emit()
  return status
}

// Release lease (e.g. on Admin login or window unload)
export function releaseViewerSession(): void {
  try {
    const mySessionId = getViewerSessionId()
    const registry = loadSessionRegistry()
    if (registry[status.ip]?.sessionId === mySessionId) {
      delete registry[status.ip]
      saveSessionRegistry(registry)
      broadcast?.postMessage({
        type: "RELEASED",
        ip: status.ip,
      })
    }
  } catch {
    // Ignore
  }
}

// React subscription hook
export function subscribeViewerIP(callback: () => void): () => void {
  listeners.add(callback)
  return () => {
    listeners.delete(callback)
  }
}

export function getViewerIPSnapshot(): ViewerIPStatus {
  return status
}

// Auto-release on page unload
if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", () => {
    releaseViewerSession()
  })
}
