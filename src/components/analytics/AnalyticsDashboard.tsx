import { confirmedDetailKg, fpoQuantity } from "../../utils/cropDetails"
import { weightKg, kgView } from "../../utils/weight"
import { useEffect, useMemo, useRef, useState } from "react"
import { useAdminStore } from "../../admin/adminStore"

type Props = { onClose: () => void }
const fmt = (n: number) => n.toLocaleString("en-IN")
const numeric = (value: unknown) => weightKg(value) ?? 0
const measured = (value: unknown): { value: number; unit: string } | null => {
  const kg = weightKg(value)
  return kg === null ? null : { value: kg, unit: "KG" }
}
const sumComparable = (records: any[], field: string) => {
  const values = records.map(record => measured(record[field])).filter(Boolean) as { value: number; unit: string }[]
  const units = new Set(values.map(item => item.unit))
  if (!values.length || units.size !== 1) return null
  return { value: values.reduce((sum, item) => sum + item.value, 0), unit: values[0].unit, count: values.length }
}
const measureLabel = (result: ReturnType<typeof sumComparable>) => result ? `${fmt(result.value)}${result.unit ? ` ${result.unit}` : ""}` : "Unavailable"
const listText = (value: unknown) => Array.isArray(value) ? value.map(String) : String(value ?? "").split(/[;,/|]/).map(v => v.trim()).filter(Boolean)
const cropMatches = (record: any, crop: string) => !crop || crop === "All crops" || listText(record.majorCrops ?? record.cropName ?? record.commodities).some(c => c.toLowerCase() === crop.toLowerCase())

function Card({ title, sub, children, className = "" }: { title: string; sub?: string; children: React.ReactNode; className?: string }) {
  return <section className={`an-card ${className}`}><div className="an-card-head"><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div></div>{children}</section>
}

function OrganizationFilter({ label, placeholder, value, options, onChange }: { label: string; placeholder: string; value: string; options: string[]; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const rootRef = useRef<HTMLDivElement>(null)
  const listId = `organization-options-${label.toLowerCase()}`
  const filtered = options.filter(option => option.toLowerCase().includes(query.trim().toLowerCase()))

  useEffect(() => {
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener("pointerdown", closeOnOutsideClick)
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick)
  }, [])

  return <div className={`an-org-filter ${open ? "is-open" : ""}`} ref={rootRef}>
    <span className="an-org-filter-label">{label}</span>
    <div className="an-org-filter-control">
      <input
        aria-label={`Search ${label}s`}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        placeholder={placeholder}
        value={open ? query : value === placeholder ? "" : value}
        onFocus={() => { setQuery(""); setOpen(true) }}
        onChange={event => { setQuery(event.target.value); setOpen(true) }}
        onKeyDown={event => {
          if (event.key === "Escape") { setOpen(false); setQuery("") }
          if (event.key === "Enter" && filtered.length === 1) { onChange(filtered[0]); setOpen(false); setQuery("") }
        }}
      />
      {value !== placeholder && !open ? <button type="button" className="an-org-filter-clear" aria-label={`Clear ${label} filter`} onClick={() => { onChange(placeholder); setQuery("") }}>&#215;</button> : <span className="an-org-filter-chevron">&#9662;</span>}
    </div>
    {open && <div className="an-org-filter-menu" id={listId} role="listbox" aria-label={`${label} options`}>
      <div className="an-org-filter-menu-count">{filtered.length} {label}{filtered.length === 1 ? "" : "s"}</div>
      <button type="button" role="option" aria-selected={value === placeholder} className={`an-org-filter-option ${value === placeholder ? "selected" : ""}`} onMouseDown={event => event.preventDefault()} onClick={() => { onChange(placeholder); setOpen(false); setQuery("") }}>{placeholder}</button>
      {filtered.length ? filtered.map(option => <button type="button" role="option" aria-selected={value === option} className={`an-org-filter-option ${value === option ? "selected" : ""}`} key={option} onMouseDown={event => event.preventDefault()} onClick={() => { onChange(option); setOpen(false); setQuery("") }}>{option}</button>) : <div className="an-org-filter-empty">No {label.toLowerCase()}s match “{query}”</div>}
    </div>}
  </div>
}

export default function AnalyticsDashboard({ onClose }: Props) {
  const { fpos, apus } = useAdminStore()
  const [masterOnly, setMasterOnly] = useState(true)
  const dbFpos = useMemo(() => fpos.filter((f: any) => !f.isSample && f.recordSource !== "sample" && (!masterOnly || Boolean(f.externalFpoId))).map(kgView), [fpos, masterOnly])
  const dbApus = useMemo(() => apus.filter((a: any) => !a.isSample && a.recordSource !== "sample").map(kgView), [apus])
  const [filters, setFilters] = useState({ state: "All states", district: "All districts", block: "All blocks", fpo: "All FPOs", apu: "All APUs", crop: "All crops" })
  const [locationFiltersOpen, setLocationFiltersOpen] = useState(true)
  const [organizationFiltersOpen, setOrganizationFiltersOpen] = useState(true)
  const [focusCrop, setFocusCrop] = useState("")
  const [opportunityOpen, setOpportunityOpen] = useState(false)
  const [selectedOpportunityCrop, setSelectedOpportunityCrop] = useState("")
  const [section, setSection] = useState("Overview")
  const [apuIndustry, setApuIndustry] = useState("All industry types")
  const [apuSort, setApuSort] = useState("capacity")
  const [dateFrom, setDateFrom] = useState("")
  const [dateTo, setDateTo] = useState("")
  const tutorialSeenKey = "fpo-apu-analytics-tutorial-seen-v2"
  const [tutorialStep, setTutorialStep] = useState<number | null>(() => {
    try {
      return localStorage.getItem(tutorialSeenKey) ? null : 0
    } catch {
      return 0
    }
  })
  const tutorialSteps = [
    { target: ".an-topbar nav", title: "Move around the dashboard", text: "Use these tabs to jump between the overview, supply, production and performance sections." },
    { target: ".an-filter-panel", title: "Narrow the records", text: "Choose a State, District or Block, then focus on an FPO, APU or Crop. The selections update the figures and charts." },
    { target: ".an-kpis", title: "Read the key indicators", text: "These cards summarize the filtered network, farmers, production, procurement gap and processing capacity." },
    { target: ".an-main-grid", title: "Explore charts and analytics", text: "Compare demand with supply, review district rankings and inspect processing performance. Select a crop or district to drill into the data." },
    { target: ".an-export", title: "Save a PDF", text: "Choose Export PDF to open your browser’s print dialog. Select “Save as PDF” to keep a copy." },
    { target: ".an-close", title: "Explore the interactive map", text: "Return to the map to zoom with its controls or scroll, pan by dragging, select FPO/APU markers, and open their location details." },
  ]
  useEffect(() => {
    if (tutorialStep === null) return
    const target = document.querySelector(tutorialSteps[tutorialStep].target)
    target?.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" })
    target?.classList.add("an-tour-highlight")
    return () => target?.classList.remove("an-tour-highlight")
  }, [tutorialStep])
  const finishTutorial = () => {
    try {
      localStorage.setItem(tutorialSeenKey, "1")
    } catch {
      // The tutorial remains usable when browser storage is unavailable.
    }
    setTutorialStep(null)
  }
  useEffect(() => {
    if (!opportunityOpen) return
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpportunityOpen(false) }
    window.addEventListener("keydown", closeOnEscape)
    return () => window.removeEventListener("keydown", closeOnEscape)
  }, [opportunityOpen])
  const recordInDateRange = (record: any) => {
    if (!dateFrom && !dateTo) return true
    const created = String(record.createdAt ?? "").slice(0, 10)
    return Boolean(created && (!dateFrom || created >= dateFrom) && (!dateTo || created <= dateTo))
  }
  const selectedFpos = useMemo(() => dbFpos.filter((f: any) => (filters.state === "All states" || f.stateName === filters.state) && (filters.district === "All districts" || f.district === filters.district) && (filters.block === "All blocks" || f.block === filters.block) && (filters.fpo === "All FPOs" || String(f.fpoName).toLowerCase() === filters.fpo.toLowerCase()) && cropMatches(f, filters.crop) && recordInDateRange(f)), [dbFpos, filters, dateFrom, dateTo])
  const selectedApus = useMemo(() => dbApus.filter((a: any) => (filters.state === "All states" || a.state === filters.state) && (filters.district === "All districts" || a.district === filters.district) && (filters.apu === "All APUs" || String(a.apuName).toLowerCase() === filters.apu.toLowerCase()) && cropMatches(a, filters.crop) && recordInDateRange(a)), [dbApus, filters, dateFrom, dateTo])
  const apuAnalyticsRecords = useMemo(() => selectedApus.filter((a: any) => {
    if (apuIndustry !== "All industry types" && a.industryType !== apuIndustry) return false
    return true
  }), [selectedApus, apuIndustry])
  const apuIndustries = useMemo(() => Array.from(new Set(selectedApus.map((a: any) => a.industryType).filter(Boolean))).sort(), [selectedApus])
  const apuCapacityTotal = sumComparable(apuAnalyticsRecords, "processingCapacity")
  const apuProcurementTotal = sumComparable(apuAnalyticsRecords, "procurementQuantity")
  const apuRequirementTotal = sumComparable(apuAnalyticsRecords, "rawMaterialRequirements")
  const apuRows = useMemo(() => apuAnalyticsRecords.map((a: any) => ({
    ...a,
    capacityMeasure: measured(a.processingCapacity),
    procurementMeasure: measured(a.procurementQuantity),
    healthMeasure: a.healthScore !== null && a.healthScore !== undefined && String(a.healthScore).trim() !== "" && Number.isFinite(Number(a.healthScore)) ? Number(a.healthScore) : null,
  })).sort((a: any, b: any) => {
    const field = apuSort === "capacity" ? "capacityMeasure" : apuSort === "procurement" ? "procurementMeasure" : "healthMeasure"
    const av = typeof a[field] === "object" ? a[field]?.value : a[field]
    const bv = typeof b[field] === "object" ? b[field]?.value : b[field]
    return (bv ?? -Infinity) - (av ?? -Infinity)
  }), [apuAnalyticsRecords, apuSort])
  const crops = useMemo(() => Array.from(new Set([...dbFpos.flatMap((f: any) => listText(f.majorCrops ?? f.cropName)), ...dbApus.flatMap((a: any) => listText(a.majorCrops ?? a.commodities))])).sort(), [dbFpos, dbApus])
  const apuCropRows = useMemo(() => crops.filter(crop => filters.crop === "All crops" || crop === filters.crop).map(crop => {
    const records = apuAnalyticsRecords.filter((a: any) => cropMatches(a, crop))
    return { crop, requirement: sumComparable(records, "rawMaterialRequirements"), procurement: sumComparable(records, "procurementQuantity"), records: records.length }
  }).filter(row => row.records), [apuAnalyticsRecords, crops, filters.crop])
  const cropData = useMemo(() => {
    const names = filters.crop !== "All crops" ? [filters.crop] : crops
    return names.map(crop => {
      const demandValues = selectedApus.filter((a: any) => cropMatches(a, crop) && listText(a.majorCrops).length === 1).map((a: any) => weightKg(a.procurementQuantity)).filter((v): v is number => v !== null)
      const supplyValues = selectedFpos.filter((f: any) => cropMatches(f, crop)).map((f: any) => fpoQuantity(f, "available", crop))
      return { crop, demand: demandValues.reduce((sum, v) => sum + v, 0), supply: supplyValues.reduce((sum, v) => sum + v, 0), comparable: demandValues.length > 0 || supplyValues.length > 0 }
    }).filter(row => row.comparable)
  }, [selectedFpos, selectedApus, crops, filters.crop])
  const districts = useMemo(() => Array.from(new Set(selectedFpos.map((f: any) => f.district).filter(Boolean))).map(n => ({ n, v: selectedFpos.filter((f: any) => f.district === n).reduce((s: number, f: any) => s + fpoQuantity(f, "produce", filters.crop === "All crops" ? undefined : filters.crop), 0) })).sort((a,b) => b.v-a.v), [selectedFpos])
  const fpoCount = new Set(selectedFpos.map(f => f.externalFpoId || f.id)).size
  const apuCount = selectedApus.length
  const farmerCount = selectedFpos.reduce((s: number, f: any) => s + (Number(f.members) || 0), 0)
  const production = selectedFpos.reduce((s: number, f: any) => s + fpoQuantity(f, "produce", filters.crop === "All crops" ? undefined : filters.crop), 0)
  const supply = selectedFpos.reduce((s: number, f: any) => s + fpoQuantity(f, "available", filters.crop === "All crops" ? undefined : filters.crop), 0)
  const demand = selectedApus.filter((a: any) => filters.crop === "All crops" || listText(a.majorCrops).length === 1).reduce((s: number, a: any) => s + numeric(a.procurementQuantity ?? a.rawMaterialRequirements), 0)
  const capacity = selectedApus.reduce((s: number, a: any) => s + numeric(a.processingCapacity), 0)
  const weightReviewCount = selectedFpos.reduce((count, fpo) => count + (fpo.cropDetails || []).filter(row => row.isActive !== false && (filters.crop === "All crops" || row.crop?.toLowerCase() === filters.crop.toLowerCase())).reduce((total, row) => total + (["available", "produce"] as const).filter(field => {
    const original = field === "available" ? row.availableQuantityOriginal : row.produceQuantityOriginal
    const amount = field === "available" ? row.availableQuantityKg : row.produceQuantityKg
    return Boolean(original || amount != null) && confirmedDetailKg(row, field) === null
  }).length, 0), 0) + [...selectedFpos.filter(fpo => !fpo.cropDetails?.length && !fpo.externalFpoId), ...selectedApus].reduce((count, record: any) => count + ["produceQuantity", "availableQuantityForSale", "processingCapacity", "procurementQuantity", "rawMaterialRequirements"].filter(field => record[field] != null && String(record[field]).trim() !== "" && weightKg(record[field], record[field + "Unit"]) === null).length, 0)

  const matchesGeo = (row: any, isFpo: boolean) =>
    (filters.state === "All states" || (isFpo ? row.stateName : row.state) === filters.state) &&
    (filters.district === "All districts" || row.district === filters.district) &&
    (!isFpo || filters.block === "All blocks" || row.block === filters.block)
  const scopedFpos = dbFpos.filter((row: any) => matchesGeo(row, true))
  const scopedApus = dbApus.filter((row: any) => matchesGeo(row, false))
  const options: Record<string, string[]> = {
    state: ["All states", ...Array.from(new Set([...dbFpos.map((f: any) => f.stateName), ...dbApus.map((a: any) => a.state)].filter(Boolean))).sort()],
    district: ["All districts", ...Array.from(new Set([...scopedFpos.map((f: any) => f.district), ...scopedApus.map((a: any) => a.district)].filter(Boolean))).sort()],
    block: ["All blocks", ...Array.from(new Set(scopedFpos.map((f: any) => f.block).filter(Boolean))).sort()],
    fpo: ["All FPOs", ...scopedFpos.map((f: any) => f.fpoName).filter(Boolean).sort()],
    apu: ["All APUs", ...scopedApus.map((a: any) => a.apuName).filter(Boolean).sort()],
    crop: ["All crops", ...Array.from(new Set([...scopedFpos.flatMap((f: any) => listText(f.majorCrops ?? f.cropName)), ...scopedApus.flatMap((a: any) => listText(a.majorCrops ?? a.commodities))])).sort()],
  }
  const rankedFpos = selectedFpos.filter((f: any) => numeric(f.produceQuantity || f.availableQuantityForSale) > 0).sort((a: any, b: any) => numeric(b.produceQuantity || b.availableQuantityForSale) - numeric(a.produceQuantity || a.availableQuantityForSale)).slice(0, 3)
  const topProduction = Math.max(...selectedFpos.map((f: any) => numeric(f.produceQuantity || f.availableQuantityForSale)), 1)
  const opportunityRows = cropData.filter(row => row.demand > row.supply).sort((a, b) => (b.demand - b.supply) - (a.demand - a.supply))
  const selectedOpportunity = opportunityRows.find(row => row.crop === selectedOpportunityCrop) || opportunityRows[0]
  const opportunityApus = selectedOpportunity ? selectedApus.filter((a: any) => cropMatches(a, selectedOpportunity.crop)).sort((a: any, b: any) => numeric(b.procurementQuantity || b.rawMaterialRequirements) - numeric(a.procurementQuantity || a.rawMaterialRequirements)) : []
  const opportunityFpos = selectedOpportunity ? selectedFpos.filter((f: any) => cropMatches(f, selectedOpportunity.crop)).sort((a: any, b: any) => numeric(b.availableQuantityForSale || b.produceQuantity) - numeric(a.availableQuantityForSale || a.produceQuantity)) : []
  const setFilter = (key: keyof typeof filters, value: string) => setFilters(prev => {
    const next = { ...prev, [key]: value }
    if (key === "state") return { ...next, district: "All districts", block: "All blocks", fpo: "All FPOs", apu: "All APUs", crop: "All crops" }
    if (key === "district") return { ...next, block: "All blocks", fpo: "All FPOs", apu: "All APUs", crop: "All crops" }
    if (key === "block") return { ...next, fpo: "All FPOs", crop: "All crops" }
    return next
  })
  const filterDefaults = { state: "All states", district: "All districts", block: "All blocks", fpo: "All FPOs", apu: "All APUs", crop: "All crops" }
  const activeFilters = (Object.keys(filterDefaults) as (keyof typeof filters)[]).filter(key => filters[key] !== filterDefaults[key])
  const activeFilterCount = activeFilters.length + Number(Boolean(dateFrom)) + Number(Boolean(dateTo))
  const resetFilters = () => { setFilters(filterDefaults); setDateFrom(""); setDateTo("") }
  const exportPdf = () => {
    const previousTitle = document.title
    document.title = "FPO and APU Analytics Report"
    window.print()
    window.setTimeout(() => { document.title = previousTitle }, 1000)
  }
  
  return <main className="analytics-shell">
    <header className="an-topbar"><div className="an-brand"><span className="an-mark">&#10022;</span><div><b>FPO &amp; APU Analytics</b><small>SUPPLY CHAIN INTELLIGENCE</small></div></div><nav>{["Overview", "Demand & supply", "Production", "Processing", "Performance", "APU performance"].map(s => <button className={section === s ? "active" : ""} onClick={() => { setSection(s); document.getElementById(s === "Overview" ? "overview" : s === "APU performance" ? "apu-analytics" : "analysis")?.scrollIntoView({ behavior: "smooth" }) }} key={s}>{s}</button>)}</nav><div className="an-actions"><span className="an-live"><i /> Database records</span><button className="an-tour-replay" onClick={() => setTutorialStep(0)} title="Replay the dashboard tutorial">? <span>Replay tour</span></button><button className="an-export" onClick={exportPdf} title="Open print dialog to save this dashboard as a PDF">&#8595; <span>Export PDF</span></button><button className="an-close" onClick={onClose} aria-label="Close analytics">&#215;</button></div></header>
    <div className="an-page" id="overview">
      <div className="an-filter-panel">
        <div className="an-filter-heading"><div className="an-filter-title"><span className="an-filter-title-icon">&#9776;</span><div><div><b>Filters</b><span className="an-filter-count">{activeFilterCount ? `${activeFilterCount} active` : "All records"}</span></div><small>Selections update FPO and APU KPIs, charts and tables</small></div></div><button className="an-reset" disabled={!activeFilterCount} onClick={resetFilters}>Reset all</button></div>
        <div className="an-filters">
          <label><span>FPO dataset</span><select value={masterOnly ? "master" : "all"} onChange={event => setMasterOnly(event.target.value === "master")}><option value="master">Cleaned master</option><option value="all">All preserved records</option></select></label>
          <div className="an-filter-group an-filter-section an-filter-section--location"><button type="button" className="an-filter-group-toggle" aria-expanded={locationFiltersOpen} onClick={() => setLocationFiltersOpen(open => !open)}><span className="an-filter-group-title">LOCATION</span><span className="an-filter-collapse-icon">{locationFiltersOpen ? "−" : "+"}</span></button>{locationFiltersOpen && <div className="an-filter-fields">
            {([["state","State"],["district","District"],["block","Block"]] as const).map(([key,label]) => <label key={key}><span>{label}</span><select value={filters[key]} onChange={e => setFilter(key,e.target.value)}>{options[key].map(o => <option key={o}>{o}</option>)}</select></label>)}
          </div>}</div>
          <div className="an-filter-group an-filter-group--entities an-filter-section an-filter-section--entities"><button type="button" className="an-filter-group-toggle" aria-expanded={organizationFiltersOpen} onClick={() => setOrganizationFiltersOpen(open => !open)}><span className="an-filter-group-title">ORGANIZATIONS & CROPS</span><span className="an-filter-collapse-icon">{organizationFiltersOpen ? "−" : "+"}</span></button>{organizationFiltersOpen && <div className="an-filter-fields">
            <OrganizationFilter label="FPO" placeholder="All FPOs" value={filters.fpo} options={options.fpo.slice(1)} onChange={value => setFilter("fpo", value)} />
            <OrganizationFilter label="APU" placeholder="All APUs" value={filters.apu} options={options.apu.slice(1)} onChange={value => setFilter("apu", value)} />
            <label><span>Crop</span><select value={filters.crop} onChange={e => setFilter("crop",e.target.value)}>{options.crop.map(o => <option key={o}>{o}</option>)}</select></label>
          </div>}</div>
        </div>
        <div className="an-date-filter-row"><span>Record creation date</span><label>From<input type="date" value={dateFrom} max={dateTo || undefined} onChange={event => setDateFrom(event.target.value)} /></label><label>To<input type="date" value={dateTo} min={dateFrom || undefined} onChange={event => setDateTo(event.target.value)} /></label><small>Date selection applies to FPO and APU records.</small></div>
        <div className="an-active-filters">{activeFilters.map(key => <button key={key} onClick={() => setFilter(key, filterDefaults[key])}><span>{({state:"State",district:"District",block:"Block",fpo:"FPO",apu:"APU",crop:"Crop"})[key]}: {filters[key]}</span><b aria-hidden="true">&#215;</b></button>)}{dateFrom && <button onClick={() => setDateFrom("")}><span>Created from: {dateFrom}</span><b aria-hidden="true">&#215;</b></button>}{dateTo && <button onClick={() => setDateTo("")}><span>Created to: {dateTo}</span><b aria-hidden="true">&#215;</b></button>}{!activeFilterCount && <span className="an-filter-default-note">Showing all available locations and organizations</span>}</div>
        <div className="an-filter-foot"><span>Block applies to FPOs only. Dates use record creation timestamps.</span><span>{selectedFpos.length} FPOs <i>&#183;</i> {selectedApus.length} APUs in view</span></div>
      </div>
      <div className="an-section-title"><div><span>NETWORK AT A GLANCE</span><h2>Executive overview</h2></div><span className="an-source">&#9679; &nbsp;Database records &middot; sample/demo records excluded</span></div>
      <p role="status" style={{ padding: "8px 24px", color: "#64748b" }}>Mass quantities use KG. {weightReviewCount} source values need unit/value review and are excluded from totals. Crop comparisons exclude unallocated multi-crop quantities.</p><div className="an-kpis"><article><div className="an-kpi-icon green">&#9673;</div><span>FPO NETWORK</span><strong>{fmt(fpoCount)}</strong><small>Saved FPO records</small></article><article><div className="an-kpi-icon blue">&#8962;</div><span>PROCESSING UNITS</span><strong>{fmt(apuCount)}</strong><small>Saved APU records</small></article><article><div className="an-kpi-icon amber">&#9823;</div><span>FARMERS REACHED</span><strong>{fmt(farmerCount)}</strong><small>Membership recorded</small></article><article><div className="an-kpi-icon green">&#8599;</div><span>PRODUCTION REPORTED</span><strong>{production ? `${fmt(production)} KG` : "-"}</strong><small>KG - confirmed units only</small></article><article className="an-gap"><div className="an-kpi-icon red">!</div><span>PROCUREMENT GAP</span><strong>{demand > 0 ? `${fmt(Math.max(0,demand-supply))} KG` : "-"}</strong><small>KG - confirmed units only</small></article><article><div className="an-kpi-icon violet">&#9685;</div><span>PROCESSING CAPACITY</span><strong>{capacity ? `${fmt(capacity)} KG` : "-"}</strong><small>KG - confirmed mass totals only</small></article></div><div className="an-main-grid" id="analysis">
        <Card title="Demand vs supply" sub="Confirmed KG only; multi-crop totals are excluded from crop allocation" className="an-demand">{cropData.length ? <><div className="an-legend"><span><i className="demand-dot"/>Demand</span><span><i className="supply-dot"/>Available supply</span><span><i className="gap-dot"/>Unmet demand</span></div><div className="an-bars">{cropData.map(row => <button className={`an-crop-row ${focusCrop === row.crop ? "selected" : ""}`} onClick={() => setFocusCrop(row.crop)} key={row.crop}><b>{row.crop}</b><div className="an-bar-area"><div className="an-bar demand-bar" style={{ width: `${(row.demand / Math.max(...cropData.map(c=>c.demand),1))*100}%` }} /><div className="an-bar supply-bar" style={{ width: `${Math.min(100,(row.supply / Math.max(...cropData.map(c=>c.demand),1))*100)}%` }} /></div><span>{row.supply < row.demand ? <em className="deficit">-{fmt(row.demand-row.supply)} KG</em> : <em className="surplus">+{fmt(row.supply-row.demand)} KG</em>}</span></button>)}</div><div className="an-insight"><span>&#10022;</span><div><b>{focusCrop || "Crop supply"} needs attention</b><p>Recorded FPO availability is compared with recorded APU procurement quantity. Only confirmed KG values are included. Period rates and ambiguous quantities are excluded.</p></div><button onClick={() => setSection("Demand & supply")}>Explore &rarr;</button></div></> : <div className="an-empty-state">No crop quantity records match these filters. Try another district, FPO or APU.</div>}</Card>
        <Card title="Production history" sub="Period-level production is not stored in the current database" className="an-trend"><div className="an-empty-state">No production time series is available yet. Add dated production entries to FPO records to see target versus actual trends.</div></Card>
        <Card title="District production ranking" sub="Reported FPO production by district" className="an-map-card"><div className="an-map-content"><div className="an-heatmap">{districts.slice(0,9).map((d,i)=><button key={d.n} onClick={()=>setFilter("district",d.n)} style={{backgroundColor:`rgba(22,132,90,${districts[0]?.v ? 0.12 + 0.65*d.v/districts[0].v : 0.12})`}}><b>{d.n}</b><span>{d.v ? `${fmt(d.v)} KG` : "No production recorded"}</span></button>)}</div><div className="an-district-list">{districts.slice(0,5).map((d,i)=><button onClick={()=>setFilter("district",d.n)} key={d.n}><span className={`district-chip c${i}`}>{String(i+1).padStart(2,"0")}</span><b>{d.n}</b><span>{fmt(d.v)} <small>KG</small></span></button>)}</div></div><button className="an-text-link" onClick={()=>setSection("Production")}>View all districts &rarr;</button></Card>
        <Card title="Processing performance" sub="KG - confirmed mass totals only" className="an-processing"><div className="an-util"><div className="an-util-stats"><span>Processing capacity reported<strong>{capacity ? `${fmt(capacity)} KG` : "No data"}</strong></span><span>APU records with capacity<strong>{selectedApus.filter((a:any)=>numeric(a.processingCapacity)>0).length} of {apuCount}</strong></span><span>Processed volume<strong>No data recorded</strong></span><span>Wastage<strong>No data recorded</strong></span></div></div><div className="an-empty-state">The database stores estimated APU capacity, but not actual receipts, processed volume or wastage.</div></Card>
        <Card title="Supply opportunities" sub="Crops where recorded APU procurement exceeds FPO availability" className="an-table-card"><div className="an-table-wrap"><table><thead><tr><th>Crop</th><th>APU need (KG)</th><th>FPO available (KG)</th><th>Gap (KG)</th><th>Priority</th></tr></thead><tbody>{opportunityRows.length ? opportunityRows.map((c,i)=><tr key={c.crop}><td><span className="crop-dot"/>{c.crop}</td><td>{fmt(c.demand)}</td><td>{fmt(c.supply)}</td><td className="red-text">{fmt(c.demand-c.supply)}</td><td><span className={`priority ${i===0?"high":"medium"}`}>{i===0?"High":"Medium"}</span></td></tr>) : <tr><td colSpan={5} className="an-no-rows">No supply gaps found in the current filtered records.</td></tr>}</tbody></table></div><button className="an-text-link" onClick={() => { if (opportunityRows.length) { setSelectedOpportunityCrop(opportunityRows[0].crop); setOpportunityOpen(true) } }}>Review opportunities &rarr;</button></Card>
        <Card title="FPO performance" sub="Ranked by reported production quantity" className="an-perf"><div className="an-perf-tabs"><button className="chosen">FPOs</button><span>Top reported quantities</span></div>{rankedFpos.length ? rankedFpos.map((r:any,i:number)=><div className="an-perf-row" key={r.id}><span className="rank">0{i+1}</span><div className="perf-name"><b>{r.fpoName}</b><small>{r.district} &middot; {listText(r.majorCrops || r.cropName).slice(0,2).join(", ")}</small><span className="perf-bar"><i style={{width:`${Math.min(100,numeric(r.produceQuantity || r.availableQuantityForSale)/topProduction*100)}%`}}/></span></div><div className="perf-value"><b>{fmt(numeric(r.produceQuantity || r.availableQuantityForSale))}</b><small>Reported quantity (KG)</small></div><span className="perf-arrow">&gt;</span></div>) : <div className="an-empty-state">No FPO production quantities are recorded for this selection.</div>}</Card>
      </div>
      <section className="apu-analytics" id="apu-analytics">
        <div className="apu-section-heading"><div><span>PROCESSING NETWORK</span><h2>APU Performance Analytics</h2><p>Shared district, crop and record date filters above apply to FPO and APU analytics.</p></div><div className="apu-local-filters"><label>Industry type<select value={apuIndustry} onChange={event => setApuIndustry(event.target.value)}><option>All industry types</option>{apuIndustries.map((industry: string) => <option key={industry}>{industry}</option>)}</select></label></div></div>
        <div className="apu-kpis">
          <article><span>Total APUs</span><strong>{fmt(apuAnalyticsRecords.length)}</strong><small>Filtered database records</small></article>
          <article><span>Processing capacity</span><strong>{measureLabel(apuCapacityTotal)}</strong><small>{apuCapacityTotal ? `${apuCapacityTotal.count} of ${apuAnalyticsRecords.length} records · compatible units` : "No comparable capacity values"}</small></article>
          <article><span>Procurement quantity</span><strong>{measureLabel(apuProcurementTotal)}</strong><small>{apuProcurementTotal ? `${apuProcurementTotal.count} records with compatible units` : "Unavailable or mixed units"}</small></article>
          <article><span>Raw material requirements</span><strong>{measureLabel(apuRequirementTotal)}</strong><small>{apuRequirementTotal ? `${apuRequirementTotal.count} numeric records` : "Stored as text or unavailable"}</small></article>
          <article><span>Procurement gap</span><strong>{apuRequirementTotal && apuProcurementTotal && apuRequirementTotal.unit === apuProcurementTotal.unit ? `${fmt(apuRequirementTotal.value - apuProcurementTotal.value)}${apuRequirementTotal.unit ? ` ${apuRequirementTotal.unit}` : ""}` : "Unavailable"}</strong><small>Requirements less procurement; comparable units only</small></article>
        </div>
        <div className="apu-grid">
          <Card title="Demand & procurement by crop" sub="Numeric quantities are compared only when units match" className="apu-card apu-crops">
            {apuCropRows.length ? <div className="apu-crop-list">{apuCropRows.map(row => <div className="apu-crop-row" key={row.crop}><b>{row.crop}</b><div><span>Requirement <strong>{row.requirement ? measureLabel(row.requirement) : "Unavailable"}</strong></span><span>Procurement <strong>{row.procurement ? measureLabel(row.procurement) : "Unavailable"}</strong></span></div>{row.requirement && row.procurement && row.requirement.unit === row.procurement.unit ? <em className={row.requirement.value > row.procurement.value ? "shortage" : "covered"}>{row.requirement.value > row.procurement.value ? `Gap ${fmt(row.requirement.value-row.procurement.value)}${row.requirement.unit ? ` ${row.requirement.unit}` : ""}` : "Procurement meets recorded need"}</em> : <em className="unavailable">Gap unavailable</em>}</div>)}</div> : <div className="apu-empty">No crop-linked APU records match the current filters.</div>}
          </Card>
          <Card title="Processing analytics" sub="Operational throughput fields are not stored in APU records" className="apu-card">
            <div className="apu-process-stats"><div><span>Capacity recorded</span><strong>{measureLabel(apuCapacityTotal)}</strong></div><div><span>Actual processed</span><strong>Unavailable</strong></div><div><span>Capacity utilization</span><strong>Unavailable</strong></div><div><span>Processing wastage</span><strong>Unavailable</strong></div></div>
            <div className="apu-empty">The database contains reported capacity but no actual processed quantity, utilization, or wastage fields. Procurement is not treated as processed volume.</div>
          </Card>
          <Card title="APU performance ranking" sub="Sort by recorded capacity, procurement, or health score" className="apu-card apu-ranking">
            <div className="apu-sort-controls">{[["capacity","Capacity"],["procurement","Procurement"],["health","Health score"]].map(([key,label]) => <button key={key} className={apuSort === key ? "selected" : ""} onClick={() => setApuSort(key)}>{label}</button>)}</div>
            <div className="apu-table-scroll"><table><thead><tr><th>APU</th><th>District · industry</th><th>Capacity</th><th>Requirement</th><th>Procurement</th><th>Gap</th><th>Utilization</th><th>Health</th></tr></thead><tbody>{apuRows.slice(0,50).map((apu: any) => { const requirement = measured(apu.rawMaterialRequirements); const procurement = apu.procurementMeasure; const comparable = requirement && procurement && requirement.unit === procurement.unit; return <tr key={apu.id}><td><button className="apu-row-link" onClick={() => setFilter("apu", apu.apuName)}>{apu.apuName}</button></td><td>{apu.district || "Unavailable"}<small>{apu.industryType || "Industry not recorded"}</small></td><td>{apu.capacityMeasure ? `${fmt(apu.capacityMeasure.value)}${apu.capacityMeasure.unit ? ` ${apu.capacityMeasure.unit}` : ""}` : "—"}</td><td>{requirement ? `${fmt(requirement.value)}${requirement.unit ? ` ${requirement.unit}` : ""}` : "—"}</td><td>{procurement ? `${fmt(procurement.value)}${procurement.unit ? ` ${procurement.unit}` : ""}` : "—"}</td><td>{comparable ? `${fmt(requirement.value - procurement.value)}${requirement.unit ? ` ${requirement.unit}` : ""}` : "—"}</td><td>Unavailable</td><td>{apu.healthMeasure === null ? "—" : fmt(apu.healthMeasure)}</td></tr>})}{!apuRows.length && <tr><td colSpan={8} className="apu-empty">No APUs match these filters.</td></tr>}</tbody></table></div>
            <p className="apu-footnote">Showing up to 50 records. Missing values are shown as —. Utilization cannot be ranked because processed volume is not recorded.</p>
          </Card>
        </div>
      </section>
      {opportunityOpen && selectedOpportunity && <div className="an-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setOpportunityOpen(false) }}><section className="an-opportunity-modal" role="dialog" aria-modal="true" aria-labelledby="opportunity-title"><header><div><span className="an-modal-eyebrow">DECISION SUPPORT</span><h2 id="opportunity-title">Supply opportunity review</h2><p>Explore the database records behind each crop gap.</p></div><button type="button" aria-label="Close opportunity review" onClick={() => setOpportunityOpen(false)}>&#215;</button></header><div className="an-opportunity-layout"><aside className="an-opportunity-list"><b>Shortage crops</b>{opportunityRows.map((row,i)=><button type="button" key={row.crop} className={selectedOpportunity.crop === row.crop ? "selected" : ""} onClick={() => setSelectedOpportunityCrop(row.crop)}><span><strong>{row.crop}</strong><small>{i === 0 ? "Highest recorded gap" : "Supply gap recorded"}</small></span><b>{fmt(row.demand-row.supply)} <small>KG gap</small></b></button>)}</aside><div className="an-opportunity-detail"><div className="an-opportunity-summary"><span><small>APU PROCUREMENT (KG)</small><b>{fmt(selectedOpportunity.demand)}</b></span><span><small>FPO AVAILABILITY (KG)</small><b>{fmt(selectedOpportunity.supply)}</b></span><span className="gap"><small>RECORDED GAP (KG)</small><b>{fmt(selectedOpportunity.demand-selectedOpportunity.supply)}</b></span></div><p className="an-opportunity-note">Only confirmed KG totals are included; period rates and multi-crop allocations are excluded. These figures are aggregated from the current filters.</p><div className="an-opportunity-sources"><section><h3>APUs reporting need <span>{opportunityApus.length}</span></h3>{opportunityApus.length ? opportunityApus.slice(0,5).map((a:any)=><div className="an-source-row" key={a.id}><span><b>{a.apuName}</b><small>{a.district}</small></span><strong>{fmt(numeric(a.procurementQuantity || a.rawMaterialRequirements))}</strong></div>) : <p className="an-source-empty">No matching APU records.</p>}</section><section><h3>FPOs reporting availability <span>{opportunityFpos.length}</span></h3>{opportunityFpos.length ? opportunityFpos.slice(0,5).map((f:any)=><div className="an-source-row" key={f.id}><span><b>{f.fpoName}</b><small>{f.district}{f.block ? ` · ${f.block}` : ""}</small></span><strong>{fmt(fpoQuantity(f, "available", selectedOpportunity.crop))}</strong></div>) : <p className="an-source-empty">No matching FPO availability recorded.</p>}</section></div><div className="an-opportunity-actions"><span>Figures reflect database entries; verify with organizations before planning procurement.</span><button type="button" onClick={() => { setFilter("crop", selectedOpportunity.crop); setOpportunityOpen(false) }}>Focus dashboard on {selectedOpportunity.crop} &rarr;</button></div></div></div></section></div>}
      <footer className="an-footer"><span>* KrishiSetu Analytics - Chhattisgarh Agriculture Network</span><span>Metrics refresh as database records are updated - Current database snapshot</span></footer>
    </div>
    {tutorialStep !== null && <div className="an-tour-backdrop" role="presentation"><section className="an-tour-card" role="dialog" aria-modal="true" aria-labelledby="an-tour-title"><div className="an-tour-kicker">DASHBOARD TOUR <span>{tutorialStep + 1} / {tutorialSteps.length}</span></div><div className="an-tour-progress"><i style={{ width: `${((tutorialStep + 1) / tutorialSteps.length) * 100}%` }} /></div><h2 id="an-tour-title">{tutorialSteps[tutorialStep].title}</h2><p>{tutorialSteps[tutorialStep].text}</p><div className="an-tour-controls"><button onClick={finishTutorial}>Skip</button><div>{tutorialStep > 0 && <button onClick={() => setTutorialStep(step => step === null ? 0 : step - 1)}>Back</button>}{tutorialStep < tutorialSteps.length - 1 ? <button className="primary" onClick={() => setTutorialStep(step => step === null ? 0 : step + 1)}>Next</button> : <button className="primary" onClick={finishTutorial}>Finish</button>}</div></div></section></div>}
  </main>
}
