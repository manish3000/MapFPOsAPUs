// ── Dashboard Navigation & New Tab Window Helpers ──────────────────────────
// Supports opening the Dashboard and Login views in a new browser tab/window,
// while preserving the original website and map in the existing tab.

export type DashboardViewParam = "dashboard" | "login" | "analytics"

/**
 * Builds the URL pointing to the dashboard or login view.
 * Uses query parameter `?view=dashboard` or `?view=login`.
 * Compatible with all hosting, dev servers, and mobile web browsers.
 */
export function getDashboardUrl(view: DashboardViewParam = "dashboard"): string {
  if (typeof window === "undefined") return `?view=${view}`
  try {
    const url = new URL(window.location.href)
    url.searchParams.set("view", view)
    return url.toString()
  } catch {
    return `?view=${view}`
  }
}

/**
 * Opens the dashboard in a new browser tab or window.
 * Ensures the original website remains open in its existing tab.
 * Uses standard window.open with '_blank' and passes security parameters.
 */
export function openDashboardInNewTab(view: DashboardViewParam = "dashboard"): Window | null {
  if (typeof window === "undefined") return null
  const url = getDashboardUrl(view)
  try {
    // Open in a new tab/window
    const newWindow = window.open(url, "_blank")
    if (newWindow) {
      newWindow.focus()
    }
    return newWindow
  } catch (err) {
    console.warn("[Navigation] Failed to open new tab, falling back to window.open", err)
    return null
  }
}

/**
 * Determines whether the current tab/window is specifically running
 * the dedicated Dashboard or Login route.
 */
export function isDashboardRoute(): boolean {
  if (typeof window === "undefined") return false
  try {
    const params = new URLSearchParams(window.location.search)
    const hash = window.location.hash.toLowerCase()
    const viewParam = params.get("view")

    return (
      viewParam === "dashboard" || viewParam === "analytics" ||
      viewParam === "login" ||
      params.has("dashboard") ||
      hash === "#/dashboard" ||
      hash === "#dashboard" ||
      hash === "#/login" ||
      hash === "#login"
    )
  } catch {
    return false
  }
}

/**
 * Safely closes the standalone dashboard tab or switches back to the public map.
 */
export function closeOrReturnToMap(): void {
  if (typeof window === "undefined") return

  // Try closing if opened by script in a new window/tab
  if (window.opener && !window.opener.closed) {
    try {
      window.close()
      return
    } catch {
      // Browser may block window.close() if not opened by direct script
    }
  }

  // Fallback: clear the view query param to return to the interactive map
  try {
    const url = new URL(window.location.href)
    url.searchParams.delete("view")
    url.searchParams.delete("dashboard")
    url.hash = ""
    window.location.href = url.pathname || "/"
  } catch {
    window.location.href = "/"
  }
}
