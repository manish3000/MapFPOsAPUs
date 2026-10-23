// ── Session Timeout Warning ─────────────────────────────────────────
// Shows a warning popup 2 minutes before auto-logout, with an option
// to extend the session or log out immediately.

import { useState, useEffect } from "react"
import { useAuthStore, extendSession, logout } from "./authStore"

export default function SessionTimeoutWarning() {
  const auth = useAuthStore()
  const [countdown, setCountdown] = useState(120)

  useEffect(() => {
    if (!auth.sessionWarningVisible) {
      setCountdown(120)
      return
    }

    const timer = setInterval(() => {
      setCountdown((c) => {
        if (c <= 1) {
          clearInterval(timer)
          return 0
        }
        return c - 1
      })
    }, 1000)

    return () => clearInterval(timer)
  }, [auth.sessionWarningVisible])

  if (!auth.sessionWarningVisible) return null

  const minutes = Math.floor(countdown / 60)
  const seconds = countdown % 60

  return (
    <div className="session-warn-overlay">
      <div className="session-warn-modal">
        <div className="session-warn-icon">⏳</div>
        <h2>Session Expiring Soon</h2>
        <p>
          Your session will expire in{" "}
          <strong>
            {minutes}:{seconds.toString().padStart(2, "0")}
          </strong>{" "}
          due to inactivity.
        </p>
        <p className="session-warn-sub">
          Click "Stay Signed In" to extend your session, or "Log Out" to end it now.
        </p>
        <div className="session-warn-actions">
          <button className="admin-btn admin-btn--ghost" onClick={logout}>
            Log Out
          </button>
          <button className="admin-btn admin-btn--primary" onClick={extendSession}>
            Stay Signed In
          </button>
        </div>
      </div>
    </div>
  )
}
