import { useState } from "react"
import { authApi } from "../lib/apiClient"

export default function RegistrationPage({ onBack }: { onBack: () => void }) {
  const [form, setForm] = useState({ organization_type: "FPO", organization_name: "", email: "", password: "", registration_number: "", legal_form: "Cooperative Society" })
  const [message, setMessage] = useState("")
  const [registered, setRegistered] = useState(false)
  const [busy, setBusy] = useState(false)
  const update = (key: keyof typeof form, value: string) => setForm((old) => ({ ...old, [key]: value }))
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("")
    try {
      await authApi.register({
        ...form,
        // Compatibility with API instances still running the previous
        // registration schema, which required these fields.
        username: form.email.trim().toLowerCase(),
        full_name: form.organization_name.trim(),
        district: "Not provided",
        additional_info: `Legal form: ${form.legal_form}`,
      })
      setRegistered(true)
      setMessage("Your account is ready. Sign in now to complete your organization profile while verification is pending.")
    } catch (error) {
      const reason = error instanceof Error ? error.message : ""
      setMessage(/502|bad gateway|failed to fetch/i.test(reason)
        ? "Registration service is offline. Start the API and database, then try again."
        : reason || "Registration could not be submitted.")
    } finally { setBusy(false) }
  }
  return <main className="rbac-page"><div className="rbac-register-shell">
    <header className="rbac-register-top"><div className="rbac-register-brand"><span className="rbac-brand-mark">CG</span><span><strong>FPO &amp; APU Portal</strong><small>Chhattisgarh Agriculture Directory</small></span></div><button type="button" className="rbac-back" onClick={onBack}>← <span>Back to sign in</span></button></header>
    <div className="rbac-register-layout"><aside className="rbac-register-intro"><span className="rbac-kicker">ORGANIZATION ACCESS</span><h1>Bring your organization onto the platform.</h1><p>Create your account and start completing your organization profile right away. Admin verification happens separately.</p><div className="rbac-steps"><div><b>01</b><span><strong>Create account</strong><small>Register with your organization credentials.</small></span></div><div><b>02</b><span><strong>Complete your profile</strong><small>Add location, contact, capacity, production and supply details.</small></span></div><div><b>03</b><span><strong>Admin verification</strong><small>Track status and respond to any admin remarks.</small></span></div></div></aside>
      <form className="rbac-card rbac-register-card" onSubmit={submit}><div className="rbac-form-heading"><div><span className="rbac-kicker">NEW ACCOUNT</span><h2>Register your organization</h2></div><span className="rbac-required-note">* Required</span></div>
        <section className="rbac-form-section"><h3>Organization and account details</h3><div className="rbac-form-grid">
          <label>Organization type *<select value={form.organization_type} onChange={(e) => update("organization_type", e.target.value)}><option>FPO</option><option>APU</option></select></label>
          <label>Organization name *<input required value={form.organization_name} onChange={(e) => update("organization_name", e.target.value)} placeholder="Registered organization name" /></label>
          <label>Email address *<input required type="email" autoComplete="email" value={form.email} onChange={(e) => update("email", e.target.value)} placeholder="you@organization.org" /></label>
          <label>Password *<input required type="password" minLength={8} autoComplete="new-password" value={form.password} onChange={(e) => update("password", e.target.value)} placeholder="At least 8 characters" /></label>
          <label>Registration number *<input required value={form.registration_number} onChange={(e) => update("registration_number", e.target.value)} placeholder="Registration or CIN number" /></label>
          <label>Legal form *<select value={form.legal_form} onChange={(e) => update("legal_form", e.target.value)}><option>Cooperative Society</option><option>Registered Company</option></select></label>
        </div></section>
        {message && <div className={`rbac-message ${registered ? "rbac-success" : "rbac-error"}`} role="status">{message}</div>}
        {registered ? <button type="button" className="rbac-primary rbac-register-submit" onClick={onBack}>Go to sign in <span aria-hidden="true">→</span></button> : <button className="rbac-primary rbac-register-submit" disabled={busy}>{busy ? "Creating account…" : "Create account"}<span aria-hidden="true">→</span></button>}
        <p className="rbac-consent">Your account works while organization verification is pending. Your organization will be marked unverified until an administrator reviews it.</p>
      </form>
    </div>
    <footer className="rbac-register-footer">CG FPO &amp; APU Portal <span>·</span> Secure organization registration</footer>
  </div></main>
}
