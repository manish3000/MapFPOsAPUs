// ── Dashboard Settings Tab ──────────────────────────────────────────
import { useState } from "react"
import { useAdminStore, updateSettings, resetAllData, addSeedData, clearSeedData, clearOriginalData } from "../adminStore"
import type { DashboardSettings } from "../adminTypes"

export default function DashboardSettingsTab() {
  const { settings, fpos, apus } = useAdminStore()
  const [form, setForm] = useState<DashboardSettings>({ ...settings })
  const [saved, setSaved] = useState(false)
  const [resetConfirm, setResetConfirm] = useState(false)
  const [dataAction, setDataAction] = useState<"add-seed" | "delete-seed" | "delete-original" | null>(null)
  const [dataActionMessage, setDataActionMessage] = useState("")

  const handleSave = () => {
    updateSettings(form)
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
  }

  const handleReset = () => {
    resetAllData()
    setForm({ ...settings })
    setResetConfirm(false)
  }

  const confirmDataAction = async () => {
    if (!dataAction) return
    try {
      let seedCounts: { addedFpos: number; addedApus: number; updatedFpos: number; updatedApus: number } | undefined
      if (dataAction === "add-seed") seedCounts = await addSeedData()
      let deletedSeedCounts: { deletedFpos: number; deletedApus: number } | undefined
      if (dataAction === "delete-seed") deletedSeedCounts = await clearSeedData()
      let deletedOriginalCounts: { deletedFpos: number; deletedApus: number } | undefined
      if (dataAction === "delete-original") deletedOriginalCounts = await clearOriginalData()
      setDataActionMessage(dataAction === "delete-seed"
        ? `Deleted ${deletedSeedCounts?.deletedFpos ?? 0} seed FPOs and ${deletedSeedCounts?.deletedApus ?? 0} seed APUs.`
        : dataAction === "delete-original"
          ? `Deleted ${deletedOriginalCounts?.deletedFpos ?? 0} original FPOs and ${deletedOriginalCounts?.deletedApus ?? 0} original APUs.`
          : `Added/restored ${seedCounts?.addedFpos ?? 0} FPOs and ${seedCounts?.addedApus ?? 0} APUs. Refreshed ${seedCounts?.updatedFpos ?? 0} FPOs and ${seedCounts?.updatedApus ?? 0} APUs.`)
      setDataAction(null)
    } catch (error) {
      setDataActionMessage(error instanceof Error ? error.message : "Could not update data. Please try again.")
    }
  }

  const actionCopy = {
    "add-seed": { title: "Add feature-test seed data?", body: "Add or restore synthetic FPO and APU records covering matching, missing values, edge coordinates, health and lifecycle variations, and districts in nearby states. Existing active seed records will be refreshed; original records will be kept." },
    "delete-seed": { title: "Delete seed data?", body: "All demo FPO and APU records will be removed. Original records will be kept." },
    "delete-original": { title: "Delete original data?", body: "All non-seed FPO and APU records will be removed. This cannot be undone." },
  }

  return (
    <div className="admin-tab-content">
      <div className="settings-sections">
        {/* General */}
        <section className="settings-section">
          <h3 className="settings-section__title">🏷️ General</h3>
          <div className="admin-form-grid">
            <div className="admin-field admin-field--full">
              <label>Dashboard Title</label>
              <input
                value={form.dashboardTitle}
                onChange={(e) => setForm((f) => ({ ...f, dashboardTitle: e.target.value }))}
              />
            </div>
          </div>
        </section>

        {/* Map Settings */}
        <section className="settings-section">
          <h3 className="settings-section__title">🗺️ Map Configuration</h3>
          <div className="admin-form-grid">
            <div className="admin-field">
              <label>Default Map Center — Latitude</label>
              <input
                type="number"
                step="0.01"
                value={form.defaultMapCenter.lat}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    defaultMapCenter: { ...f.defaultMapCenter, lat: parseFloat(e.target.value) || 0 },
                  }))
                }
              />
            </div>
            <div className="admin-field">
              <label>Default Map Center — Longitude</label>
              <input
                type="number"
                step="0.01"
                value={form.defaultMapCenter.lng}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    defaultMapCenter: { ...f.defaultMapCenter, lng: parseFloat(e.target.value) || 0 },
                  }))
                }
              />
            </div>
            <div className="admin-field">
              <label>Default Zoom Level (1-18)</label>
              <input
                type="number"
                min={1}
                max={18}
                value={form.defaultZoom}
                onChange={(e) =>
                  setForm((f) => ({ ...f, defaultZoom: parseInt(e.target.value) || 7 }))
                }
              />
            </div>
          </div>
        </section>

        {/* Data Settings */}
        <section className="settings-section">
          <h3 className="settings-section__title">📊 Data & Upload</h3>
          <div className="admin-form-grid">
            <div className="admin-field">
              <label>Max Upload Rows</label>
              <input
                type="number"
                value={form.maxUploadRows}
                onChange={(e) =>
                  setForm((f) => ({ ...f, maxUploadRows: parseInt(e.target.value) || 5000 }))
                }
              />
            </div>
            <div className="admin-field admin-field--checkbox">
              <label>
                <input
                  type="checkbox"
                  checked={form.enableBorderDistricts}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, enableBorderDistricts: e.target.checked }))
                  }
                />
                <span>Enable Border Districts</span>
              </label>
            </div>
            <div className="admin-field admin-field--checkbox">
              <label>
                <input
                  type="checkbox"
                  checked={form.requireVerification}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, requireVerification: e.target.checked }))
                  }
                />
                <span>Require Verification for Public Display</span>
              </label>
            </div>
            <div className="admin-field admin-field--checkbox">
              <label>
                <input
                  type="checkbox"
                  checked={form.autoBackup}
                  onChange={(e) => setForm((f) => ({ ...f, autoBackup: e.target.checked }))}
                />
                <span>Auto Backup to Local Storage</span>
              </label>
            </div>
            <div className="admin-field admin-field--checkbox">
              <label>
                <input
                  type="checkbox"
                  checked={form.maintenanceMode}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, maintenanceMode: e.target.checked }))
                  }
                />
                <span>🔧 Maintenance Mode (disables public access)</span>
              </label>
            </div>
          </div>
        </section>

        {/* Danger Zone */}
        <section className="settings-section">
          <h3 className="settings-section__title">Data Management</h3>
          <p>Seed data is marked as demo data. Original data includes imported and manually entered records.</p>
          <p className="settings-section__description">
            Current totals: {fpos.filter((record) => record.isSample).length} seed FPOs, {apus.filter((record) => record.isSample).length} seed APUs; {fpos.filter((record) => !record.isSample).length} original FPOs, {apus.filter((record) => !record.isSample).length} original APUs.
          </p>
          {dataActionMessage && <p role="status" className="settings-saved-msg">{dataActionMessage}</p>}
          <div className="admin-form-grid">
            <div className="admin-field admin-field--full" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button className="admin-btn admin-btn--primary" onClick={() => setDataAction("add-seed")}>Add Seed Data</button>
              <button className="admin-btn admin-btn--danger" onClick={() => setDataAction("delete-seed")}>Delete Seed Data</button>
              <button className="admin-btn admin-btn--danger" onClick={() => setDataAction("delete-original")}>Delete Original Data</button>
            </div>
          </div>
          <p>Add original data through the FPO/APU management tabs or Bulk Upload. New records created or imported there are saved as original data.</p>
        </section>

        {/* Danger Zone */}
        <section className="settings-section settings-section--danger">
          <h3 className="settings-section__title">⚠️ Danger Zone</h3>
          <p>Reset all data back to the original seed data. This will delete all custom records, users, and audit logs.</p>
          <button
            className="admin-btn admin-btn--danger"
            onClick={() => setResetConfirm(true)}
          >
            🔄 Reset All Data
          </button>
        </section>
      </div>

      <div className="settings-save-bar">
        {saved && <span className="settings-saved-msg">✓ Settings saved successfully!</span>}
        <button className="admin-btn admin-btn--primary" onClick={handleSave}>
          💾 Save Settings
        </button>
      </div>

      {resetConfirm && (
        <div className="admin-modal-overlay">
          <div className="admin-modal admin-modal--sm">
            <h3>⚠️ Reset All Data?</h3>
            <p>
              This will permanently delete all custom FPO/APU records, users, and audit logs,
              resetting to the original seed data. This cannot be undone.
            </p>
            <div className="admin-modal-actions">
              <button className="admin-btn admin-btn--ghost" onClick={() => setResetConfirm(false)}>
                Cancel
              </button>
              <button className="admin-btn admin-btn--danger" onClick={handleReset}>
                🔄 Confirm Reset
              </button>
            </div>
          </div>
        </div>
      )}
      {dataAction && (
        <div className="admin-modal-overlay">
          <div className="admin-modal admin-modal--sm">
            <h3>{actionCopy[dataAction].title}</h3>
            <p>{actionCopy[dataAction].body}</p>
            <div className="admin-modal-actions">
              <button type="button" className="admin-btn admin-btn--ghost" onClick={() => setDataAction(null)}>Cancel</button>
              <button type="button" className={dataAction === "add-seed" ? "admin-btn admin-btn--primary" : "admin-btn admin-btn--danger"} onClick={confirmDataAction}>Confirm</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
