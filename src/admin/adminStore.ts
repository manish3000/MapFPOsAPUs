import { weightKg, recordWeightKg } from "../utils/weight"
import { projectFpoDetails } from "../utils/cropDetails"
import { normalizeCommodity, isMatchableCommodity } from "../utils/commodities"
// ── Admin Data Store ─────────────────────────────────────────────────
// Client state is hydrated from the FastAPI database APIs.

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
import { resolveMarkerCoordinates, extractPincode } from "../utils/geolocation"
import { getBlocksForDistrict, PINCODE_DIRECTORY } from "./components/geoData"
import { BILINGUAL_FPO_HEADERS, fpoImportKey } from "./csvParser"
import { fpoApi, apuApi, settingsApi, auditApi, usersApi, bulkApi } from "../lib/apiClient"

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
  if (role !== "admin") {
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

// ── Migration & Safe Backup of Legacy/Sample Records ────────────────
export function backupFPOsToLocalStorage(): boolean {
  return false
}

export function migrateFPOs(rawList: any[]): FPORecord[] {
  return rawList.map((raw) => {
    const isSample = raw.isSample ?? raw.recordSource === "sample"
    const majorCrops = Array.isArray(raw.majorCrops)
      ? raw.majorCrops
      : typeof raw.majorCrops === "string"
        ? raw.majorCrops.split(/[;,/|]/).map((crop: string) => crop.trim()).filter(Boolean)
        : []

    return {
      ...raw,
      id: String(raw.id ?? ""),
      district: raw.district ?? "",
      block: raw.block ?? "",
      village: raw.village ?? "",
      fpoName: raw.fpoName ?? "",
      stateName: raw.stateName ?? "",
      contactDetails: raw.contactDetails ?? "",
      majorCrops,
      isSample,
      recordSource: raw.recordSource || (isSample ? "sample" : "manual"),
    } as FPORecord
  })
}

// ── Seed initial data from existing markers with complete 38 fields ──
function seedFPOs(): FPORecord[] {
  return publicMarkers
    .filter((m) => m.type === "fpo")
    .map((m, i) => {
      const year = 2019 + (m.id % 5)
      const month = String((m.id % 12) + 1).padStart(2, "0")
      const day = String((m.id % 25) + 1).padStart(2, "0")
      const incDate = `${year}-${month}-${day}`
      const mem = m.members || 850
      const turnLakhs = m.turnover ? Math.round(parseFloat(m.turnover.replace(/[^0-9.]/g, "") || "1") * 100) : 120
      const authCap = Math.max(10, Math.round(mem * 0.02) * 5)
      const paidCap = Math.max(5, Math.round(authCap * 0.65))

      const blocks = getBlocksForDistrict(m.district)
      const assignedBlock = blocks.length > 0 ? blocks[i % blocks.length] : m.district
      const village = `Gram ${assignedBlock}`
      const matchedPin =
        m.pincode ||
        Object.values(PINCODE_DIRECTORY).find(
          (p) => p.district.toLowerCase() === m.district.toLowerCase()
        )?.pincode ||
        "492001"
      const agency = i % 3 === 0 ? "NABARD" : i % 3 === 1 ? "SFAC" : "NCDC"
      const women = Math.round(mem * 0.38)
      const fy3 = turnLakhs
      const fy2 = Math.round(fy3 * 0.82)
      const fy1 = Math.round(fy2 * 0.85)
      const growth = `${(((fy3 - fy2) / fy2) * 100).toFixed(1)}%`
      const profit = Math.round(fy3 * 0.12)

      return {
        id: `fpo-${m.id}`,
        // 38 Authoritative CSV Fields
        sNo: i + 1,
        district: m.district,
        block: assignedBlock,
        village: village,
        fpoName: m.name,
        legalForm: "Farmer Producer Company",
        registrationNumber: `CG/FPO/${String(m.id).padStart(4, "0")}`,
        registrationDate: incDate,
        fpoAddress: `${village}, Block ${assignedBlock}, ${m.district}, PIN - ${matchedPin}`,
        pincode: matchedPin,
        promotingAgency: agency,
        otherPromotingAgency: undefined,
        fundName: "Central Sector Scheme (CSS 10,000 FPOs)",
        resourceInstitution: "CG Agriculture Dept / NABARD",
        cbboName: "Madhya Bharat Consortium of Farmers Producer Company Ltd",
        cbboContact: "+91-94252-00000",
        emailId: `${m.name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16)}@cgfpo.org`,
        ceoName: m.officer || "Rameshwar Mandavi",
        ceoContact: m.phone || "+91-98261-00000",
        alternativeContact: "+91-94060-00000",
        members: mem,
        womenMembers: women,
        licenses: "Seed, Fertilizer & FSSAI Food License",
        cropName: m.crops.join("; "),
        availableQuantityForSale: `${Math.round(mem * 0.4)} MT`,
        brandName: "Chhattisgarh Kisan Brand",
        workingProductName: "Graded Grains, Cold-pressed Oils, Packaged Pulses",
        produceQuantity: `${Math.round(mem * 0.9)} MT`,
        latitude: m.y,
        longitude: m.x,
        hasProcessingFacility: i % 2 === 0 ? "Yes" : "No",
        willingForContractFarming: i % 3 !== 0 ? "Yes" : "No",
        mainMarkets: `${m.district} Krishi Mandi, e-NAM, Local APMC`,
        turnoverFY1: `₹${fy1}.00 Lakh`,
        turnoverFY2: `₹${fy2}.00 Lakh`,
        turnoverFY3: `₹${fy3}.00 Lakh`,
        netProfitLossFY3: `₹${profit}.00 Lakh (Profit)`,
        turnoverGrowthPercent: growth,
        remarks: "Sample/Demo Data for system verification & testing",

        // System Metadata & Sample/Actual Segregation
        isSample: true, // Clearly identified as sample/demo data
        recordSource: "sample",
        stateName: m.state,
        programmeName: m.division || "Central Sector Scheme (CSS 10,000 FPOs)",
        contactDetails: m.phone || "+91-98261-00000",
        majorCrops: m.crops,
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
        districtName: m.district,
        contactNumber: m.phone || "+91-98261-00000",
        officeAddress: `Office of FPO Collective, Near Block Development Office, ${m.district}, ${m.state}`,
        fpoOfficeAddress: `Office of FPO Collective, Near Block Development Office, ${m.district}, ${m.state}`,
        involvedInInputs: i % 3 !== 0 ? "Yes (Certified Seeds, Bio-Fertilisers, Micro-Nutrients)" : "No",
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
        isSample: true,
        recordSource: "sample",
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

function migrateAPUs(records: APURecord[]): APURecord[] {
  return records.map((record) => {
    const isSampleRecord = record.isSample ?? (record.recordSource === "sample")
    const isSeedRecord = typeof record.id === "string" && record.id.startsWith("apu-")
    const isSample = isSampleRecord || isSeedRecord
    return {
      ...record,
      isSample,
      recordSource: record.recordSource || (isSample ? "sample" : "manual"),
    }
  })
}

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
  // Registry data must come from the server. Browser storage is never used as
  // a source of truth for FPO/APU records.
  fpos: [],
  apus: [],
  users: [],
  auditLogs: [],
  settings: defaultSettings,
  currentUser: "CG Agriculture Admin",
}

export const fromApi = (row: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(
  Object.entries(row).map(([key, value]) => [key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()).replace(/Fy([123])/g, "FY$1"), key === "crop_details" && Array.isArray(value) ? value.map(item => fromApi(item)) : value]),
)
export const toApi = (record: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(
  Object.entries(record).filter(([key]) => !["id", "fpoId", "mergedFpoIds", "createdAt", "updatedAt", "createdBy"].includes(key))
    .filter(([key]) => !(Array.isArray(record.cropDetails) && record.cropDetails.length && ["produceQuantity", "availableQuantityForSale", "produceQuantityKg", "availableQuantityForSaleKg", "cropName", "majorCrops", "workingProductName", "brandName"].includes(key)))
    .map(([key, value]) => [key.replace(/FY([123])/g, "Fy$1").replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), key === "cropDetails" && Array.isArray(value) ? value.map(item => toApi(item)) : Array.isArray(value) ? value.join(";") : value]),
)

let hydration: Promise<void> | null = null
let registryHydrated = false
// Track IDs this browser has actually loaded so reconciliation never deletes
// records another user created after this browser's last refresh.
const knownFpoIds = new Set<string>()
const knownApuIds = new Set<string>()
const registrySnapshots = new Map<string, Record<string, unknown>>()
async function listAll<T>(list: (params: { page: number; page_size: number }) => Promise<{ items: T[]; pages: number }>): Promise<T[]> {
  const first = await list({ page: 1, page_size: 500 })
  const rest = await Promise.all(Array.from({ length: Math.max(0, first.pages - 1) }, (_, index) => list({ page: index + 2, page_size: 500 })))
  return [...first.items, ...rest.flatMap((page) => page.items)]
}
export function refreshAdminRecords(force = false, options: { broadcast?: boolean; throwOnError?: boolean } = {}): Promise<void> {
  if (force) { hydration = null; registryHydrated = false }
  if (hydration) return hydration
  hydration = Promise.all([listAll(fpoApi.list), listAll(apuApi.list)])
    .then(([fpoItems, apuItems]) => {
      const fpos = fpoItems.map((item) => {
        const raw = fromApi(item as Record<string, unknown>)
        const row = raw as unknown as FPORecord
        row.block = row.block ?? ""
        const sourceCropName = typeof raw.cropName === "string" ? raw.cropName.trim() : ""
        const sourceCropValues = sourceCropName ? sourceCropName.split(/[;,/|]/).map((crop) => crop.trim()).filter(Boolean) : []
        row.majorCrops = sourceCropValues.length > 0
          ? sourceCropValues
          : typeof raw.majorCrops === "string" ? raw.majorCrops.split(/[;,/|]/).map((crop) => crop.trim()).filter(Boolean) : []
        row.commodities = sourceCropValues.length > 0
          ? sourceCropValues
          : typeof raw.commodities === "string" ? raw.commodities.split(/[;,/|]/).map((crop) => crop.trim()).filter(Boolean) : []
        return projectFpoDetails(row)
      })
      const apus = apuItems.map((item) => {
        const raw = fromApi(item as Record<string, unknown>)
        const row = raw as unknown as APURecord
        row.majorCrops = typeof raw.majorCrops === "string" ? raw.majorCrops.split(/[;,/|]/).map(value => value.trim()).filter(Boolean) : []
        row.commodities = typeof raw.commodities === "string" ? raw.commodities.split(/[;,/|]/).map(value => value.trim()).filter(Boolean) : []
        return row
      })
      state = { ...state, fpos, apus }
      knownFpoIds.clear()
      knownApuIds.clear()
      fpos.forEach((row) => knownFpoIds.add(row.id))
      apus.forEach((row) => knownApuIds.add(row.id))
      for (const row of [...fpos, ...apus]) registrySnapshots.set(row.id, toApi(row as unknown as Record<string, unknown>))
      registryHydrated = true
      emit()
      if (force && options.broadcast !== false) {
        try { localStorage.setItem("cg-registry-updated", `${Date.now()}-${Math.random()}`) } catch { /* Registry stays usable when storage is unavailable. */ }
      }
    }).catch((error) => {
      hydration = null
      console.error("Could not hydrate FPO/APU records from the API", error)
      if (options.throwOnError) throw error
    })
  return hydration
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", event => {
    if (event.key === "cg-registry-updated") void refreshAdminRecords(true, { broadcast: false })
  })
}

export async function refreshOrganizationRecord(type: "FPO" | "APU", id: string): Promise<void> {
  const item = type === "FPO" ? await fpoApi.get(id) : await apuApi.get(id)
  const raw = fromApi(item)
  const row = raw as unknown as FPORecord | APURecord
  if (type === "FPO") Object.assign(row, projectFpoDetails(row as FPORecord))
  const cropSource = typeof raw.cropName === "string" ? raw.cropName : typeof raw.majorCrops === "string" ? raw.majorCrops : ""
  const cropValues = cropSource.split(/[;,/|]/).map((crop) => crop.trim()).filter(Boolean)
  row.majorCrops = cropValues
  row.commodities = typeof raw.commodities === "string"
    ? raw.commodities.split(/[;,/|]/).map((crop) => crop.trim()).filter(Boolean)
    : cropValues
  if (type === "FPO") {
    const existingIndex = state.fpos.findIndex((record) => record.id === id)
    const fpos = [...state.fpos]
    if (existingIndex < 0) fpos.push(row as FPORecord)
    else fpos[existingIndex] = row as FPORecord
    state = { ...state, fpos }
    knownFpoIds.add(id)
  } else {
    const existingIndex = state.apus.findIndex((record) => record.id === id)
    const apus = [...state.apus]
    if (existingIndex < 0) apus.push(row as APURecord)
    else apus[existingIndex] = row as APURecord
    state = { ...state, apus }
    knownApuIds.add(id)
  }
  registrySnapshots.set(id, toApi(row as unknown as Record<string, unknown>))
  emit()
}

export async function seedServerRegistryIfEmpty(): Promise<void> {
  if (!getAuthState().currentUser) return
  try {
    const [existingFpos, existingApus] = await Promise.all([fpoApi.list({ page: 1, page_size: 1 }), apuApi.list({ page: 1, page_size: 1 })])
    if (existingFpos.total || existingApus.total) return
    const fpos = seedFPOs().map((row) => toApi(row as unknown as Record<string, unknown>))
    const apus = seedAPUs().map((row) => toApi(row as unknown as Record<string, unknown>))
    await bulkApi.seed(fpos, apus)
    await refreshAdminRecords(true)
  } catch (error) { console.error("Could not transfer starter registry into the database", error) }
}

export async function refreshDashboardSettings(): Promise<void> {
  try {
    const result = await settingsApi.get()
    state = { ...state, settings: { ...state.settings, ...result.value } as DashboardSettings }
    emit()
  } catch (error) { console.error("Could not load dashboard settings", error) }
}

export async function refreshAuditLogs(): Promise<void> {
  try {
    const first = await auditApi.list(1)
    const rest = await Promise.all(Array.from({ length: Math.max(0, first.pages - 1) }, (_, index) => auditApi.list(index + 2)))
    state = { ...state, auditLogs: [...first.items, ...rest.flatMap((page) => page.items)] as AuditLogEntry[] }
    emit()
  } catch (error) { console.error("Could not load server audit history", error) }
}

export async function refreshAdminUsers(): Promise<void> {
  try {
    const result = await usersApi.list() as { items: Record<string, unknown>[] }
    state = { ...state, users: result.items.map((row) => ({ id: String(row.id), username: String(row.username), fullName: String(row.fullName), email: String(row.email), role: row.role as AdminUser["role"], active: Boolean(row.isActive), lastLogin: String(row.lastLogin || ""), createdAt: String(row.createdAt || "") })) }
    emit()
  } catch (error) { console.error("Could not load server users", error) }
}

let syncPending = false
let syncAgain = false
let syncTimer: ReturnType<typeof setTimeout> | undefined
async function syncRegistry() {
  if (syncPending) { syncAgain = true; return }
  syncPending = true
  try {
    if (!registryHydrated) await refreshAdminRecords()
    if (!registryHydrated) return
    for (const [kind, records, api, knownIds] of [["FPO", state.fpos, fpoApi, knownFpoIds], ["APU", state.apus, apuApi, knownApuIds]] as const) {
      const remote = await listAll(api.list)
      const existing = new Map(remote.map((row) => [String((row as Record<string, unknown>).id), row as Record<string, unknown>]))
      for (const record of records) {
        const payload = toApi(record as unknown as Record<string, unknown>)
        if (existing.has(record.id)) {
          const previous = registrySnapshots.get(record.id)
          const changes = previous ? Object.fromEntries(Object.entries(payload).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(previous[key]))) : payload
          if (Object.keys(changes).length) await api.update(record.id, changes)
          registrySnapshots.set(record.id, payload)
          existing.delete(record.id)
        } else {
          const created = await api.create(payload) as Record<string, unknown>
          const local = kind === "FPO" ? state.fpos : state.apus
          const updated = local.map((item) => item === record ? { ...item, id: String(created.id) } : item)
          state = kind === "FPO" ? { ...state, fpos: updated as FPORecord[] } : { ...state, apus: updated as APURecord[] }
          knownIds.add(String(created.id))
          registrySnapshots.set(String(created.id), payload)
          emit()
        }
      }
      const currentRecords = kind === "FPO" ? state.fpos : state.apus
      const currentIds = new Set(currentRecords.map((record) => record.id))
      for (const id of knownIds) {
        if (!currentIds.has(id) && existing.has(id)) await api.delete(id)
      }
      knownIds.clear()
      currentIds.forEach((id) => knownIds.add(id))
    }
  } catch (error) {
    console.error("Registry changes could not be saved to the server", error)
  } finally {
    syncPending = false
    if (syncAgain) { syncAgain = false; void syncRegistry() }
  }
}

function persist() {
  if (syncTimer) clearTimeout(syncTimer)
  syncTimer = setTimeout(() => { void syncRegistry() }, 0)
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
export async function saveFPOToServer(data: Partial<FPORecord>, id?: string): Promise<void> {
  requireAdminAuth("saveFPO")
  const previous = id ? state.fpos.find(record => record.id === id) : undefined
  const changed = previous ? Object.fromEntries(Object.entries(data).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(previous[key as keyof FPORecord]))) : data
  const payload = toApi(changed as Record<string, unknown>)
  if (id) await fpoApi.update(id, payload)
  else await fpoApi.create(payload)
  await refreshAdminRecords(true)
}

export function createFPO(data: Omit<FPORecord, "id" | "createdAt" | "updatedAt" | "createdBy">): FPORecord {
  requireAdminAuth("createFPO")

  const pin = data.pincode || extractPincode(data.fpoAddress) || undefined
  const resolved = resolveMarkerCoordinates({
    x: data.longitude, y: data.latitude, locationVerified: data.locationVerified, locationSource: data.locationSource,
    pincode: pin, address: data.fpoAddress, village: data.village, block: data.block, district: data.district, state: data.stateName || "Chhattisgarh",
  })

  const record: FPORecord = {
    ...data,
    latitude: resolved.lat,
    longitude: resolved.lng,
    locationSource: resolved.source,
    locationVerified: resolved.verified,
    pincode: pin || data.pincode,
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

  const lat = updates.latitude !== undefined ? updates.latitude : old.latitude
  const lng = updates.longitude !== undefined ? updates.longitude : old.longitude
  const addr = updates.fpoAddress !== undefined ? updates.fpoAddress : old.fpoAddress
  const pin = updates.pincode || extractPincode(addr) || old.pincode

  const resolved = resolveMarkerCoordinates({
    x: lng, y: lat, locationVerified: updates.locationVerified ?? old.locationVerified,
    locationSource: updates.locationSource ?? old.locationSource, pincode: pin, address: addr,
    village: updates.village || old.village, block: updates.block || old.block,
    district: updates.district || old.district, state: updates.stateName || old.stateName || "Chhattisgarh",
  })

  const changes: Record<string, { before: string; after: string }> = {}
  for (const key of Object.keys(updates) as (keyof FPORecord)[]) {
    const oldVal = String(old[key] ?? "")
    const newVal = String(updates[key] ?? "")
    if (oldVal !== newVal) {
      changes[key] = { before: oldVal, after: newVal }
    }
  }

  const updated: FPORecord = {
    ...old,
    ...updates,
    latitude: resolved.lat,
    longitude: resolved.lng,
    locationSource: resolved.source,
    locationVerified: resolved.verified,
    pincode: pin,
    updatedAt: now(),
  }
  const newFpos = [...state.fpos]
  newFpos[idx] = updated
  state = { ...state, fpos: newFpos }
  addAuditLog("UPDATE", "FPO", id, updated.fpoName, `Updated FPO: ${updated.fpoName}`, changes)
  persist()
  emit()
  return updated
}

export async function deleteFPO(id: string): Promise<boolean> {
  requireAdminAuth("deleteFPO")
  const record = state.fpos.find((f) => f.id === id)
  if (!record) return false
  await fpoApi.delete(id)
  await refreshAdminRecords(true)
  return true
}

export async function verifyFPO(id: string, verified: boolean): Promise<void> {
  requireAdminAuth("verifyFPO")
  const current = await fpoApi.get(id)
  if (Boolean(current.verified) !== verified) await fpoApi.verify(id)
  await refreshAdminRecords(true)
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
  const pin = data.pincode || extractPincode(data.address) || undefined
  const resolved = resolveMarkerCoordinates({
    x: data.longitude, y: data.latitude, locationVerified: data.locationVerified, locationSource: data.locationSource,
    pincode: pin, address: data.address, locality: data.address?.split(",")[0]?.trim(), district: data.district, state: data.state || "Chhattisgarh",
  })
  const record: APURecord = {
    ...data,
    isSample: data.isSample ?? false,
    recordSource: data.recordSource || (data.isSample ? "sample" : "manual"),
    latitude: resolved.lat,
    longitude: resolved.lng,
    locationSource: resolved.source,
    locationVerified: resolved.verified,
    pincode: pin || data.pincode,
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
  const lat = updates.latitude !== undefined ? updates.latitude : old.latitude
  const lng = updates.longitude !== undefined ? updates.longitude : old.longitude
  const addr = updates.address !== undefined ? updates.address : old.address
  const pin = updates.pincode || extractPincode(addr) || old.pincode

  const resolved = resolveMarkerCoordinates({
    x: lng, y: lat, locationVerified: updates.locationVerified ?? old.locationVerified,
    locationSource: updates.locationSource ?? old.locationSource, pincode: pin, address: addr,
    locality: addr?.split(",")[0]?.trim(), district: updates.district || old.district, state: updates.state || old.state || "Chhattisgarh",
  })

  const changes: Record<string, { before: string; after: string }> = {}
  for (const key of Object.keys(updates) as (keyof APURecord)[]) {
    const oldVal = String(old[key] ?? "")
    const newVal = String(updates[key] ?? "")
    if (oldVal !== newVal) {
      changes[key] = { before: oldVal, after: newVal }
    }
  }

  const updated = {
    ...old,
    ...updates,
    latitude: resolved.lat,
    longitude: resolved.lng,
    locationSource: resolved.source,
    locationVerified: resolved.verified,
    pincode: pin || old.pincode,
    updatedAt: now(),
  }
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
export function bulkImportFPOs(
  records: Omit<FPORecord, "id" | "createdAt" | "updatedAt" | "createdBy">[],
  mode: "insert_all" | "update_existing" | "skip_duplicates" = "insert_all"
): { inserted: number; updated: number; skipped: number } {
  requireAdminAuth("bulkImportFPOs")
  let inserted = 0
  let updated = 0
  let skipped = 0

  const currentFpos = [...state.fpos]

  records.forEach((r) => {
    const identity = fpoImportKey(r as unknown as Record<string, unknown>)
    const existingIdx = currentFpos.findIndex(f => fpoImportKey(f as unknown as Record<string, unknown>) === identity)

    if (existingIdx !== -1) {
      if (mode === "update_existing") {
        currentFpos[existingIdx] = {
          ...currentFpos[existingIdx],
          ...r,
          updatedAt: now(),
        }
        updated++
      } else if (mode === "skip_duplicates") {
        skipped++
      } else {
        // insert_all
        currentFpos.push({
          ...r,
          id: generateId(),
          createdAt: now(),
          updatedAt: now(),
          createdBy: state.currentUser,
        })
        inserted++
      }
    } else {
      currentFpos.push({
        ...r,
        id: generateId(),
        createdAt: now(),
        updatedAt: now(),
        createdBy: state.currentUser,
      })
      inserted++
    }
  })

  state = { ...state, fpos: currentFpos }
  addAuditLog(
    "BULK_IMPORT",
    "FPO",
    undefined,
    undefined,
    `Bulk imported: ${inserted} inserted, ${updated} updated, ${skipped} skipped (${mode})`
  )
  persist()
  emit()
  return { inserted, updated, skipped }
}

export function bulkImportAPUs(records: Omit<APURecord, "id" | "createdAt" | "updatedAt" | "createdBy">[]): number {
  requireAdminAuth("bulkImportAPUs")
  const apus = [...state.apus]
  let inserted = 0
  let updated = 0
  const sourceIdentity = (value: unknown) => {
    if (typeof value === "string") { try { return JSON.parse(value) as Record<string, unknown> } catch { return {} } }
    return value && typeof value === "object" ? value as Record<string, unknown> : {}
  }
  for (const record of records) {
    const incomingSource = sourceIdentity(record.sourceData)
    const registration = String(record.registrationNumber || record.cin || "").trim().toLowerCase()
    const sourceFile = String(incomingSource["Source File"] || "").trim().toLowerCase()
    const sourceRow = String(incomingSource["Source Row No."] || "").trim().toLowerCase()
    let index = registration ? apus.findIndex((item) => String(item.registrationNumber || item.cin || "").trim().toLowerCase() === registration) : -1
    if (index < 0 && sourceFile && sourceRow) index = apus.findIndex((item) => {
      const previous = sourceIdentity(item.sourceData)
      return String(previous["Source File"] || "").trim().toLowerCase() === sourceFile && String(previous["Source Row No."] || "").trim().toLowerCase() === sourceRow
    })
    if (index < 0) index = apus.findIndex((item) => item.apuName.trim().toLowerCase() === record.apuName.trim().toLowerCase() && item.district.trim().toLowerCase() === record.district.trim().toLowerCase())
    if (index >= 0) {
      apus[index] = { ...apus[index], ...record, id: apus[index].id, createdAt: apus[index].createdAt, updatedAt: now(), createdBy: apus[index].createdBy }
      updated += 1
    } else {
      apus.push({ ...record, isSample: record.isSample ?? false, recordSource: record.recordSource || (record.isSample ? "sample" : "imported"), id: generateId(), createdAt: now(), updatedAt: now(), createdBy: state.currentUser })
      inserted += 1
    }
  }
  state = { ...state, apus }
  addAuditLog("BULK_IMPORT", "APU", undefined, undefined, `Bulk imported ${inserted} APUs and updated ${updated}`)
  persist()
  emit()
  return inserted + updated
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
  void settingsApi.update(state.settings as unknown as Record<string, unknown>).catch((error) => console.error("Dashboard settings could not be saved", error))
  emit()
}

// ── Export functionality ────────────────────────────────────────────
export function exportFPOsCSV(recordsToExport?: FPORecord[]): string {
  const records = recordsToExport || state.fpos
  const titleRow = "FPO Details - District Wise (जिलावार कृषक उत्पादक संगठन (FPO) का विवरण)" + ",".repeat(42)
  const headers = [...BILINGUAL_FPO_HEADERS, "Available Quantity (KG)", "Produce Quantity (KG)", "Processing Capacity (KG)", "Procurement Quantity (KG)", "Demand (KG)"].join(",")

  const rows = records.map((f, idx) => [
    String(f.sNo ?? idx + 1),
    f.district || "",
    f.block || "",
    f.village || "",
    f.fpoName || "",
    f.legalForm || "Farmer Producer Company",
    f.registrationNumber || "",
    f.registrationDate || "",
    f.fpoAddress || "",
    f.promotingAgency || "",
    f.otherPromotingAgency || "",
    f.fundName || "",
    f.resourceInstitution || "",
    f.cbboName || "",
    f.cbboContact || "",
    f.emailId || "",
    f.ceoName || "",
    f.ceoContact || "",
    f.alternativeContact || "",
    String(f.members ?? ""),
    String(f.womenMembers ?? ""),
    f.licenses || "",
    f.cropName || (f.majorCrops ? f.majorCrops.join("; ") : ""),
    f.availableQuantityForSale || "",
    f.brandName || "",
    f.workingProductName || "",
    f.produceQuantity || "",
    String(f.latitude || ""),
    String(f.longitude || ""),
    f.hasProcessingFacility === "Yes" || f.hasProcessingFacility === true ? "Yes" : "No",
    f.willingForContractFarming === "Yes" || f.willingForContractFarming === true ? "Yes" : "No",
    f.mainMarkets || "",
    String(f.turnoverFY1 || ""),
    String(f.turnoverFY2 || ""),
    String(f.turnoverFY3 || ""),
    String(f.netProfitLossFY3 || ""),
    String(f.turnoverGrowthPercent || ""),
    f.remarks || "",
    ...["availableQuantityForSale", "produceQuantity", "processingCapacity", "procurementQuantity", "rawMaterialRequirements"].map(field => String(weightKg((f as any)[field], (f as any)[field + "Unit"]) ?? "")),
  ])

  addAuditLog("EXPORT", "FPO", undefined, undefined, `Exported ${records.length} FPO records in 38-column bilingual schema`)
  return [
    titleRow,
    headers,
    ...rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")),
  ].join("\n")
}

export function exportAPUsCSV(): string {
  const headers = [
    "ID", "APU Name", "State", "District", "Address", "Contact Details",
    "Industry Type", "Major Crops", "Raw Material Requirements",
    "Processing Capacity (KG)", "Procurement Quantity (KG)", "Latitude", "Longitude",
    "Verified", "Turnover", "Health Score", "Lifecycle", "Availability",
    "Officer", "Phone", "Created At", "Updated At", "Processing Capacity Original", "Procurement Quantity Original", "Demand (KG)",
  ]

  const rows = state.apus.map((a) => [
    a.id, a.apuName, a.state, a.district, a.address, a.contactDetails,
    a.industryType, a.majorCrops.join("; "), a.rawMaterialRequirements,
    String(weightKg(a.processingCapacity, (a as any).processingCapacityUnit) ?? ""), String(weightKg(a.procurementQuantity, (a as any).procurementQuantityUnit) ?? ""), String(a.latitude),
    String(a.longitude), String(a.verified), a.turnover || "",
    String(a.healthScore || ""), a.lifecycle || "", a.availability || "",
    a.officer || "", a.phone || "", a.createdAt, a.updatedAt, a.processingCapacity, a.procurementQuantity, String(weightKg(a.rawMaterialRequirements) ?? ""),
  ])

  addAuditLog("EXPORT", "APU", undefined, undefined, `Exported ${state.apus.length} APU records`)
  return [headers.join(","), ...rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))].join("\n")
}

export function exportAuditLogsCSV(): string {
  const headers = ["ID", "Timestamp", "User", "Action", "Entity Type", "Entity ID", "Entity Name", "Details"]
  const rows = state.auditLogs.map((l) => [
    l.id, l.timestamp, l.user, l.action, l.entityType,
    l.entityId || "", l.entityName || "", l.details,
  ])
  return [headers.join(","), ...rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))].join("\n")
}

// ── Convert admin records to public markers for map integration ─────
export function getIntegratedMarkers(): MarkerItem[] {
  const adminFpoIds = new Set(state.fpos.map((f) => f.id))
  const adminApuIds = new Set(state.apus.map((a) => a.id))

  const fromFpos: MarkerItem[] = state.fpos.map((f, i) => {

    const cropName = f.cropName?.trim() || ""
    const rawCropValues = f.cropDetails?.length
      ? f.cropDetails.filter(row => row.isActive !== false && row.reviewStatus === "confirmed" && !row.cropReview).map(row => row.crop || "").filter(Boolean)
      : cropName
      ? cropName.split(/[;,/|]/).map((crop) => crop.trim()).filter(Boolean)
      : (f.commodities?.length ? f.commodities : f.majorCrops || [])
    const cropValues = [...new Set(rawCropValues.map(crop => isMatchableCommodity(crop) ? normalizeCommodity(crop) : crop.trim()).filter(Boolean))]
    const extractedPin = f.pincode || extractPincode(f.fpoAddress) || extractPincode(f.registeredAddress) || undefined
    const fullAddress = f.fpoAddress || f.registeredAddress || f.fpoRegisteredAddress || ""
    const geocodingAddress = fullAddress || [f.village, f.block, f.district].filter(Boolean).join(", ")

    const coords = resolveMarkerCoordinates({
      x: f.longitude,
      y: f.latitude,
      pincode: extractedPin,
      address: geocodingAddress,
      fpoAddress: f.fpoAddress,
      village: f.village,
      block: f.block,
      district: f.district,
      state: f.stateName,
      locationVerified: f.locationVerified,
      locationSource: f.locationSource,
    })

    return {
      id: 10000 + i,
      apiId: f.id,
      cropDetails: f.cropDetails,
      externalFpoId: f.externalFpoId,
      mergedFpoIds: f.mergedFpoIds,
      name: f.fpoName.trim(),
      type: "fpo" as const,
      x: coords.lng,
      y: coords.lat,
      locationVerified: coords.verified,
      locationSource: coords.source,
      crops: cropValues,
      score: f.healthScore,
      division: f.programmeName,
      district: f.district,
      state: f.stateName,
      members: f.members,
      turnover: f.turnover,
      production: weightKg(f.produceQuantity, (f as any).produceQuantityUnit) ?? undefined,
      lifecycle: f.lifecycle,
      availability: f.availability,
      verified: f.verified,
      officer: f.officer,
      phone: f.phone,
      border: f.stateName ? f.stateName !== "Chhattisgarh" : undefined,
      pincode: extractedPin,
      address: fullAddress || undefined,
      fpoAddress: f.fpoAddress || undefined,

      // 38 Authoritative CSV Fields & Metadata Integration
      sNo: f.sNo,
      block: f.block,
      village: f.village,
      legalForm: f.legalForm,
      registrationNumber: f.registrationNumber,
      registrationDate: f.registrationDate,
      promotingAgency: f.promotingAgency,
      otherPromotingAgency: f.otherPromotingAgency,
      fundName: f.fundName,
      resourceInstitution: f.resourceInstitution,
      cbboName: f.cbboName,
      cbboContact: f.cbboContact,
      emailId: f.emailId,
      ceoName: f.ceoName,
      ceoContact: f.ceoContact,
      alternativeContact: f.alternativeContact,
      womenMembers: f.womenMembers,
      licenses: f.licenses,
      cropName: f.cropName,
      availableQuantityForSale: weightKg(f.availableQuantityForSale, (f as any).availableQuantityForSaleUnit) === null ? f.availableQuantityForSale : `${weightKg(f.availableQuantityForSale, (f as any).availableQuantityForSaleUnit)} KG`,
      brandName: f.brandName,
      workingProductName: f.workingProductName,
      produceQuantity: weightKg(f.produceQuantity, (f as any).produceQuantityUnit) === null ? f.produceQuantity : `${weightKg(f.produceQuantity, (f as any).produceQuantityUnit)} KG`,
      hasProcessingFacility: f.hasProcessingFacility,
      willingForContractFarming: f.willingForContractFarming,
      mainMarkets: f.mainMarkets,
      turnoverFY1: f.turnoverFY1,
      turnoverFY2: f.turnoverFY2,
      turnoverFY3: f.turnoverFY3,
      netProfitLossFY3: f.netProfitLossFY3,
      turnoverGrowthPercent: f.turnoverGrowthPercent,
      remarks: f.remarks,
      isSample: f.isSample,
      recordSource: f.recordSource,

      // MCA & Agricultural Registry Details
      activityOrProductFocus: f.activityOrProductFocus,
      authorizedCapital: f.authorizedCapital,
      cin: f.cin,
      companyStatus: f.companyStatus,
      dateOfIncorporation: f.dateOfIncorporation,
      emailAddress: f.emailAddress || f.emailId,
      fpoAge: f.fpoAge,
      registeredAddress: f.registeredAddress || f.fpoRegisteredAddress || f.fpoAddress,
      fpoRegisteredAddress: f.fpoRegisteredAddress || f.registeredAddress || f.fpoAddress,
      paidUpCapital: f.paidUpCapital,
      roc: f.roc,
      stateName: f.stateName,
      lastYearTurnoverLakhs: f.lastYearTurnoverLakhs,
      ceoPhone: f.ceoPhone || f.phone,
      districtName: f.district,
      contactNumber: f.contactNumber || f.phone,
      officeAddress: f.officeAddress || f.fpoOfficeAddress,
      fpoOfficeAddress: f.fpoOfficeAddress || f.officeAddress,
      involvedInInputs: f.involvedInInputs,
      otherBusinessActivities: f.otherBusinessActivities,
      supportingAgencies: f.supportingAgencies,
      totalLandCoverage: f.totalLandCoverage,
      commodities: cropValues,
    }
  })

  const seenApuKeys = new Set<string>()
  const uniqueApus = state.apus.filter((a) => {
    const source = a.sourceData || {}
    const registration = String(a.cin || a.registrationNumber || "").trim().toLocaleLowerCase()
    const sourceFile = String(source["Source File"] || "").trim().toLocaleLowerCase()
    const sourceRow = String(source["Source Row No."] || "").trim().toLocaleLowerCase()
    const key = registration ? `registration:${registration}` : sourceFile && sourceRow ? `source:${sourceFile}:${sourceRow}` : `id:${a.id}`
    if (seenApuKeys.has(key)) return false
    seenApuKeys.add(key)
    return true
  })
  const fromApus: MarkerItem[] = uniqueApus.map((a, i) => {
    const sourceVillage = a.sourceData?.Village == null ? undefined : String(a.sourceData.Village)
    const sourceBlock = a.sourceData?.Block == null ? undefined : String(a.sourceData.Block)
    const rawMaterialMou = Object.entries(a.sourceData || {}).find(([label]) => /^raw\s*material\s*\(\s*mou\s*\)$/i.test(label))?.[1]
    const rawApuCommodities = String(rawMaterialMou ?? (a.majorCrops || a.commodities || []).join("; ")).split(/[;,/|]/).map(item => item.trim()).filter(Boolean)
    const apuMatchCommodities = rawApuCommodities.some(item => !isMatchableCommodity(item, "raw_material"))
      ? []
      : [...new Set(rawApuCommodities.map(item => normalizeCommodity(item, "raw_material")).filter(Boolean))]
    const turnLakhs = a.lastYearTurnoverLakhs || (a.turnover ? (a.turnover.includes("Cr") ? `₹${Math.round(parseFloat(a.turnover.replace(/[^0-9.]/g, "") || "1") * 100)} Lakhs` : a.turnover) : undefined)
    const extractedPin = a.pincode || extractPincode(a.address) || undefined
    const coords = resolveMarkerCoordinates({
      x: a.longitude,
      y: a.latitude,
      pincode: extractedPin,
      address: a.address,
      locality: sourceVillage || a.address?.split(",")[0]?.trim(),
      block: sourceBlock,
      district: a.district,
      state: a.state,
      locationVerified: a.locationVerified,
      locationSource: a.locationSource,
    })

    return {
      id: 20000 + i,
      apiId: a.id,
      name: a.apuName,
      type: "apu" as const,
      x: coords.lng,
      y: coords.lat,
      locationVerified: coords.verified,
      locationSource: coords.source,
      crops: apuMatchCommodities,
      score: a.healthScore,
      district: a.district,
      state: a.state,
      members: a.members,
      turnover: a.turnover,
      capacity: recordWeightKg(a as unknown as Record<string, unknown>, "processingCapacity") ?? undefined,
      processingCapacity: recordWeightKg(a as unknown as Record<string, unknown>, "processingCapacity") === null ? a.processingCapacity : `${recordWeightKg(a as unknown as Record<string, unknown>, "processingCapacity")} KG`,
      procurementQuantity: recordWeightKg(a as unknown as Record<string, unknown>, "procurementQuantity") === null ? a.procurementQuantity : `${recordWeightKg(a as unknown as Record<string, unknown>, "procurementQuantity")} KG`,
      rawMaterialRequirements: recordWeightKg(a as unknown as Record<string, unknown>, "rawMaterialRequirements") === null ? a.rawMaterialRequirements : `${recordWeightKg(a as unknown as Record<string, unknown>, "rawMaterialRequirements")} KG`,
      isSample: a.isSample,
      recordSource: a.recordSource,
      lifecycle: a.lifecycle as MarkerItem["lifecycle"],
      availability: a.availability as MarkerItem["availability"],
      verified: a.verified,
      officer: a.officer,
      phone: a.phone,
      border: a.state !== "Chhattisgarh",
      pincode: a.pincode,
      address: a.address,
      block: sourceBlock,
      village: sourceVillage,
      locality: sourceVillage,

      // MCA & Agricultural Registry Details
      activityOrProductFocus: a.activityOrProductFocus || a.industryType,
      authorizedCapital: a.authorizedCapital,
      cin: a.cin,
      companyStatus: a.companyStatus,
      dateOfIncorporation: a.dateOfIncorporation,
      emailAddress: a.emailAddress,
      fpoAge: a.fpoAge,
      registeredAddress: a.registeredAddress || a.address,
      paidUpCapital: a.paidUpCapital,
      roc: a.roc,
      stateName: a.state,
      lastYearTurnoverLakhs: turnLakhs,
      ceoName: a.ceoName || a.officer,
      ceoPhone: a.ceoPhone || a.phone,
      districtName: a.district,
      contactNumber: a.contactNumber || a.phone,
      officeAddress: a.officeAddress || a.address,
      involvedInInputs: a.involvedInInputs,
      womenMembers: a.womenMembers,
      otherBusinessActivities: a.otherBusinessActivities,
      supportingAgencies: a.supportingAgencies,
      totalLandCoverage: a.totalLandCoverage,
      commodities: apuMatchCommodities,
      sourceData: a.sourceData,
    }
  })

  return [...fromFpos, ...fromApus]
}

// ── Reset & Segregate Sample/Demo Records ──────────────────────────
export function resetSampleData(): void {
  requireAdminAuth("resetSampleData")
  // Retain official/imported records, regenerate demo sample records
  const officialFpos = state.fpos.filter((f) => !f.isSample)
  const freshSeeds = seedFPOs()
  state = { ...state, fpos: [...officialFpos, ...freshSeeds] }
  addAuditLog("CREATE", "FPO", undefined, undefined, `Reset demonstration sample data (${freshSeeds.length} records)`)
  persist()
  emit()
}

export async function addSeedData(): Promise<{ addedFpos: number; addedApus: number; updatedFpos: number; updatedApus: number }> {
  requireAdminAuth("addSeedData")
  const result = await bulkApi.addSeedData()
  await refreshAdminRecords(true)
  return {
    addedFpos: result.added_fpos,
    addedApus: result.added_apus,
    updatedFpos: result.updated_fpos,
    updatedApus: result.updated_apus,
  }
}

export async function clearSeedData(): Promise<{ deletedFpos: number; deletedApus: number }> {
  requireAdminAuth("clearSeedData")
  const result = await bulkApi.deleteSeedData()
  const fpos = state.fpos.filter((record) => !record.isSample)
  const apus = state.apus.filter((record) => !record.isSample)
  state = { ...state, fpos, apus }
  const removedFpos = result.deleted_fpos
  const removedApus = result.deleted_apus
  addAuditLog("DELETE", "Settings", undefined, undefined, `Deleted ${removedFpos} seed FPOs and ${removedApus} seed APUs`)
  emit()
  return { deletedFpos: removedFpos, deletedApus: removedApus }
}

export async function clearOriginalData(): Promise<{ deletedFpos: number; deletedApus: number }> {
  requireAdminAuth("clearOriginalData")
  const result = await bulkApi.deleteOriginalData()
  const fpos = state.fpos.filter((record) => record.isSample)
  const apus = state.apus.filter((record) => record.isSample)
  state = { ...state, fpos, apus }
  knownFpoIds.clear()
  knownApuIds.clear()
  fpos.forEach((record) => knownFpoIds.add(record.id))
  apus.forEach((record) => knownApuIds.add(record.id))
  addAuditLog("DELETE", "Settings", undefined, undefined, `Deleted ${result.deleted_fpos} original FPOs and ${result.deleted_apus} original APUs`)
  persist()
  emit()
  return { deletedFpos: result.deleted_fpos, deletedApus: result.deleted_apus }
}

export async function clearRegistryTypeData(
  source: "seed" | "original",
  entityType: "fpo" | "apu",
): Promise<number> {
  requireAdminAuth(`clear${source}${entityType}`)
  const result = source === "seed"
    ? await bulkApi.deleteSeedData(entityType)
    : await bulkApi.deleteOriginalData(entityType)
  const removed = entityType === "fpo" ? result.deleted_fpos : result.deleted_apus
  if (entityType === "fpo") {
    const fpos = state.fpos.filter((record) => source === "seed" ? !record.isSample : record.isSample)
    state = { ...state, fpos }
    knownFpoIds.clear()
    fpos.forEach((record) => knownFpoIds.add(record.id))
  } else {
    const apus = state.apus.filter((record) => source === "seed" ? !record.isSample : record.isSample)
    state = { ...state, apus }
    knownApuIds.clear()
    apus.forEach((record) => knownApuIds.add(record.id))
  }
  addAuditLog("DELETE", entityType.toUpperCase() as "FPO" | "APU", undefined, undefined, `Deleted ${removed} ${source} ${entityType.toUpperCase()} records`)
  persist()
  emit()
  return removed
}

export function clearSampleData(): void {
  requireAdminAuth("clearSampleData")
  const officialFpos = state.fpos.filter((f) => !f.isSample)
  const removed = state.fpos.length - officialFpos.length
  state = { ...state, fpos: officialFpos }
  addAuditLog("DELETE", "FPO", undefined, undefined, `Cleared ${removed} demonstration sample records`)
  persist()
  emit()
}

export function restoreFPOsBackup(): boolean {
  requireAdminAuth("restoreFPOsBackup")
  return false
}

// ── Reset data ──────────────────────────────────────────────────────
export function resetAllData(): void {
  state = {
    fpos: seedFPOs(),
    apus: seedAPUs(),
    users: [],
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
