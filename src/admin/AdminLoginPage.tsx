// ── Admin Login Page ────────────────────────────────────────────────
// Clean, responsive login screen with the green agricultural theme.
// Supports: login, OTP verification, forgot password, force password change.

import { useState, useEffect, useRef } from "react"
import {
  useAuthStore,
  login,
  verifyOTP,
  resendOTP,
  requestPasswordReset,
  resetPasswordWithOTP,
  changePassword,
  extendSession,
  logout,
  checkPasswordStrength,
  initAuth,
} from "./authStore"
import type { PasswordStrength } from "./authTypes"
import { AUTH_CONFIG } from "./authTypes"
import Icon from "../components/common/Icon"
import { authApi } from "../lib/apiClient"

type LoginView = "login" | "otp" | "forgot" | "forgot-otp" | "reset-password" | "force-change"

interface AdminLoginPageProps {
  onBackToMap: () => void
  onLoginSuccess: () => void
}

export default function AdminLoginPage({ onBackToMap, onLoginSuccess }: AdminLoginPageProps) {
  const auth = useAuthStore()

  const [view, setView] = useState<LoginView>("login")
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [rememberMe, setRememberMe] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  // OTP state
  const [otpCode, setOtpCode] = useState("")
  const [otpDemoCode, setOtpDemoCode] = useState<string | null>(null)

  // Forgot password state
  const [resetEmail, setResetEmail] = useState("")
  const [resetOtp, setResetOtp] = useState("")
  const [resetDemoOtp, setResetDemoOtp] = useState<string | null>(null)
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [pwStrength, setPwStrength] = useState<PasswordStrength | null>(null)

  // Force change password state
  const [currentPw, setCurrentPw] = useState("")
  const [forcePw, setForcePw] = useState("")
  const [forceConfirm, setForceConfirm] = useState("")
  const [forcePwStrength, setForcePwStrength] = useState<PasswordStrength | null>(null)

  const usernameRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)

  const fillLoginUsername = async (role: "admin" | "viewer") => {
    setError(null)
    setSuccess(null)
    setLoading(true)
    try {
      const credentials = await authApi.testCredentials()
      setUsername(credentials[role].username)
      setPassword(credentials[role].password)
      setSuccess(`Test ${role} credentials filled.`)
      requestAnimationFrame(() => passwordRef.current?.focus())
    } catch {
      setError("Test login autofill is disabled. Enable it only for local testing in the backend environment.")
    } finally {
      setLoading(false)
    }
  }

  // Init auth on mount
  useEffect(() => {
    initAuth()
  }, [])

  // If already authenticated and needs force change
  useEffect(() => {
    if (auth.currentUser && auth.forcePasswordChange) {
      setView("force-change")
    } else if (auth.currentUser && auth.session) {
      onLoginSuccess()
    }
  }, [auth.currentUser, auth.session, auth.forcePasswordChange, onLoginSuccess])

  // Focus username on mount
  useEffect(() => {
    if (view === "login") usernameRef.current?.focus()
  }, [view])

  // ── Login handler ─────────────────────────────────────────────────
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSuccess(null)

    if (!username.trim()) return setError("Please enter your username or email.")
    if (!password) return setError("Please enter your password.")

    setLoading(true)
    const result = await login(username, password, rememberMe)
    setLoading(false)

    if (result.requiresOTP) {
      setView("otp")
      setOtpDemoCode(null) // The code is in console
      return
    }

    if (!result.success) {
      setError(result.error || "Login failed.")
      return
    }

    // Direct redirect on successful login
    onLoginSuccess()
  }

  // ── Quick Viewer Login ────────────────────────────────────────────
  // ── OTP handler ───────────────────────────────────────────────────
  const handleOTP = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!otpCode.trim() || otpCode.trim().length !== 6) {
      return setError("Please enter the 6-digit OTP code.")
    }

    setLoading(true)
    const result = await verifyOTP(otpCode, rememberMe)
    setLoading(false)

    if (!result.success) {
      setError(result.error || "OTP verification failed.")
      return
    }
  }

  const handleResendOTP = () => {
    const code = resendOTP()
    if (code) {
      setOtpDemoCode(code)
      setSuccess("A new OTP has been sent. Check the console for the demo code.")
      setError(null)
    }
  }

  // ── Forgot Password handler ───────────────────────────────────────
  const handleForgotRequest = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!resetEmail.trim()) return setError("Please enter your email address.")

    setLoading(true)
    const result = await requestPasswordReset(resetEmail)
    setLoading(false)

    if (result.success) {
      setResetDemoOtp(result.otpCode || null)
      setSuccess(result.message)
      setView("forgot-otp")
    }
  }

  const handleResetWithOTP = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!resetOtp.trim()) return setError("Please enter the reset code.")
    if (!newPassword) return setError("Please enter a new password.")
    if (newPassword !== confirmPassword) return setError("Passwords do not match.")

    setLoading(true)
    const result = await resetPasswordWithOTP(resetEmail, resetOtp, newPassword)
    setLoading(false)

    if (!result.success) {
      setError(result.error || "Reset failed.")
      return
    }

    setSuccess("Password reset successfully! You can now login with your new password.")
    setTimeout(() => {
      setView("login")
      setResetEmail("")
      setResetOtp("")
      setNewPassword("")
      setConfirmPassword("")
      setResetDemoOtp(null)
      setSuccess(null)
    }, 2000)
  }

  // ── Force Change Password handler ─────────────────────────────────
  const handleForceChange = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!currentPw) return setError("Please enter your current password.")
    if (!forcePw) return setError("Please enter a new password.")
    if (forcePw !== forceConfirm) return setError("Passwords do not match.")

    setLoading(true)
    const result = await changePassword(currentPw, forcePw)
    setLoading(false)

    if (!result.success) {
      setError(result.error || "Password change failed.")
      return
    }

    setSuccess("Password changed! Redirecting...")
    setTimeout(() => onLoginSuccess(), 1500)
  }

  // ── Password strength tracking ────────────────────────────────────
  useEffect(() => {
    if (newPassword) setPwStrength(checkPasswordStrength(newPassword))
    else setPwStrength(null)
  }, [newPassword])

  useEffect(() => {
    if (forcePw) setForcePwStrength(checkPasswordStrength(forcePw))
    else setForcePwStrength(null)
  }, [forcePw])

  // ── Password strength bar ─────────────────────────────────────────
  const PasswordStrengthBar = ({ strength }: { strength: PasswordStrength | null }) => {
    if (!strength) return null
    return (
      <div className="login-pw-strength">
        <div className="login-pw-strength__bar">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="login-pw-strength__segment"
              style={{ background: i <= strength.score - 1 ? strength.color : "#e2e8f0" }}
            />
          ))}
        </div>
        <span className="login-pw-strength__label" style={{ color: strength.color }}>
          {strength.label}
        </span>
        {strength.feedback.length > 0 && (
          <ul className="login-pw-strength__feedback">
            {strength.feedback.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        )}
      </div>
    )
  }

  // ── Not initialized yet ───────────────────────────────────────────
  if (!auth.initialized) {
    return (
      <div className="login-page">
        <div className="login-card">
          <div className="login-loading-init">
            <div className="login-spinner" />
            <p>Initializing authentication...</p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="login-page">
      {/* Background decoration */}
      <div className="login-bg-pattern" />

      <div className="login-card">
        {/* Logo & Title */}
        <div className="login-brand">
          <div className="login-logo">
            <Icon name="leaf" size={24} />
          </div>
          <h1 className="login-title">CG FPO & APU Dashboard</h1>
          <p className="login-subtitle">Admin Portal — Secure Access</p>
        </div>

        {/* ── Login Form ─────────────────────────────────────────── */}
        {view === "login" && (
          <form onSubmit={handleLogin} className="login-form">
            <div className="login-field">
              <label htmlFor="login-username">Email or Username</label>
              <div className="login-input-wrap">
                <Icon name="users" size={16} />
                <input
                  id="login-username"
                  ref={usernameRef}
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Username or email"
                  autoComplete="username"
                  disabled={loading}
                />
              </div>
            </div>

            <div className="login-field">
              <label htmlFor="login-password">Password</label>
              <div className="login-input-wrap">
                <Icon name="lock" size={16} />
                <input
                  id="login-password"
                  ref={passwordRef}
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  disabled={loading}
                />
                <button
                  type="button"
                  className="login-toggle-pw"
                  onClick={() => setShowPassword(!showPassword)}
                  tabIndex={-1}
                  title={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? "🙈" : "👁️"}
                </button>
              </div>
            </div>

            <div className="login-options">
              <label className="login-remember">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                <span>Remember me</span>
              </label>
              <button type="button" className="login-forgot-link" onClick={() => setError("Contact your system administrator to reset your password.")}>Forgot password?</button>
            </div>

            {error && <div className="login-error">{error}</div>}
            {success && <div className="login-success">{success}</div>}

            <button type="submit" className="login-submit" disabled={loading}>
              {loading ? (
                <>
                  <span className="login-spinner login-spinner--sm" />
                  Signing in...
                </>
              ) : (
                <>
                  <Icon name="lock" size={15} />
                  Sign In
                </>
              )}
            </button>

            <div className="login-testing-box">
              <div className="login-testing-header">
                <span className="login-testing-badge">🧪 Testing Phase Authentication</span>
                <span className="login-testing-mode">{AUTH_CONFIG.TESTING_MODE ? "Direct Login (No OTP)" : "Production (OTP Required)"}</span>
              </div>

              {/* Admin Role Card */}
              <div className="login-role-card login-role-card--admin">
                <div className="login-role-card__top">
                  <div className="login-role-title">
                    <span className="login-role-tag login-role-tag--admin">Admin</span>
                    <strong>Full Permissions</strong>
                  </div>
                  <button
                    type="button"
                    className="login-autofill-btn"
                    onClick={() => fillLoginUsername("admin")}
                    title="Fill the configured admin username"
                  >
                    ⚡ Autofill Admin
                  </button>
                </div>
                <div className="login-role-creds">
                  <div>
                    <small>User / Email:</small>
                    <code>Disposable testing account</code>
                  </div>
                  <div>
                    <small>Password:</small>
                    <code>Filled only when backend testing is enabled</code>
                  </div>
                </div>
                <p className="login-role-desc">
                  Direct login with full permissions to manage FPOs, APUs, CSV/Excel imports, records, maps, users & settings.
                </p>
              </div>

              {/* Viewer Role Card */}
              <div className="login-role-card login-role-card--viewer">
                <div className="login-role-card__top">
                  <div className="login-role-title">
                    <span className="login-role-tag login-role-tag--viewer">Viewer</span>
                    <strong>Public Read-Only</strong>
                  </div>
                  <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="login-autofill-btn"
                      onClick={() => fillLoginUsername("viewer")}
                      title="Fill the viewer username"
                    >
                      ⚡ Autofill Viewer
                    </button>
                    <button
                      type="button"
                      className="login-public-btn"
                      onClick={() => fillLoginUsername("viewer")}
                      disabled={loading}
                      title="Fill the viewer username, then enter its password"
                    >
                      🔑 Fill Viewer Login
                    </button>
                  </div>
                </div>
                <div className="login-role-creds">
                  <div>
                    <small>User / Email:</small>
                    <code>Disposable testing account</code>
                  </div>
                  <div>
                    <small>Password:</small>
                    <code>Filled only when backend testing is enabled</code>
                  </div>
                </div>
                <p className="login-role-desc">
                  Open dashboard with role-based read-only permissions across FPOs & APUs without edit/delete rights.
                </p>
              </div>
            </div>
          </form>
        )}

        {/* ── OTP Verification ───────────────────────────────────── */}
        {view === "otp" && (
          <form onSubmit={handleOTP} className="login-form">
            <div className="login-otp-header">
              <span className="login-otp-icon">🔐</span>
              <h2>Two-Factor Authentication</h2>
              <p>
                A 6-digit code has been sent to your registered email.
                <br />
                <small style={{ color: "var(--muted)" }}>
                  (Check browser console for demo OTP)
                </small>
              </p>
            </div>

            <div className="login-field">
              <label htmlFor="otp-input">Enter OTP Code</label>
              <div className="login-input-wrap login-input-wrap--otp">
                <input
                  id="otp-input"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="000000"
                  autoFocus
                  style={{ textAlign: "center", letterSpacing: "0.5em", fontSize: 20, fontWeight: 700 }}
                />
              </div>
            </div>

            {otpDemoCode && (
              <div className="login-info">
                Demo OTP: <strong>{otpDemoCode}</strong>
              </div>
            )}

            {error && <div className="login-error">{error}</div>}
            {success && <div className="login-success">{success}</div>}

            <button type="submit" className="login-submit" disabled={loading}>
              {loading ? (
                <>
                  <span className="login-spinner login-spinner--sm" /> Verifying...
                </>
              ) : (
                "Verify OTP"
              )}
            </button>

            <div className="login-otp-actions">
              <button type="button" className="login-link-btn" onClick={handleResendOTP}>
                Resend Code
              </button>
              <button
                type="button"
                className="login-link-btn"
                onClick={() => {
                  setView("login")
                  setOtpCode("")
                  setError(null)
                }}
              >
                ← Back to Login
              </button>
            </div>
          </form>
        )}

        {/* ── Forgot Password ────────────────────────────────────── */}
        {view === "forgot" && (
          <form onSubmit={handleForgotRequest} className="login-form">
            <div className="login-otp-header">
              <span className="login-otp-icon">🔑</span>
              <h2>Reset Password</h2>
              <p>Enter your registered email address and we will send you a reset code.</p>
            </div>

            <div className="login-field">
              <label htmlFor="reset-email">Email Address</label>
              <div className="login-input-wrap">
                <Icon name="users" size={16} />
                <input
                  id="reset-email"
                  type="email"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="your@email.gov.in"
                  autoFocus
                />
              </div>
            </div>

            {error && <div className="login-error">{error}</div>}
            {success && <div className="login-success">{success}</div>}

            <button type="submit" className="login-submit" disabled={loading}>
              {loading ? (
                <>
                  <span className="login-spinner login-spinner--sm" /> Sending...
                </>
              ) : (
                "Send Reset Code"
              )}
            </button>

            <button
              type="button"
              className="login-link-btn"
              style={{ marginTop: 8, display: "block", textAlign: "center", width: "100%" }}
              onClick={() => {
                setView("login")
                setError(null)
                setSuccess(null)
              }}
            >
              ← Back to Login
            </button>
          </form>
        )}

        {/* ── Forgot Password — OTP + New Password ───────────────── */}
        {view === "forgot-otp" && (
          <form onSubmit={handleResetWithOTP} className="login-form">
            <div className="login-otp-header">
              <span className="login-otp-icon">🔑</span>
              <h2>Set New Password</h2>
              <p>Enter the reset code sent to your email and choose a new password.</p>
            </div>

            {resetDemoOtp && (
              <div className="login-info">
                Demo Reset Code: <strong>{resetDemoOtp}</strong>
              </div>
            )}

            <div className="login-field">
              <label htmlFor="reset-otp">Reset Code</label>
              <div className="login-input-wrap">
                <input
                  id="reset-otp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={resetOtp}
                  onChange={(e) => setResetOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="000000"
                  autoFocus
                  style={{ textAlign: "center", letterSpacing: "0.3em", fontWeight: 700 }}
                />
              </div>
            </div>

            <div className="login-field">
              <label htmlFor="new-pw">New Password</label>
              <div className="login-input-wrap">
                <Icon name="lock" size={16} />
                <input
                  id="new-pw"
                  type={showPassword ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Strong new password"
                />
                <button
                  type="button"
                  className="login-toggle-pw"
                  onClick={() => setShowPassword(!showPassword)}
                  tabIndex={-1}
                >
                  {showPassword ? "🙈" : "👁️"}
                </button>
              </div>
              <PasswordStrengthBar strength={pwStrength} />
            </div>

            <div className="login-field">
              <label htmlFor="confirm-pw">Confirm Password</label>
              <div className="login-input-wrap">
                <Icon name="check" size={16} />
                <input
                  id="confirm-pw"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm password"
                />
              </div>
              {confirmPassword && newPassword !== confirmPassword && (
                <small style={{ color: "#ef4444", fontSize: 11 }}>Passwords do not match</small>
              )}
            </div>

            {error && <div className="login-error">{error}</div>}
            {success && <div className="login-success">{success}</div>}

            <button type="submit" className="login-submit" disabled={loading}>
              {loading ? (
                <>
                  <span className="login-spinner login-spinner--sm" /> Resetting...
                </>
              ) : (
                "Reset Password"
              )}
            </button>

            <button
              type="button"
              className="login-link-btn"
              style={{ marginTop: 8, display: "block", textAlign: "center", width: "100%" }}
              onClick={() => {
                setView("login")
                setError(null)
                setSuccess(null)
              }}
            >
              ← Back to Login
            </button>
          </form>
        )}

        {/* ── Force Password Change ──────────────────────────────── */}
        {view === "force-change" && (
          <form onSubmit={handleForceChange} className="login-form">
            <div className="login-otp-header">
              <span className="login-otp-icon">🔄</span>
              <h2>Change Your Password</h2>
              <p>Your administrator requires you to set a new password before continuing.</p>
            </div>

            <div className="login-field">
              <label htmlFor="current-pw">Current Password</label>
              <div className="login-input-wrap">
                <Icon name="lock" size={16} />
                <input
                  id="current-pw"
                  type="password"
                  value={currentPw}
                  onChange={(e) => setCurrentPw(e.target.value)}
                  placeholder="Your current password"
                  autoFocus
                />
              </div>
            </div>

            <div className="login-field">
              <label htmlFor="force-new-pw">New Password</label>
              <div className="login-input-wrap">
                <Icon name="lock" size={16} />
                <input
                  id="force-new-pw"
                  type={showPassword ? "text" : "password"}
                  value={forcePw}
                  onChange={(e) => setForcePw(e.target.value)}
                  placeholder="Strong new password"
                />
                <button
                  type="button"
                  className="login-toggle-pw"
                  onClick={() => setShowPassword(!showPassword)}
                  tabIndex={-1}
                >
                  {showPassword ? "🙈" : "👁️"}
                </button>
              </div>
              <PasswordStrengthBar strength={forcePwStrength} />
            </div>

            <div className="login-field">
              <label htmlFor="force-confirm-pw">Confirm New Password</label>
              <div className="login-input-wrap">
                <Icon name="check" size={16} />
                <input
                  id="force-confirm-pw"
                  type="password"
                  value={forceConfirm}
                  onChange={(e) => setForceConfirm(e.target.value)}
                  placeholder="Confirm"
                />
              </div>
              {forceConfirm && forcePw !== forceConfirm && (
                <small style={{ color: "#ef4444", fontSize: 11 }}>Passwords do not match</small>
              )}
            </div>

            {error && <div className="login-error">{error}</div>}
            {success && <div className="login-success">{success}</div>}

            <button type="submit" className="login-submit" disabled={loading}>
              {loading ? (
                <>
                  <span className="login-spinner login-spinner--sm" /> Saving...
                </>
              ) : (
                "Set New Password"
              )}
            </button>

            <button
              type="button"
              className="login-link-btn"
              style={{ marginTop: 8, display: "block", textAlign: "center", width: "100%" }}
              onClick={() => {
                logout()
                setView("login")
              }}
            >
              Sign out instead
            </button>
          </form>
        )}

        {/* Back to public map */}
        <div className="login-footer">
          <button className="login-back-btn" onClick={onBackToMap}>
            <Icon name="map" size={14} />
            Back to Public Map
          </button>
        </div>
      </div>

      {/* Attribution */}
      <div className="login-attribution">
        CG Agriculture Department · Secure Admin Portal · © 2024
      </div>
    </div>
  )
}
