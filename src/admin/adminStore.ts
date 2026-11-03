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
import { BILINGUAL_FPO_HEADERS } from "./csvParser"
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

// ── Migration & Safe Backup of Legacy/Sample Records ────────────────
export function backupFPOsToLocalStorage(): boolean {
  return false
}

export function migrateFPOs(rawList: any[]): FPORecord[] {
  // Safe backup before any migration modifications
  backupFPOsToLocalStorage()

  return rawList.map((f, i) => {
    const isSampleRecord =
      f.isSample !== undefined
        ? Boolean(f.isSample)
        : f.recordSource === "sample" || (typeof f.id === "string" && f.id.startsWith("fpo-"))

    const blocks = getBlocksForDistrict(f.district)
    const assignedBlock = f.block || (blocks.length > 0 ? blocks[i % blocks.length] : f.district || "Main Block")
    const village = f.village || `Gram ${assignedBlock}`
    const agency = f.promotingAgency || (i % 3 === 0 ? "NABARD" : i % 3 === 1 ? "SFAC" : "NCDC")
    const women = f.womenMembers

    return {
      ...f,
      sNo: f.sNo ?? i + 1,
      district: f.district || "Raipur",
      block: assignedBlock,
      village: village,
      fpoName: f.fpoName || `FPO ${i + 1}`,
      legalForm: f.legalForm || "Farmer Producer Company",
      registrationNumber: f.registrationNumber || `CG/FPO/${String(i + 1).padStart(4, "0")}`,
      registrationDate: f.registrationDate || f.dateOfIncorporation || "2021-04-15",
      fpoAddress: f.fpoAddress || `${village}, Block ${assignedBlock}, ${f.district || ""}`,
      promotingAgency: agency,
      otherPromotingAgency: f.otherPromotingAgency,
      fundName: f.fundName || "Central Sector Scheme (CSS 10,000 FPOs)",
      resourceInstitution: f.resourceInstitution || "CG Agriculture Dept / NABARD",
      cbboName: f.cbboName || "Madhya Bharat Consortium / State Resource Agency",
      cbboContact: f.cbboContact || "+91-94252-00000",
      emailId:
        f.emailId ||
        f.emailAddress ||
        `${(f.fpoName || "fpo").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16)}@cgfpo.org`,
      ceoName: f.ceoName || f.officer || "Rameshwar Mandavi",
      ceoContact: f.ceoContact || f.ceoPhone || f.phone || "+91-98261-00000",
      alternativeContact: f.alternativeContact || "+91-94060-00000",
      members: f.members,
      womenMembers: women,
      licenses: f.licenses || "Seed, Fertilizer & FSSAI Food License",
      cropName: f.cropName || (f.majorCrops ? f.majorCrops.join("; ") : "Paddy; Pulses"),
      availableQuantityForSale: f.availableQuantityForSale,
      brandName: f.brandName || "Chhattisgarh Kisan Brand",
      workingProductName: f.workingProductName || "Graded Grains, Cold-pressed Oils, Packaged Pulses",
      produceQuantity: f.produceQuantity,
      latitude: f.latitude || 21.25,
      longitude: f.longitude || 81.63,
      hasProcessingFacility: f.hasProcessingFacility ?? (i % 2 === 0 ? "Yes" : "No"),
      willingForContractFarming: f.willingForContractFarming ?? (i % 3 !== 0 ? "Yes" : "No"),
      mainMarkets: f.mainMarkets || "District Krishi Mandi, e-NAM, Local APMC",
      turnoverFY1: f.turnoverFY1,
      turnoverFY2: f.turnoverFY2,
      turnoverFY3: f.turnoverFY3,
      netProfitLossFY3: f.netProfitLossFY3,
      turnoverGrowthPercent: f.turnoverGrowthPercent,
      remarks: f.remarks || (isSampleRecord ? "Sample/Demo Data for system verification & testing" : "Official Verified Record"),
      isSample: isSampleRecord,
      recordSource: f.recordSource || (isSampleRecord ? "sample" : "official"),
    }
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

const fromApi = (row: Record<string, unknown>) => Object.fromEntries(
  Object.entries(row).map(([key, value]) => [key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()), value]),
)
const toApi = (record: Record<string, unknown>) => Object.fromEntries(
  Object.entries(record).filter(([key]) => !["id", "createdAt", "updatedAt", "createdBy"].includes(key))
    .map(([key, value]) => [key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), Array.isArray(value) ? value.join(";") : value]),
)

let hydration: Promise<void> | null = null
let registryHydrated = false
// Track IDs this browser has actually loaded so reconciliation never deletes
// records another user created after this browser's last refresh.
const knownFpoIds = new Set<string>()
const knownApuIds = new Set<string>()
async function listAll<T>(list: (params: { page: number; page_size: number }) => Promise<{ items: T[]; pages: number }>): Promise<T[]> {
  const first = await list({ page: 1, page_size: 500 })
  const rest = await Promise.all(Array.from({ length: Math.max(0, first.pages - 1) }, (_, index) => list({ page: index + 2, page_size: 500 })))
  return [...first.items, ...rest.flatMap((page) => page.items)]
}
export function refreshAdminRecords(force = false): Promise<void> {
  if (force) { hydration = null; registryHydrated = false }
  if (hydration) return hydration
  hydration = Promise.all([listAll(fpoApi.list), listAll(apuApi.list)])
    .then(([fpoItems, apuItems]) => {
      const fpos = fpoItems.map((item) => {
        const raw = fromApi(item as Record<string, unknown>)
        const row = raw as unknown as FPORecord
        row.majorCrops = typeof raw.majorCrops === "string" ? raw.majorCrops.split(";").filter(Boolean) : []
        row.commodities = typeof raw.commodities === "string" ? raw.commodities.split(";").filter(Boolean) : []
        return row
      })
      const apus = apuItems.map((item) => {
        const raw = fromApi(item as Record<string, unknown>)
        const row = raw as unknown as APURecord
        row.majorCrops = typeof raw.majorCrops === "string" ? raw.majorCrops.split(";").filter(Boolean) : []
        row.commodities = typeof raw.commodities === "string" ? raw.commodities.split(";").filter(Boolean) : []
        return row
      })
      state = { ...state, fpos, apus }
      knownFpoIds.clear()
      knownApuIds.clear()
      fpos.forEach((row) => knownFpoIds.add(row.id))
      apus.forEach((row) => knownApuIds.add(row.id))
      registryHydrated = true
      emit()
    }).catch((error) => {
      hydration = null
      console.error("Could not hydrate FPO/APU records from the API", error)
    })
  return hydration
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
          await api.update(record.id, payload)
          existing.delete(record.id)
        } else {
          const created = await api.create(payload) as Record<string, unknown>
          const local = kind === "FPO" ? state.fpos : state.apus
          const updated = local.map((item) => item === record ? { ...item, id: String(created.id) } : item)
          state = kind === "FPO" ? { ...state, fpos: updated as FPORecord[] } : { ...state, apus: updated as APURecord[] }
          knownIds.add(String(created.id))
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
export function createFPO(data: Omit<FPORecord, "id" | "createdAt" | "updatedAt" | "createdBy">): FPORecord {
  requireAdminAuth("createFPO")

  const pin = data.pincode || extractPincode(data.fpoAddress) || undefined
  let lat = data.latitude
  let lng = data.longitude
  if (!lat || !lng || isNaN(lat) || isNaN(lng) || lat === 0 || lng === 0) {
    const resolved = resolveMarkerCoordinates({
      x: lng,
      y: lat,
      pincode: pin,
      address: data.fpoAddress,
      district: data.district,
      state: data.stateName || "Chhattisgarh",
    })
    lat = resolved.lat
    lng = resolved.lng
  }

  const record: FPORecord = {
    ...data,
    latitude: lat,
    longitude: lng,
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

  let lat = updates.latitude !== undefined ? updates.latitude : old.latitude
  let lng = updates.longitude !== undefined ? updates.longitude : old.longitude
  const addr = updates.fpoAddress !== undefined ? updates.fpoAddress : old.fpoAddress
  const pin = updates.pincode || extractPincode(addr) || old.pincode

  if ((!lat || !lng || isNaN(lat) || isNaN(lng) || lat === 0 || lng === 0) && (pin || addr || updates.district)) {
    const resolved = resolveMarkerCoordinates({
      x: lng,
      y: lat,
      pincode: pin,
      address: addr,
      district: updates.district || old.district,
      state: updates.stateName || old.stateName || "Chhattisgarh",
    })
    lat = resolved.lat
    lng = resolved.lng
  }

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
    latitude: lat,
    longitude: lng,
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
  const pin = data.pincode || extractPincode(data.address) || undefined
  let lat = data.latitude
  let lng = data.longitude
  if (!lat || !lng || isNaN(lat) || isNaN(lng) || lat === 0 || lng === 0) {
    const resolved = resolveMarkerCoordinates({
      x: lng,
      y: lat,
      pincode: pin,
      address: data.address,
      district: data.district,
      state: data.state || "Chhattisgarh",
    })
    lat = resolved.lat
    lng = resolved.lng
  }
  const record: APURecord = {
    ...data,
    isSample: data.isSample ?? false,
    recordSource: data.recordSource || (data.isSample ? "sample" : "manual"),
    latitude: lat,
    longitude: lng,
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
  let lat = updates.latitude !== undefined ? updates.latitude : old.latitude
  let lng = updates.longitude !== undefined ? updates.longitude : old.longitude
  const addr = updates.address !== undefined ? updates.address : old.address
  const pin = updates.pincode || extractPincode(addr) || old.pincode

  if ((!lat || !lng || isNaN(lat) || isNaN(lng) || lat === 0 || lng === 0) && (pin || addr || updates.district)) {
    const resolved = resolveMarkerCoordinates({
      x: lng,
      y: lat,
      pincode: pin,
      address: addr,
      district: updates.district || old.district,
      state: updates.state || old.state || "Chhattisgarh",
    })
    lat = resolved.lat
    lng = resolved.lng
  }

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
    latitude: lat,
    longitude: lng,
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
    const regNo = (r.registrationNumber || "").toLowerCase().trim()
    const name = (r.fpoName || "").toLowerCase().trim()

    const existingIdx = currentFpos.findIndex((f) => {
      if (regNo && f.registrationNumber && f.registrationNumber.toLowerCase().trim() === regNo) {
        return true
      }
      if (name && f.fpoName.toLowerCase().trim() === name) {
        return true
      }
      return false
    })

    if (existingIdx !== -1) {
      if (mode === "update_existing") {
        const existingFpo = currentFpos[existingIdx]
        const oldCrops = existingFpo.majorCrops || []
        const newCrops = r.majorCrops || []
        const mergedCrops = Array.from(new Set([...oldCrops, ...newCrops]))

        currentFpos[existingIdx] = {
          ...existingFpo,
          ...r,
          majorCrops: mergedCrops.length > 0 ? mergedCrops : (r.majorCrops || oldCrops),
          cropName: mergedCrops.length > 0 ? mergedCrops.join(", ") : (r.cropName || existingFpo.cropName),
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
  const newRecords = records.map((r) => ({
    ...r,
    isSample: r.isSample ?? false,
    recordSource: r.recordSource || (r.isSample ? "sample" : "imported"),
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
  void settingsApi.update(state.settings as unknown as Record<string, unknown>).catch((error) => console.error("Dashboard settings could not be saved", error))
  emit()
}

// ── Export functionality ────────────────────────────────────────────
export function exportFPOsCSV(recordsToExport?: FPORecord[]): string {
  const records = recordsToExport || state.fpos
  const titleRow = "FPO Details - District Wise (जिलावार कृषक उत्पादक संगठन (FPO) का विवरण)" + ",".repeat(37)
  const headers = BILINGUAL_FPO_HEADERS.join(",")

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

    const extractedPin = f.pincode || extractPincode(f.fpoAddress) || extractPincode(f.registeredAddress) || undefined
    const fullAddress = f.fpoAddress || f.registeredAddress || `${f.village ? f.village + ", " : ""}${f.block ? f.block + ", " : ""}${f.district}`

    const coords = resolveMarkerCoordinates({
      x: f.longitude,
      y: f.latitude,
      pincode: extractedPin,
      address: fullAddress,
      fpoAddress: f.fpoAddress,
      city: f.village,
      block: f.block,
      district: f.district,
      state: f.stateName,
    })

    return {
      id: 10000 + i,
      apiId: f.id,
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
      production: (() => {
        const sourceQuantity = f.produceQuantity || f.availableQuantityForSale
        const value = Number(String(sourceQuantity || "").replace(/,/g, "").match(/\d+(?:\.\d+)?/)?.[0])
        return Number.isFinite(value) && value > 0 ? value : undefined
      })(),
      lifecycle: (f.lifecycle as MarkerItem["lifecycle"]) || "Active",
      availability: (f.availability as MarkerItem["availability"]) || "Available",
      verified: f.verified,
      officer: f.officer,
      phone: f.phone,
      border: f.stateName !== "Chhattisgarh",
      pincode: extractedPin,
      address: fullAddress,
      fpoAddress: f.fpoAddress || fullAddress,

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
      availableQuantityForSale: f.availableQuantityForSale,
      brandName: f.brandName,
      workingProductName: f.workingProductName,
      produceQuantity: f.produceQuantity,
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
      ceoPhone: f.ceoPhone || f.phone || "+91-98261-00000",
      districtName: f.district,
      contactNumber: f.contactNumber || f.phone || "+91-98261-00000",
      officeAddress: f.officeAddress || f.fpoOfficeAddress || f.fpoAddress || `Kisan Seva Kendra, ${f.district}, ${f.stateName}`,
      fpoOfficeAddress: f.fpoOfficeAddress || f.officeAddress || f.fpoAddress || `Kisan Seva Kendra, ${f.district}, ${f.stateName}`,
      involvedInInputs: f.involvedInInputs !== undefined ? f.involvedInInputs : "Yes (Certified Seeds, Bio-Fertilisers, Micro-Nutrients)",
      otherBusinessActivities: f.otherBusinessActivities || "Custom Hiring Center (Machinery), Soil Testing Support & Drone Spraying",
      supportingAgencies: f.supportingAgencies || f.resourceInstitution || f.programmeName || "NABARD / SFAC / State Agriculture Dept",
      totalLandCoverage: f.totalLandCoverage || `${Math.round(mem * 2.4).toLocaleString()} Acres`,
      commodities: f.commodities && f.commodities.length > 0 ? f.commodities : f.majorCrops,
    }
  })

  const fromApus: MarkerItem[] = state.apus.map((a, i) => {
    const incDate = a.dateOfIncorporation || "2019-06-20"
    const turnLakhs = a.lastYearTurnoverLakhs || (a.turnover ? (a.turnover.includes("Cr") ? `₹${Math.round(parseFloat(a.turnover.replace(/[^0-9.]/g, "") || "1") * 100)} Lakhs` : a.turnover) : undefined)
    const extractedPin = a.pincode || extractPincode(a.address) || undefined
    const coords = resolveMarkerCoordinates({
      x: a.longitude,
      y: a.latitude,
      pincode: extractedPin,
      address: a.address,
      district: a.district,
      state: a.state,
    })

    return {
      id: 20000 + i,
      apiId: a.id,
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
      capacity: (() => {
        const value = Number(String(a.processingCapacity || "").replace(/,/g, "").match(/\d+(?:\.\d+)?/)?.[0])
        return Number.isFinite(value) && value > 0 ? value : undefined
      })(),
      processingCapacity: a.processingCapacity,
      procurementQuantity: a.procurementQuantity,
      rawMaterialRequirements: a.rawMaterialRequirements,
      isSample: a.isSample,
      recordSource: a.recordSource,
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

export function addSeedData(): void {
  requireAdminAuth("addSeedData")
  const existingFpoIds = new Set(state.fpos.map((record) => record.id))
  const existingApuIds = new Set(state.apus.map((record) => record.id))
  const fpos = seedFPOs().filter((record) => !existingFpoIds.has(record.id))
  const apus = seedAPUs().filter((record) => !existingApuIds.has(record.id))
  state = { ...state, fpos: [...state.fpos, ...fpos], apus: [...state.apus, ...apus] }
  addAuditLog("CREATE", "Settings", undefined, undefined, `Added ${fpos.length} seed FPOs and ${apus.length} seed APUs`)
  persist()
  emit()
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

export function clearOriginalData(): void {
  requireAdminAuth("clearOriginalData")
  const fpos = state.fpos.filter((record) => record.isSample)
  const apus = state.apus.filter((record) => record.isSample)
  const removedFpos = state.fpos.length - fpos.length
  const removedApus = state.apus.length - apus.length
  state = { ...state, fpos, apus }
  addAuditLog("DELETE", "Settings", undefined, undefined, `Deleted ${removedFpos} original FPOs and ${removedApus} original APUs`)
  persist()
  emit()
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
