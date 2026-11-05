import { useSyncExternalStore } from "react"

export type PanelState = "open" | "rail" | "hidden"

const STORE_RUNTIME_VERSION = "native-store-v1"

if (import.meta.hot) {
  try {
    if (sessionStorage.getItem("cg-map-store-runtime") !== STORE_RUNTIME_VERSION) {
      sessionStorage.setItem("cg-map-store-runtime", STORE_RUNTIME_VERSION)
      queueMicrotask(() => window.location.reload())
    }
  } catch {
    // Storage can be disabled in embedded/private browser contexts.
  }
}

interface UiState {
  search: string
  district: string
  type: "Both" | "FPO" | "APU"
  crop: string
  verifiedOnly: boolean
  selectedId: string | null
  panelState: PanelState
  panelWidth: number
  tabletPanelOpen: boolean
  mobileSnap: "peek" | "half" | "full"
  setSearch: (value: string) => void
  setFilter: <K extends "district" | "type" | "crop" | "verifiedOnly",>(
    key: K,
    value: UiState[K],
  ) => void
  setSelectedId: (id: string | null) => void
  setPanelState: (value: PanelState) => void
  setPanelWidth: (value: number) => void
  setTabletPanelOpen: (value: boolean) => void
  setMobileSnap: (value: UiState["mobileSnap"]) => void
  resetFilters: () => void
}

interface PersistedPanel {
  panelState?: PanelState
  panelWidth?: number
}

const params = new URLSearchParams(window.location.search)
const savedType = params.get("type")
const defaultPanelState: PanelState =
  window.innerWidth >= 1024
    ? "open"
    : window.innerWidth >= 640
      ? "rail"
      : "open"
const listeners = new Set<() => void>()

function readPersistedPanel(): PersistedPanel {
  try {
    const raw = localStorage.getItem("cg-map-panel")
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if ("state" in parsed)
      return parsed.state as PersistedPanel | undefined ?? {}
    return parsed as PersistedPanel
  } catch {
    return {}
  }
}

function writePersistedPanel(value: unknown): void {
  try {
    localStorage.setItem("cg-map-panel", JSON.stringify(value))
  } catch {
    // Keep the dashboard usable when browser storage is unavailable or full.
  }
}

const persisted = readPersistedPanel()
const PANEL_WIDTH_MIGRATION = "cg-map-panel-width-280-v1"
let hasMigratedPanelWidth = false
try {
  hasMigratedPanelWidth = localStorage.getItem(PANEL_WIDTH_MIGRATION) === "true"
} catch {
  // Use the default panel width when browser storage is unavailable.
}
const initialPanelWidth =
  !hasMigratedPanelWidth && (persisted.panelWidth ?? 280) > 280
    ? 280
    : Math.max(240, Math.min(400, persisted.panelWidth ?? 280))

if (!hasMigratedPanelWidth) {
  writePersistedPanel({
      state: {
        panelState: persisted.panelState ?? defaultPanelState,
        panelWidth: initialPanelWidth,
      },
    })
  try {
    localStorage.setItem(PANEL_WIDTH_MIGRATION, "true")
  } catch {
    // Persistence is optional; use defaults for this session.
  }
}

function persistPanel(next: UiState) {
  writePersistedPanel({
      state: {
        panelState: next.panelState,
        panelWidth: next.panelWidth,
      },
    })
}

function setState(patch: Partial<UiState>) {
  state = { ...state, ...patch }
  if ("panelState" in patch || "panelWidth" in patch) persistPanel(state)
  listeners.forEach((listener) => listener())
}

let state: UiState = {
  search: params.get("q") ?? "",
  district: params.get("district") ?? "All districts",
  type: savedType === "FPO" || savedType === "APU" ? savedType : "Both",
  crop: params.get("crop") ?? "All crops",
  verifiedOnly: params.get("verified") !== "false",
  selectedId: null,
  panelState: persisted.panelState ?? defaultPanelState,
  panelWidth: initialPanelWidth,
  tabletPanelOpen: false,
  mobileSnap: "peek",
  setSearch: (search) => setState({ search }),
  setFilter: (key, value) => setState({ [key]: value } as Partial<UiState>),
  setSelectedId: (selectedId) => setState({ selectedId }),
  setPanelState: (panelState) => setState({ panelState }),
  setPanelWidth: (panelWidth) => setState({ panelWidth }),
  setTabletPanelOpen: (tabletPanelOpen) => setState({ tabletPanelOpen }),
  setMobileSnap: (mobileSnap) => setState({ mobileSnap }),
  resetFilters: () =>
    setState({
      search: "",
      district: "All districts",
      type: "Both",
      crop: "All crops",
      verifiedOnly: true,
    }),
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getState() {
  return state
}

interface UseUiStore {
  (): UiState
  getState: () => UiState
}

export const useUiStore = Object.assign(
  function useUiStore(): UiState {
    return useSyncExternalStore(subscribe, getState, getState)
  },
  { getState },
) as UseUiStore
