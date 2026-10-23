// ── Viewer IP Access Limit Modal ──────────────────────────────────────
// Displays a friendly, responsive warning when multiple viewer sessions
// attempt to access the dashboard from the same public IP address.
// Provides a "Take Over Session" button to gracefully handle shared networks.

import { useState } from "react"
import { evaluateViewerAccess } from "./viewerIpGuard"
import type { ViewerIPStatus } from "./viewerIpGuard"
import Icon from "../components/common/Icon"

interface ViewerIPLimitModalProps {
  status: ViewerIPStatus
  onAdminLoginClick: () => void
}

export default function ViewerIPLimitModal({
  status,
  onAdminLoginClick,
}: ViewerIPLimitModalProps) {
  const [loading, setLoading] = useState(false)

  if (!status.isBlocked) return null

  const handleTakeover = async () => {
    setLoading(true)
    await evaluateViewerAccess(true) // Force takeover
    setLoading(false)
  }

  const handleCheck = async () => {
    setLoading(true)
    await evaluateViewerAccess(false)
    setLoading(false)
  }

  return (
    <div className="viewer-ip-overlay">
      <div className="viewer-ip-modal">
        <div className="viewer-ip-icon">
          <span>🌐</span>
        </div>

        <h2 className="viewer-ip-title">Active Viewer Session on this Network</h2>

        <div className="viewer-ip-badge">
          <span>Public IP:</span>
          <strong>{status.ip}</strong>
        </div>

        <p className="viewer-ip-desc">
          To maintain server stability and resource fairness during the testing phase,
          only <strong>one simultaneous viewer session</strong> is permitted per public IP address.
        </p>

        <div className="viewer-ip-info-box">
          <Icon name="help" size={14} />
          <span>
            Another window, browser, or device on your network is currently viewing the dashboard.
            If you are on a shared Wi-Fi or have another tab open, you can take over the session below.
          </span>
        </div>

        <div className="viewer-ip-actions">
          <button
            type="button"
            className="viewer-ip-btn viewer-ip-btn--takeover"
            onClick={handleTakeover}
            disabled={loading}
          >
            {loading ? "Claiming..." : "⚡ Take Over Active Session"}
          </button>

          <button
            type="button"
            className="viewer-ip-btn viewer-ip-btn--retry"
            onClick={handleCheck}
            disabled={loading}
          >
            🔄 Check Availability
          </button>
        </div>

        <div className="viewer-ip-divider">
          <span>OR</span>
        </div>

        <div className="viewer-ip-admin-link">
          <button
            type="button"
            className="viewer-ip-admin-btn"
            onClick={onAdminLoginClick}
          >
            <Icon name="lock" size={13} />
            <span>Sign In as Admin (Unrestricted Access)</span>
          </button>
        </div>
      </div>
    </div>
  )
}
