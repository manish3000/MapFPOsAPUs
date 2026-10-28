// ── Admin Data Store ─────────────────────────────────────────────────
// Centralized state management for admin dashboard with localStorage persistence,
// audit logging, and integration with public marker data.

import { useSyncExternalStore } from "react"
import type {
  FPORecord,
  APURecord,
  AdminUser,
  AuditLogEntry,
  DashboardSettings,
} from "./adminTypes"
import { markers as publicMarkers } from "../data/markers"
import type { MarkerItem } from "../types"
import { getAuthState } from "./authStore"
import { resolveMarkerCoordinates } from "../utils/geolocation"

export class AuthorizationError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
    this.name = "AuthorizationError"
  }
}

// Server-side / API authorization middleware guard:
// Blocks unauthorized mutations from non-admin users or unauthenticated callers
export function requireAdminAuth(actionName: string): void {
  const auth = getAuthState()
  if (!auth.session || !auth.currentUser) {
    console.error(`[API 401 Unauthorized] Attempted action: ${actionName}`)
    throw new AuthorizationError(401, `401 Unauthorized: Valid Admin session required to perform ${actionName}`)
  }
  const role = auth.currentUser.role
  if (role !== "admin" && role !== "super_admin") {
    console.error(`[API 403 Forbidden] Attempted action: ${actionName} by role: ${role}`)
    throw new AuthorizationError(403, `403 Forbidden: Admin privileges required to perform ${actionName}`)
  }
}

// ── Helpers ──────────────────────────────────────────────────────────
function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function now(): string {
  return new Date().toISOString()
}

export function computeAge(dateStr?: string): string {
  if (!dateStr) return "3 Years"
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return "3 Years"
  const nowTime = new Date()
  const diffMs = nowTime.getTime() - d.getTime()
  if (diffMs < 0) return "Just Formed"
  const years = Math.floor(diffMs / (365.25 * 24 * 60 * 60 * 1000))
  const months = Math.floor((diffMs % (365.25 * 24 * 60 * 60 * 1000)) / (30.44 * 24 * 60 * 60 * 1000))
  if (years <= 0 && months <= 0) return "6 Months"
  if (years <= 0) return `${months} Months`
  if (months <= 0) return `${years} Years`
  return `${years} Years ${months} Months`
}

const STORAGE_KEYS = {
  fpos: "cg-admin-fpos",
  apus: "cg-admin-apus",
  users: "cg-admin-users",
  auditLogs: "cg-admin-audit-logs",
  settings: "cg-admin-settings",
  currentUser: "cg-admin-current-user",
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

// ── Seed initial data from existing markers ─────────────────────────
function seedFPOs(): FPORecord[] {
  return publicMarkers
    .filter((m) => m.type === "fpo")
    .map((m) => {
      const year = 2019 + (m.id % 5)
      const month = String((m.id % 12) + 1).padStart(2, "0")
      const day = String((m.id % 25) + 1).padStart(2, "0")
      const incDate = `${year}-${month}-${day}`
      const mem = m.members || 850
      const turnLakhs = m.turnover ? Math.round(parseFloat(m.turnover.replace(/[^0-9.]/g, "") || "1") * 100) : 120
      const authCap = Math.max(10, Math.round(mem * 0.02) * 5)
      const paidCap = Math.max(5, Math.round(authCap * 0.65))

      return {
        id: `fpo-${m.id}`,
        stateName: m.state,
        district: m.district,
        programmeName: m.division || "Central Sector Scheme (CSS 10,000 FPOs)",
        resourceInstitution: "CG Agriculture Dept / NABARD",
        fpoName: m.name,
        legalForm: "Farmer Producer Company",
        registrationNumber: `CG/FPO/${String(m.id).padStart(4, "0")}`,
        registrationDate: incDate,
        fpoAddress: `${m.district}, ${m.state}`,
        pincode: m.pincode,
        contactDetails: m.phone || "+91-98261-00000",
        majorCrops: m.crops,
        latitude: m.y,
        longitude: m.x,
        verified: m.verified,
        members: mem,
        turnover: m.turnover,
        healthScore: m.score,
        lifecycle: m.lifecycle,
        availability: m.availability,
        officer: m.officer,
        phone: m.phone,
        createdAt: "2023-01-15T00:00:00.000Z",
        updatedAt: now(),
        createdBy: "system",

        // Detailed MCA & Registry Fields
        activityOrProductFocus: "Aggregation, Primary Processing & Collective Farm Marketing",
        authorizedCapital: `₹${authCap}.00 Lakhs`,
        cin: `U01100CT${year}PTC010${String(m.id).padStart(3, "0")}`,
        companyStatus: "Active",
        dateOfIncorporation: incDate,
        emailAddress: `${m.name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16)}@cgfpo.org`,
        fpoAge: computeAge(incDate),
        registeredAddress: `Kisan Mandi Complex, Gate No. 2, ${m.district}, ${m.state} - ${m.pincode || "492001"}`,
        fpoRegisteredAddress: `Kisan Mandi Complex, Gate No. 2, ${m.district}, ${m.state} - ${m.pincode || "492001"}`,
        paidUpCapital: `₹${paidCap}.00 Lakhs`,
        roc: m.state === "Chhattisgarh" ? "RoC-Chhattisgarh" : `RoC-${m.state}`,
        lastYearTurnoverLakhs: `₹${turnLakhs} Lakhs`,
        ceoName: m.officer || "Rameshwar Mandavi",
        ceoPhone: m.phone || "+91-98261-00000",
        districtName: m.district,
        contactNumber: m.phone || "+91-98261-00000",
        officeAddress: `Office of FPO Collective, Near Block Development Office, ${m.district}, ${m.state}`,
        fpoOfficeAddress: `Office of FPO Collective, Near Block Development Office, ${m.district}, ${m.state}`,
        involvedInInputs: (m.id % 3 !== 0) ? "Yes (Certified Seeds, Bio-Fertilisers, Micro-Nutrients)" : "No",
        womenMembers: Math.round(mem * 0.38),
        otherBusinessActivities: "Custom Hiring Center (Machinery), Soil Testing Support & Drone Spraying",
        supportingAgencies: "NABARD / SFAC / State Agriculture Dept",
        totalLandCoverage: `${Math.round(mem * 2.4).toLocaleString()} Acres`,
        commodities: m.crops,
      }
    })
}

function seedAPUs(): APURecord[] {
  return publicMarkers
    .filter((m) => m.type === "apu")
    .map((m) => {
      const year = 2017 + (m.id % 6)
      const month = String((m.id % 12) + 1).padStart(2, "0")
      const day = String((m.id % 25) + 1).padStart(2, "0")
      const incDate = `${year}-${month}-${day}`
      const turnLakhs = m.turnover ? Math.round(parseFloat(m.turnover.replace(/[^0-9.]/g, "") || "1") * 100) : 250

      return {
        id: `apu-${m.id}`,
        apuName: m.name,
        state: m.state,
        district: m.district,
        address: `${m.district}, ${m.state}`,
        pincode: m.pincode,
        contactDetails: m.phone || "+91-94252-00000",
        industryType: "Rice Milling & Agro Processing",
        majorCrops: m.crops,
        rawMaterialRequirements: m.crops.join(", "),
        processingCapacity: `${m.capacity || 500} MT/season`,
        procurementQuantity: `${Math.round((m.capacity || 500) * 0.8)} MT`,
        latitude: m.y,
        longitude: m.x,
        verified: m.verified,
        turnover: m.turnover,
        healthScore: m.score,
        lifecycle: m.lifecycle,
        availability: m.availability,
        officer: m.officer,
        phone: m.phone,
        createdAt: "2023-01-15T00:00:00.000Z",
        updatedAt: now(),
        createdBy: "system",

        // Detailed MCA & Registry Fields
        activityOrProductFocus: "Commercial Processing, Grading, Milling & Bulk Packaging",
        authorizedCapital: "₹50.00 Lakhs",
        cin: `U15100CT${year}PTC020${String(m.id).padStart(3, "0")}`,
        companyStatus: "Active",
        dateOfIncorporation: incDate,
        emailAddress: `${m.name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16)}@agrihub.cg.gov.in`,
        fpoAge: computeAge(incDate),
        registeredAddress: `Industrial Area Phase-II, Plot 14, ${m.district}, ${m.state} - ${m.pincode || "492001"}`,
        paidUpCapital: "₹35.00 Lakhs",
        roc: m.state === "Chhattisgarh" ? "RoC-Chhattisgarh" : `RoC-${m.state}`,
        lastYearTurnoverLakhs: `₹${turnLakhs} Lakhs`,
        ceoName: m.officer || "Sunil Agrawal",
        ceoPhone: m.phone || "+91-94252-00000",
        districtName: m.district,
        contactNumber: m.phone || "+91-94252-00000",
        officeAddress: `Plot No. 44-46, Agro Processing Growth Center, ${m.district}, ${m.state}`,
        involvedInInputs: "Yes (By-product cattle feed, bran cake, de-oiled rice bran)",
        members: 24,
        womenMembers: 10,
        otherBusinessActivities: "Warehousing, Cold Chain Storage & Commercial Value Addition",
        supportingAgencies: "Dept. of Commerce & Industry / PM-FME / NABARD",
        totalLandCoverage: "12 Acres Facility",
        commodities: m.crops,
      }
    })
}

const defaultUsers: AdminUser[] = [
  {
    id: "user-1",
    username: "admin",
    fullName: "CG Agriculture Admin",
    email: "admin@cgagri.gov.in",
    role: "super_admin",
    active: true,
    lastLogin: now(),
    createdAt: "2023-01-01T00:00:00.000Z",
  },
  {
    id: "user-2",
    username: "editor1",
    fullName: "District Data Officer",
    email: "editor@cgagri.gov.in",
    role: "editor",
    active: true,
    lastLogin: "2024-10-20T09:30:00.000Z",
    createdAt: "2023-06-15T00:00:00.000Z",
  },
  {
    id: "user-3",
    username: "viewer1",
    fullName: "Public Portal Viewer",
    email: "viewer@cgagri.gov.in",
    role: "viewer",
    active: true,
    lastLogin: "2024-10-22T14:00:00.000Z",
    createdAt: "2024-01-10T00:00:00.000Z",
  },
]

const defaultSettings: DashboardSettings = {
  dashboardTitle: "CG FPO & APU Mapping Dashboard",
  defaultMapCenter: { lat: 21.2, lng: 81.8 },
  defaultZoom: 7,
  enableBorderDistricts: true,
  maxUploadRows: 5000,
  requireVerification: true,
  autoBackup: true,
  maintenanceMode: false,
}

// ── Store State ─────────────────────────────────────────────────────
interface AdminState {
  fpos: FPORecord[]
  apus: APURecord[]
  users: AdminUser[]
  auditLogs: AuditLogEntry[]
  settings: DashboardSettings
  currentUser: string
}

const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((l) => l())
}

let state: AdminState = {
  fpos: loadJson(STORAGE_KEYS.fpos, seedFPOs()),
  apus: loadJson(STORAGE_KEYS.apus, seedAPUs()),
  users: loadJson(STORAGE_KEYS.users, defaultUsers),
  auditLogs: loadJson(STORAGE_KEYS.auditLogs, [] as AuditLogEntry[]),
  settings: loadJson(STORAGE_KEYS.settings, defaultSettings),
  currentUser: loadJson(STORAGE_KEYS.currentUser, "CG Agriculture Admin"),
}

// Persist on first run if empty
if (!localStorage.getItem(STORAGE_KEYS.fpos)) {
  saveJson(STORAGE_KEYS.fpos, state.fpos)
  saveJson(STORAGE_KEYS.apus, state.apus)
  saveJson(STORAGE_KEYS.users, state.users)
  saveJson(STORAGE_KEYS.settings, state.settings)
}

function persist() {
  saveJson(STORAGE_KEYS.fpos, state.fpos)
  saveJson(STORAGE_KEYS.apus, state.apus)
  saveJson(STORAGE_KEYS.users, state.users)
  saveJson(STORAGE_KEYS.auditLogs, state.auditLogs)
  saveJson(STORAGE_KEYS.settings, state.settings)
}

// ── Audit Logging ───────────────────────────────────────────────────
function addAuditLog(
  action: AuditLogEntry["action"],
  entityType: AuditLogEntry["entityType"],
  entityId: string | undefined,
  entityName: string | undefined,
  details: string,
  changes?: Record<string, { before: string; after: string }>
) {
  const entry: AuditLogEntry = {
    id: generateId(),
    timestamp: now(),
    user: state.currentUser,
    action,
    entityType,
    entityId,
    entityName,
    details,
    changes,
  }
  state = { ...state, auditLogs: [entry, ...state.auditLogs].slice(0, 10000) }
  persist()
  emit()
}

// ── FPO CRUD ────────────────────────────────────────────────────────
export function createFPO(data: Omit<FPORecord, "id" | "createdAt" | "updatedAt" | "createdBy">): FPORecord {
  requireAdminAuth("createFPO")
  const record: FPORecord = {
    ...data,
    id: generateId(),
    createdAt: now(),
    updatedAt: now(),
    createdBy: state.currentUser,
  }
  state = { ...state, fpos: [...state.fpos, record] }
  addAuditLog("CREATE", "FPO", record.id, record.fpoName, `Created FPO: ${record.fpoName}`)
  persist()
  emit()
  return record
}

export function updateFPO(id: string, updates: Partial<FPORecord>): FPORecord | null {
  requireAdminAuth("updateFPO")
  const idx = state.fpos.findIndex((f) => f.id === id)
  if (idx === -1) return null

  const old = state.fpos[idx]
  const changes: Record<string, { before: string; after: string }> = {}
  for (const key of Object.keys(updates) as (keyof FPORecord)[]) {
    const oldVal = String(old[key] ?? "")
    const newVal = String(updates[key] ?? "")
    if (oldVal !== newVal) {
      changes[key] = { before: oldVal, after: newVal }
    }
  }

  const updated = { ...old, ...updates, updatedAt: now() }
  const newFpos = [...state.fpos]
  newFpos[idx] = updated
  state = { ...state, fpos: newFpos }
  addAuditLog("UPDATE", "FPO", id, updated.fpoName, `Updated FPO: ${updated.fpoName}`, changes)
  persist()
  emit()
  return updated
}

export function deleteFPO(id: string): boolean {
  requireAdminAuth("deleteFPO")
  const record = state.fpos.find((f) => f.id === id)
  if (!record) return false
  state = { ...state, fpos: state.fpos.filter((f) => f.id !== id) }
  addAuditLog("DELETE", "FPO", id, record.fpoName, `Deleted FPO: ${record.fpoName}`)
  persist()
  emit()
  return true
}

export function verifyFPO(id: string, verified: boolean): FPORecord | null {
  requireAdminAuth("verifyFPO")
  const result = updateFPO(id, { verified })
  if (result) {
    addAuditLog("VERIFY", "FPO", id, result.fpoName, `${verified ? "Verified" : "Unverified"} FPO: ${result.fpoName}`)
  }
  return result
}

export function bulkDeleteFPOs(ids: string[]): number {
  requireAdminAuth("bulkDeleteFPOs")
  const idSet = new Set(ids)
  const toDelete = state.fpos.filter((f) => idSet.has(f.id))
  if (toDelete.length === 0) return 0
  state = { ...state, fpos: state.fpos.filter((f) => !idSet.has(f.id)) }
  addAuditLog(
    "DELETE",
    "FPO",
    undefined,
    `${toDelete.length} FPOs`,
    `Bulk deleted ${toDelete.length} FPO records: ${toDelete.slice(0, 3).map((f) => f.fpoName).join(", ")}${toDelete.length > 3 ? "..." : ""}`
  )
  persist()
  emit()
  return toDelete.length
}

export function bulkVerifyFPOs(ids: string[], verified: boolean): number {
  requireAdminAuth("bulkVerifyFPOs")
  const idSet = new Set(ids)
  let count = 0
  const newFpos = state.fpos.map((f) => {
    if (idSet.has(f.id)) {
      count++
      return { ...f, verified, updatedAt: now() }
    }
    return f
  })
  if (count === 0) return 0
  state = { ...state, fpos: newFpos }
  addAuditLog(
    "VERIFY",
    "FPO",
    undefined,
    `${count} FPOs`,
    `Bulk ${verified ? "verified" : "unverified"} ${count} FPOs`
  )
  persist()
  emit()
  return count
}

// ── APU CRUD ────────────────────────────────────────────────────────
export function createAPU(data: Omit<APURecord, "id" | "createdAt" | "updatedAt" | "createdBy">): APURecord {
  requireAdminAuth("createAPU")
  const record: APURecord = {
    ...data,
    id: generateId(),
    createdAt: now(),
    updatedAt: now(),
    createdBy: state.currentUser,
  }
  state = { ...state, apus: [...state.apus, record] }
  addAuditLog("CREATE", "APU", record.id, record.apuName, `Created APU: ${record.apuName}`)
  persist()
  emit()
  return record
}

export function updateAPU(id: string, updates: Partial<APURecord>): APURecord | null {
  requireAdminAuth("updateAPU")
  const idx = state.apus.findIndex((a) => a.id === id)
  if (idx === -1) return null

  const old = state.apus[idx]
  const changes: Record<string, { before: string; after: string }> = {}
  for (const key of Object.keys(updates) as (keyof APURecord)[]) {
    const oldVal = String(old[key] ?? "")
    const newVal = String(updates[key] ?? "")
    if (oldVal !== newVal) {
      changes[key] = { before: oldVal, after: newVal }
    }
  }

  const updated = { ...old, ...updates, updatedAt: now() }
  const newApus = [...state.apus]
  newApus[idx] = updated
  state = { ...state, apus: newApus }
  addAuditLog("UPDATE", "APU", id, updated.apuName, `Updated APU: ${updated.apuName}`, changes)
  persist()
  emit()
  return updated
}

export function deleteAPU(id: string): boolean {
  requireAdminAuth("deleteAPU")
  const record = state.apus.find((a) => a.id === id)
  if (!record) return false
  state = { ...state, apus: state.apus.filter((a) => a.id !== id) }
  addAuditLog("DELETE", "APU", id, record.apuName, `Deleted APU: ${record.apuName}`)
  persist()
  emit()
  return true
}

export function verifyAPU(id: string, verified: boolean): APURecord | null {
  requireAdminAuth("verifyAPU")
  const result = updateAPU(id, { verified })
  if (result) {
    addAuditLog("VERIFY", "APU", id, result.apuName, `${verified ? "Verified" : "Unverified"} APU: ${result.apuName}`)
  }
  return result
}

export function bulkDeleteAPUs(ids: string[]): number {
  requireAdminAuth("bulkDeleteAPUs")
  const idSet = new Set(ids)
  const toDelete = state.apus.filter((a) => idSet.has(a.id))
  if (toDelete.length === 0) return 0
  state = { ...state, apus: state.apus.filter((a) => !idSet.has(a.id)) }
  addAuditLog(
    "DELETE",
    "APU",
    undefined,
    `${toDelete.length} APUs`,
    `Bulk deleted ${toDelete.length} APU records: ${toDelete.slice(0, 3).map((a) => a.apuName).join(", ")}${toDelete.length > 3 ? "..." : ""}`
  )
  persist()
  emit()
  return toDelete.length
}

export function bulkVerifyAPUs(ids: string[], verified: boolean): number {
  requireAdminAuth("bulkVerifyAPUs")
  const idSet = new Set(ids)
  let count = 0
  const newApus = state.apus.map((a) => {
    if (idSet.has(a.id)) {
      count++
      return { ...a, verified, updatedAt: now() }
    }
    return a
  })
  if (count === 0) return 0
  state = { ...state, apus: newApus }
  addAuditLog(
    "VERIFY",
    "APU",
    undefined,
    `${count} APUs`,
    `Bulk ${verified ? "verified" : "unverified"} ${count} APUs`
  )
  persist()
  emit()
  return count
}

// ── Bulk Import ─────────────────────────────────────────────────────
export function bulkImportFPOs(records: Omit<FPORecord, "id" | "createdAt" | "updatedAt" | "createdBy">[]): number {
  requireAdminAuth("bulkImportFPOs")
  const newRecords = records.map((r) => ({
    ...r,
    id: generateId(),
    createdAt: now(),
    updatedAt: now(),
    createdBy: state.currentUser,
  }))
  state = { ...state, fpos: [...state.fpos, ...newRecords] }
  addAuditLog("BULK_IMPORT", "FPO", undefined, undefined, `Bulk imported ${newRecords.length} FPO records`)
  persist()
  emit()
  return newRecords.length
}

export function bulkImportAPUs(records: Omit<APURecord, "id" | "createdAt" | "updatedAt" | "createdBy">[]): number {
  requireAdminAuth("bulkImportAPUs")
  const newRecords = records.map((r) => ({
    ...r,
    id: generateId(),
    createdAt: now(),
    updatedAt: now(),
    createdBy: state.currentUser,
  }))
  state = { ...state, apus: [...state.apus, ...newRecords] }
  addAuditLog("BULK_IMPORT", "APU", undefined, undefined, `Bulk imported ${newRecords.length} APU records`)
  persist()
  emit()
  return newRecords.length
}

// ── User CRUD ───────────────────────────────────────────────────────
export function createUser(data: Omit<AdminUser, "id" | "createdAt" | "lastLogin">): AdminUser {
  requireAdminAuth("createUser")
  const user: AdminUser = {
    ...data,
    id: generateId(),
    createdAt: now(),
    lastLogin: "",
  }
  state = { ...state, users: [...state.users, user] }
  addAuditLog("CREATE", "User", user.id, user.fullName, `Created user: ${user.username} (${user.role})`)
  persist()
  emit()
  return user
}

export function updateUser(id: string, updates: Partial<AdminUser>): AdminUser | null {
  requireAdminAuth("updateUser")
  const idx = state.users.findIndex((u) => u.id === id)
  if (idx === -1) return null
  const updated = { ...state.users[idx], ...updates }
  const newUsers = [...state.users]
  newUsers[idx] = updated
  state = { ...state, users: newUsers }
  addAuditLog("UPDATE", "User", id, updated.fullName, `Updated user: ${updated.username}`)
  persist()
  emit()
  return updated
}

export function deleteUser(id: string): boolean {
  requireAdminAuth("deleteUser")
  const user = state.users.find((u) => u.id === id)
  if (!user) return false
  state = { ...state, users: state.users.filter((u) => u.id !== id) }
  addAuditLog("DELETE", "User", id, user.fullName, `Deleted user: ${user.username}`)
  persist()
  emit()
  return true
}

// ── Settings ────────────────────────────────────────────────────────
export function updateSettings(updates: Partial<DashboardSettings>): void {
  requireAdminAuth("updateSettings")
  const changes: Record<string, { before: string; after: string }> = {}
  for (const key of Object.keys(updates) as (keyof DashboardSettings)[]) {
    const oldVal = String(state.settings[key])
    const newVal = String(updates[key])
    if (oldVal !== newVal) {
      changes[key] = { before: oldVal, after: newVal }
    }
  }
  state = { ...state, settings: { ...state.settings, ...updates } }
  addAuditLog("SETTINGS_CHANGE", "Settings", undefined, undefined, "Dashboard settings updated", changes)
  persist()
  emit()
}

// ── Export functionality ────────────────────────────────────────────
export function exportFPOsCSV(): string {
  const headers = [
    "ID", "State Name", "District", "Programme Name", "Resource Institution",
    "FPO Name", "Legal Form", "Registration Number", "Registration Date",
    "FPO Address", "Contact Details", "Major Crops", "Latitude", "Longitude",
    "Verified", "Members", "Turnover", "Health Score", "Lifecycle", "Availability",
    "Officer", "Phone", "Created At", "Updated At",
  ]

  const rows = state.fpos.map((f) => [
    f.id, f.stateName, f.district, f.programmeName, f.resourceInstitution,
    f.fpoName, f.legalForm, f.registrationNumber, f.registrationDate,
    f.fpoAddress, f.contactDetails, f.majorCrops.join("; "), String(f.latitude),
    String(f.longitude), String(f.verified), String(f.members || ""),
    f.turnover || "", String(f.healthScore || ""), f.lifecycle || "",
    f.availability || "", f.officer || "", f.phone || "", f.createdAt, f.updatedAt,
  ])

  addAuditLog("EXPORT", "FPO", undefined, undefined, `Exported ${state.fpos.length} FPO records`)
  return [headers.join(","), ...rows.map((r) => r.map((c) => `"${c}"`).join(","))].join("\n")
}

export function exportAPUsCSV(): string {
  const headers = [
    "ID", "APU Name", "State", "District", "Address", "Contact Details",
    "Industry Type", "Major Crops", "Raw Material Requirements",
    "Processing Capacity", "Procurement Quantity", "Latitude", "Longitude",
    "Verified", "Turnover", "Health Score", "Lifecycle", "Availability",
    "Officer", "Phone", "Created At", "Updated At",
  ]

  const rows = state.apus.map((a) => [
    a.id, a.apuName, a.state, a.district, a.address, a.contactDetails,
    a.industryType, a.majorCrops.join("; "), a.rawMaterialRequirements,
    a.processingCapacity, a.procurementQuantity, String(a.latitude),
    String(a.longitude), String(a.verified), a.turnover || "",
    String(a.healthScore || ""), a.lifecycle || "", a.availability || "",
    a.officer || "", a.phone || "", a.createdAt, a.updatedAt,
  ])

  addAuditLog("EXPORT", "APU", undefined, undefined, `Exported ${state.apus.length} APU records`)
  return [headers.join(","), ...rows.map((r) => r.map((c) => `"${c}"`).join(","))].join("\n")
}

export function exportAuditLogsCSV(): string {
  const headers = ["ID", "Timestamp", "User", "Action", "Entity Type", "Entity ID", "Entity Name", "Details"]
  const rows = state.auditLogs.map((l) => [
    l.id, l.timestamp, l.user, l.action, l.entityType,
    l.entityId || "", l.entityName || "", l.details,
  ])
  return [headers.join(","), ...rows.map((r) => r.map((c) => `"${c}"`).join(","))].join("\n")
}

// ── Convert admin records to public markers for map integration ─────
export function getIntegratedMarkers(): MarkerItem[] {
  const adminFpoIds = new Set(state.fpos.map((f) => f.id))
  const adminApuIds = new Set(state.apus.map((a) => a.id))

  const fromFpos: MarkerItem[] = state.fpos.map((f, i) => {
    const mem = f.members || 850
    const incDate = f.dateOfIncorporation || f.registrationDate || "2021-04-15"
    const turnLakhs = f.lastYearTurnoverLakhs || (f.turnover ? (f.turnover.includes("Cr") ? `₹${Math.round(parseFloat(f.turnover.replace(/[^0-9.]/g, "") || "1") * 100)} Lakhs` : f.turnover) : undefined)
    const authCap = f.authorizedCapital || `₹${Math.max(10, Math.round(mem * 0.02) * 5)}.00 Lakhs`
    const paidCap = f.paidUpCapital || `₹${Math.max(5, Math.round(mem * 0.012) * 5)}.00 Lakhs`

    const coords = resolveMarkerCoordinates({
      x: f.longitude,
      y: f.latitude,
      pincode: f.pincode,
      district: f.district,
      state: f.stateName,
    })

    return {
      id: 10000 + i,
      name: f.fpoName,
      type: "fpo" as const,
      x: coords.lng,
      y: coords.lat,
      crops: f.majorCrops,
      score: f.healthScore || 70,
      division: f.programmeName,
      district: f.district,
      state: f.stateName,
      members: f.members,
      turnover: f.turnover,
      production: f.members ? Math.round(f.members * 0.5) : undefined,
      lifecycle: (f.lifecycle as MarkerItem["lifecycle"]) || "Active",
      availability: (f.availability as MarkerItem["availability"]) || "Available",
      verified: f.verified,
      officer: f.officer,
      phone: f.phone,
      border: f.stateName !== "Chhattisgarh",
      pincode: f.pincode,
      address: f.fpoAddress,

      // MCA & Agricultural Registry Details
      activityOrProductFocus: f.activityOrProductFocus || "Aggregation, Primary Processing & Collective Farm Marketing",
      authorizedCapital: authCap,
      cin: f.cin || `U01100CT2021PTC010${String(1000 + i).slice(-3)}`,
      companyStatus: f.companyStatus || (f.verified ? "Active" : "Under Verification"),
      dateOfIncorporation: incDate,
      emailAddress: f.emailAddress || `${f.fpoName.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16)}@cgfpo.org`,
      fpoAge: f.fpoAge || computeAge(incDate),
      registeredAddress: f.registeredAddress || f.fpoRegisteredAddress || f.fpoAddress || `${f.district}, ${f.stateName}`,
      fpoRegisteredAddress: f.fpoRegisteredAddress || f.registeredAddress || f.fpoAddress || `${f.district}, ${f.stateName}`,
      paidUpCapital: paidCap,
      roc: f.roc || (f.stateName === "Chhattisgarh" ? "RoC-Chhattisgarh" : `RoC-${f.stateName}`),
      stateName: f.stateName,
      lastYearTurnoverLakhs: turnLakhs,
      ceoName: f.ceoName || f.officer || "Rameshwar Mandavi",
      ceoPhone: f.ceoPhone || f.phone || "+91-98261-00000",
      districtName: f.district,
      contactNumber: f.contactNumber || f.phone || "+91-98261-00000",
      officeAddress: f.officeAddress || f.fpoOfficeAddress || f.fpoAddress || `Kisan Seva Kendra, ${f.district}, ${f.stateName}`,
      fpoOfficeAddress: f.fpoOfficeAddress || f.officeAddress || f.fpoAddress || `Kisan Seva Kendra, ${f.district}, ${f.stateName}`,
      involvedInInputs: f.involvedInInputs !== undefined ? f.involvedInInputs : "Yes (Certified Seeds, Bio-Fertilisers, Micro-Nutrients)",
      womenMembers: f.womenMembers !== undefined ? f.womenMembers : Math.round(mem * 0.38),
      otherBusinessActivities: f.otherBusinessActivities || "Custom Hiring Center (Machinery), Soil Testing Support & Drone Spraying",
      supportingAgencies: f.supportingAgencies || f.resourceInstitution || f.programmeName || "NABARD / SFAC / State Agriculture Dept",
      totalLandCoverage: f.totalLandCoverage || `${Math.round(mem * 2.4).toLocaleString()} Acres`,
      commodities: f.commodities && f.commodities.length > 0 ? f.commodities : f.majorCrops,
    }
  })

  const fromApus: MarkerItem[] = state.apus.map((a, i) => {
    const incDate = a.dateOfIncorporation || "2019-06-20"
    const turnLakhs = a.lastYearTurnoverLakhs || (a.turnover ? (a.turnover.includes("Cr") ? `₹${Math.round(parseFloat(a.turnover.replace(/[^0-9.]/g, "") || "1") * 100)} Lakhs` : a.turnover) : undefined)
    const coords = resolveMarkerCoordinates({
      x: a.longitude,
      y: a.latitude,
      pincode: a.pincode,
      district: a.district,
      state: a.state,
    })

    return {
      id: 20000 + i,
      name: a.apuName,
      type: "apu" as const,
      x: coords.lng,
      y: coords.lat,
      crops: a.majorCrops,
      score: a.healthScore || 70,
      district: a.district,
      state: a.state,
      members: a.members,
      turnover: a.turnover,
      capacity: parseInt(a.processingCapacity) || 500,
      lifecycle: (a.lifecycle as MarkerItem["lifecycle"]) || "Active",
      availability: (a.availability as MarkerItem["availability"]) || "Available",
      verified: a.verified,
      officer: a.officer,
      phone: a.phone,
      border: a.state !== "Chhattisgarh",
      pincode: a.pincode,
      address: a.address,

      // MCA & Agricultural Registry Details
      activityOrProductFocus: a.activityOrProductFocus || a.industryType || "Commercial Agro Processing & Value Addition",
      authorizedCapital: a.authorizedCapital || "₹50.00 Lakhs",
      cin: a.cin || `U15100CT2019PTC020${String(2000 + i).slice(-3)}`,
      companyStatus: a.companyStatus || (a.verified ? "Active" : "Under Verification"),
      dateOfIncorporation: incDate,
      emailAddress: a.emailAddress || `${a.apuName.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16)}@agrihub.cg.gov.in`,
      fpoAge: a.fpoAge || computeAge(incDate),
      registeredAddress: a.registeredAddress || a.address || `${a.district}, ${a.state}`,
      paidUpCapital: a.paidUpCapital || "₹35.00 Lakhs",
      roc: a.roc || (a.state === "Chhattisgarh" ? "RoC-Chhattisgarh" : `RoC-${a.state}`),
      stateName: a.state,
      lastYearTurnoverLakhs: turnLakhs,
      ceoName: a.ceoName || a.officer || "Sunil Agrawal",
      ceoPhone: a.ceoPhone || a.phone || "+91-94252-00000",
      districtName: a.district,
      contactNumber: a.contactNumber || a.phone || "+91-94252-00000",
      officeAddress: a.officeAddress || a.address || `Agro Processing Growth Center, ${a.district}, ${a.state}`,
      involvedInInputs: a.involvedInInputs !== undefined ? a.involvedInInputs : "Yes (By-product cattle feed, bran cake, de-oiled rice bran)",
      womenMembers: a.womenMembers !== undefined ? a.womenMembers : 10,
      otherBusinessActivities: a.otherBusinessActivities || "Warehousing, Cold Chain Storage & Commercial Value Addition",
      supportingAgencies: a.supportingAgencies || "Dept. of Commerce & Industry / PM-FME / NABARD",
      totalLandCoverage: a.totalLandCoverage || "12 Acres Facility",
      commodities: a.commodities && a.commodities.length > 0 ? a.commodities : a.majorCrops,
    }
  })

  return [...fromFpos, ...fromApus]
}

// ── Reset data ──────────────────────────────────────────────────────
export function resetAllData(): void {
  state = {
    fpos: seedFPOs(),
    apus: seedAPUs(),
    users: defaultUsers,
    auditLogs: [],
    settings: defaultSettings,
    currentUser: "CG Agriculture Admin",
  }
  persist()
  emit()
}

// ── Clear audit logs ────────────────────────────────────────────────
export function clearAuditLogs(): void {
  requireAdminAuth("clearAuditLogs")
  state = { ...state, auditLogs: [] }
  persist()
  emit()
}

// ── Hook ────────────────────────────────────────────────────────────
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getState() {
  return state
}

export function useAdminStore(): AdminState {
  return useSyncExternalStore(subscribe, getState, getState)
}

// Export getters for non-React use
export function getAdminState(): AdminState {
  return state
}
