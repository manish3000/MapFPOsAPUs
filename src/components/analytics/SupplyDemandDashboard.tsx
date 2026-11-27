import { useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import LeafletMap, { type SupplyMatchMapLine } from "../map/LeafletMap"
import Icon from "../common/Icon"
import { useAdminStore } from "../../admin/adminStore"
import { useAuthStore } from "../../admin/authStore"
import type { MarkerItem } from "../../types"
import { commodityLabel } from "../../utils/commodities"
import { formatKm, haversineKm } from "../../utils/distance"
import { buildSupplyDemandMatches, type ApuDemandMatch, type FpoSurplusMatch, type GapStatus, type SupplyDemandAllocation } from "../../utils/supplyDemand"
import "./supplyDemand.css"

const number = (value: number) => value.toLocaleString("en-IN", { maximumFractionDigits: 6 })
const GAP_LABEL: Record<string, string> = {
  high: "High need", balanced: "Balanced", partial: "Partially matched", matched: "Matched", unknown: "Needs data",
  surplus: "Surplus area", "no-buyer": "No buyer",
}
const FLAG_LABEL: Record<string, string> = { high: "High need", balanced: "Balanced", unknown: "Need unclear" }
const statusColor: Record<GapStatus, "red" | "amber" | "green"> = {
  high: "red", "no-buyer": "amber", partial: "amber", surplus: "amber", unknown: "amber", balanced: "green", matched: "green",
}
const MILLET_CROPS = new Set(["finger_millet", "pearl_millet", "sorghum", "kodo_millet", "little_millet", "foxtail_millet"])
const cropsMatch = (left: string, right: string) => left === right || (left === "millet" && MILLET_CROPS.has(right)) || (right === "millet" && MILLET_CROPS.has(left))
const quantityLabel = (status: string) => status === "missing" ? "Quantity missing" : status === "estimated" ? "Estimated quantity" : "Quantity recorded"

function toCsv(rows: ApuDemandMatch[]) {
  const quote = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`
  const columns = ["APU", "District", "Crop", "Need (qtl)", "Local (qtl)", "Imported (qtl)", "Imported from", "Shortfall (qtl)", "Best FPO", "Approx. distance (km)", "Matched qty (qtl)", "Still unmet (qtl)", "FPO surplus left (qtl)", "Matched %", "Quantity data"]
  const body = rows.map((row) => {
    const best = row.allocations[0]
    return [row.apuName, row.district, row.crops.map(commodityLabel).join(", "), row.needQtl, row.localQtl, row.importedQtl, row.importedState, row.shortfallQtl, best?.fpoName, best?.distanceKm.toFixed(1), row.matchedQtl, row.stillUnmetQtl, best?.fpoSurplusLeftQtl, row.matchedPercent.toFixed(1), row.quantityData].map(quote).join(",")
  })
  return [columns.map(quote).join(","), ...body].join("\r\n")
}

function CropGapChart({ rows }: { rows: ReturnType<typeof buildSupplyDemandMatches>["cropSummary"] }) {
  const data = rows.slice(0, 8)
  const max = Math.max(1, ...data.flatMap((row) => [row.demandQtl, row.supplyQtl, row.importedQtl]))
  if (!data.length) return <div className="sd-chart-empty">No crop quantities in this filter.</div>
  return <div className="sd-chart" aria-label="Crop-wise demand, FPO supply and imported quantities in quintals">
    <div className="sd-chart-legend"><span><i className="demand" />Demand</span><span><i className="supply" />FPO supply</span><span><i className="imports" />Imported</span></div>
    <div className="sd-chart-groups">{data.map((row) => <div className="sd-chart-group" key={row.crop} title={`${commodityLabel(row.crop)}: demand ${number(row.demandQtl)}, supply ${number(row.supplyQtl)}, imported ${number(row.importedQtl)} qtl`}>
      <div className="sd-chart-bars">{([[row.demandQtl, "demand"], [row.supplyQtl, "supply"], [row.importedQtl, "imports"]] as const).map(([value, kind]) => <i key={kind} className={kind} style={{ height: `${Math.max(value > 0 ? 3 : 0, value / max * 100)}%` }} />)}</div>
      <span>{commodityLabel(row.crop)}</span>
    </div>)}</div>
  </div>
}

export default function SupplyDemandDashboard() {
  const navigate = useNavigate()
  const { currentUser } = useAuthStore()
  const { fpos, apus } = useAdminStore()
  const canEdit = currentUser?.role === "admin"
  const [tab, setTab] = useState<"map" | "matches">("map")
  const [crop, setCrop] = useState("all")
  const [district, setDistrict] = useState("all")
  const [gapStatus, setGapStatus] = useState("all")
  const [distanceKm, setDistanceKm] = useState(200)
  const [pilotOnly, setPilotOnly] = useState(false)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [sortBy, setSortBy] = useState("gap")

  const allData = useMemo(() => buildSupplyDemandMatches(fpos, apus, { maxDistanceKm: 20000, pilotOnly: false }), [fpos, apus])
  const cropOptions = useMemo(() => [...new Set(allData.cropSummary.map((row) => row.crop))].sort(), [allData.cropSummary])
  const districtOptions = useMemo(() => [...new Set([...fpos.map((row) => row.district), ...apus.map((row) => row.district)].filter(Boolean))].sort(), [fpos, apus])
  const result = useMemo(() => buildSupplyDemandMatches(fpos, apus, { crop, district, maxDistanceKm: distanceKm, pilotOnly }), [fpos, apus, crop, district, distanceKm, pilotOnly])

  const apuIdMap = useMemo(() => new Map(result.apus.map((row, index) => [row.apuId, 200000 + index])), [result.apus])
  const fpoIdMap = useMemo(() => new Map(result.fpos.map((row, index) => [row.fpoId, 300000 + index])), [result.fpos])
  const apuById = useMemo(() => new Map(apus.map((row) => [String(row.id), row])), [apus])
  const fpoById = useMemo(() => new Map(fpos.map((row) => [String(row.id), row])), [fpos])

  const fpoStatusFilter = gapStatus === "surplus" || gapStatus === "no-buyer"
  const visibleApus = fpoStatusFilter ? [] : result.apus.filter((row) => gapStatus === "all" || row.status === gapStatus || (gapStatus === "high" && row.flag === "high"))
  const mapApus = fpoStatusFilter ? result.apus : visibleApus
  const selectedMapApu = mapApus.find((row) => apuIdMap.get(row.apuId) === selectedId)
  const visibleFpos = fpoStatusFilter ? result.fpos.filter((row) => row.status === gapStatus || selectedMapApu?.allocations.some((allocation) => allocation.fpoId === row.fpoId)) : result.fpos
  const kpiFpos = fpoStatusFilter ? result.fpos.filter((row) => row.status === gapStatus) : result.fpos
  const filteredSummary = useMemo(() => {
    const rows = new Map<string, { crop: string; demandQtl: number; supplyQtl: number; importedQtl: number; unmetQtl: number; matchedQtl: number }>()
    for (const fpo of kpiFpos) for (const [cropName, supplyQtl] of Object.entries(fpo.surplusByCrop)) {
      const row = rows.get(cropName) || { crop: cropName, demandQtl: 0, supplyQtl: 0, importedQtl: 0, unmetQtl: 0, matchedQtl: 0 }
      row.supplyQtl += supplyQtl
      rows.set(cropName, row)
    }
    for (const apu of visibleApus) for (const cropName of apu.crops) {
      const row = rows.get(cropName) || { crop: cropName, demandQtl: 0, supplyQtl: 0, importedQtl: 0, unmetQtl: 0, matchedQtl: 0 }
      const share = Math.max(apu.crops.length, 1)
      row.demandQtl += apu.needQtl / share
      row.importedQtl += apu.importedQtl / share
      row.unmetQtl += apu.stillUnmetQtl / share
      row.matchedQtl += apu.matchedQtl / share
      rows.set(cropName, row)
    }
    return [...rows.values()].sort((a, b) => b.unmetQtl - a.unmetQtl || a.crop.localeCompare(b.crop))
  }, [visibleApus, kpiFpos])
  const filteredKpis = useMemo(() => {
    const unmetQtl = visibleApus.reduce((sum, row) => sum + row.unmetQtl, 0)
    const matchedQtl = visibleApus.reduce((sum, row) => sum + row.matchedQtl, 0)
    const matchedQty = visibleApus.reduce((sum, row) => sum + row.allocations.reduce((inner, item) => inner + item.matchedQtl, 0), 0)
    const weightedDistance = visibleApus.reduce((sum, row) => sum + row.allocations.reduce((inner, item) => inner + item.distanceKm * item.matchedQtl, 0), 0)
    const demandQtl = visibleApus.reduce((sum, row) => sum + row.needQtl, 0)
    const importedQtl = visibleApus.reduce((sum, row) => sum + row.importedQtl, 0)
    return {
      demandQtl,
      surplusQtl: kpiFpos.reduce((sum, row) => sum + row.surplusQtl, 0),
      importedQtl,
      importedPercent: demandQtl ? importedQtl / demandQtl * 100 : 0,
      shortfallQtl: visibleApus.reduce((sum, row) => sum + row.stillUnmetQtl, 0),
      matchedPercent: demandQtl ? Math.min(100, matchedQtl / demandQtl * 100) : 0,
      averageDistanceKm: matchedQty ? weightedDistance / matchedQty : null,
      noBuyerFpos: kpiFpos.filter((row) => row.surplusQtl > 0 && row.buyerCount === 0).length,
      noNearbyApus: visibleApus.filter((row) => row.nearbyFpoCount === 0).length,
      topGaps: filteredSummary.filter((row) => row.unmetQtl > 0).slice(0, 3),
    }
  }, [visibleApus, kpiFpos, filteredSummary])
  const markers = useMemo<MarkerItem[]>(() => [
    ...mapApus.flatMap((row) => {
      const source = apuById.get(row.apuId)
      if (!source) return []
      return [{ id: apuIdMap.get(row.apuId)!, apiId: row.apuId, name: row.apuName, type: "apu" as const, x: row.lng, y: row.lat, district: row.district, state: source.state, crops: row.crops, members: source.members, verified: source.verified, isSample: source.isSample, recordSource: source.recordSource }]
    }),
    ...visibleFpos.flatMap((row) => {
      const source = fpoById.get(row.fpoId)
      if (!source) return []
      return [{ id: fpoIdMap.get(row.fpoId)!, apiId: row.fpoId, name: row.fpoName, type: "fpo" as const, x: row.lng, y: row.lat, district: row.district, state: source.stateName, crops: row.crops, members: source.members, verified: source.verified, isSample: source.isSample, recordSource: source.recordSource }]
    }),
  ], [mapApus, visibleFpos, apuById, fpoById, apuIdMap, fpoIdMap])

  const selectedApu = selectedMapApu
  const selectedFpo = visibleFpos.find((row) => fpoIdMap.get(row.fpoId) === selectedId)
  const potentialBuyers = selectedFpo ? mapApus.flatMap((apu) => {
    if (!apu.crops.some((item) => selectedFpo.crops.some((crop) => cropsMatch(item, crop))) || apu.stillUnmetQtl <= 0 || apu.lat === null || apu.lng === null || selectedFpo.lat === null || selectedFpo.lng === null) return []
    const distance = haversineKm(apu.lat, apu.lng, selectedFpo.lat, selectedFpo.lng)
    return distance <= distanceKm ? [{ apu, allocation: apu.allocations.find((item) => item.fpoId === selectedFpo.fpoId), distanceKm: distance }] : []
  }).sort((a, b) => a.distanceKm - b.distanceKm) : []
  const mapLines = useMemo<SupplyMatchMapLine[]>(() => {
    if (selectedApu) {
      const grouped = new Map<string, SupplyDemandAllocation[]>()
      selectedApu.allocations.forEach((allocation) => grouped.set(allocation.fpoId, [...(grouped.get(allocation.fpoId) || []), allocation]))
      return [...grouped.values()].slice(0, 3).flatMap((allocations) => {
      const allocation = allocations[0]
      const targetId = fpoIdMap.get(allocation.fpoId)
      const fromId = apuIdMap.get(selectedApu.apuId)
      if (targetId === undefined || fromId === undefined) return []
      const quantityData = allocations.some((item) => item.quantityData === "missing") ? "missing" : allocations.some((item) => item.quantityData === "estimated") ? "estimated" : "confirmed"
      return [{ fromId, toId: targetId, crop: [...new Set(allocations.map((item) => item.crop))].join(", "), distanceKm: allocation.distanceKm, matchedQtl: allocations.reduce((sum, item) => sum + item.matchedQtl, 0), fpoSurplusLeftQtl: result.fpos.find((fpo) => fpo.fpoId === allocation.fpoId)?.surplusLeftQtl ?? allocation.fpoSurplusLeftQtl, pilotWilling: allocation.pilotWilling, quantityData }]
    })
    }
    if (selectedFpo) return potentialBuyers.slice(0, 3).flatMap(({ apu, allocation }) => {
      const fromId = fpoIdMap.get(selectedFpo.fpoId)
      const toId = apuIdMap.get(apu.apuId)
      if (fromId === undefined || toId === undefined || apu.lat === null || apu.lng === null || selectedFpo.lat === null || selectedFpo.lng === null) return []
      const quantityData = allocation?.quantityData || (selectedFpo.quantityData === "missing" || apu.quantityData === "missing" ? "missing" : selectedFpo.quantityData === "estimated" || apu.quantityData === "estimated" ? "estimated" : "confirmed")
      return [{ fromId, toId, crop: apu.crops.find((item) => selectedFpo.crops.some((crop) => cropsMatch(item, crop))) || "", distanceKm: haversineKm(selectedFpo.lat, selectedFpo.lng, apu.lat, apu.lng), matchedQtl: allocation?.matchedQtl || 0, fpoSurplusLeftQtl: selectedFpo.surplusLeftQtl, pilotWilling: selectedFpo.pilotWilling, quantityData }]
    })
    return []
  }, [selectedApu, selectedFpo, potentialBuyers, apuIdMap, fpoIdMap, result.fpos])
  const markerStatus = useMemo(() => Object.fromEntries([
    ...mapApus.map((row) => [apuIdMap.get(row.apuId)!, statusColor[row.status]]),
    ...visibleFpos.map((row) => [fpoIdMap.get(row.fpoId)!, statusColor[row.status]]),
  ]), [mapApus, visibleFpos, apuIdMap, fpoIdMap])

  const tableRows = useMemo(() => [...visibleApus].sort((a, b) => {
    if (sortBy === "apu") return a.apuName.localeCompare(b.apuName)
    if (sortBy === "distance") return (a.allocations[0]?.distanceKm ?? Infinity) - (b.allocations[0]?.distanceKm ?? Infinity)
    if (sortBy === "matched") return b.matchedPercent - a.matchedPercent
    return b.stillUnmetQtl - a.stillUnmetQtl
  }), [visibleApus, sortBy])

  const exportCsv = () => {
    const blob = new Blob(["\uFEFF", toCsv(tableRows)], { type: "text/csv;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = "apu-fpo-crop-matches.csv"
    link.click()
    URL.revokeObjectURL(url)
  }

  const topGaps = filteredKpis.topGaps.length ? filteredKpis.topGaps.map((row) => `${commodityLabel(row.crop)} ${number(row.unmetQtl)}`).join(" / ") : "No demand gap"
  return <main className="sd-shell">
    <header className="sd-topbar">
      <div className="sd-brand"><span className="sd-brand-mark" aria-hidden="true">M</span><div><strong>Crop Supply Matching</strong><small>FPO + APU NETWORK</small></div><span className="sd-demo-tag">Demo data</span></div>
      <div className="sd-nav-tabs" role="tablist" aria-label="Matching dashboard views"><button role="tab" aria-selected={tab === "map"} className={tab === "map" ? "active" : ""} onClick={() => setTab("map")}>Map</button><button role="tab" aria-selected={tab === "matches"} className={tab === "matches" ? "active" : ""} onClick={() => setTab("matches")}>Matches <span>{visibleApus.length}</span></button></div>
      <div className="sd-actions"><span className="sd-units-note">Units unverified. 1 qtl = {KG_PER_QUINTAL} KG. Straight-line distance.</span><button type="button" onClick={exportCsv}><Icon name="external" size={13} /> CSV</button>{canEdit && <button type="button" onClick={() => navigate("/admin/dashboard")}><Icon name="lock" size={13} /> Manage data</button>}<button type="button" className="sd-close" onClick={() => navigate("/")} aria-label="Back to home map"><Icon name="x" size={15} /></button></div>
    </header>

    <section className="sd-kpi-strip" aria-label="Filtered supply and demand indicators">
      <article><span>Total APU demand</span><strong>{number(filteredKpis.demandQtl)} <small>qtl</small></strong></article>
      <article><span>FPO available surplus</span><strong>{number(filteredKpis.surplusQtl)} <small>qtl</small></strong></article>
      <article><span>Imported from states</span><strong>{number(filteredKpis.importedQtl)} <small>qtl · {number(filteredKpis.importedPercent)}%</small></strong></article>
      <article className="is-gap"><span>Still unmet</span><strong>{number(filteredKpis.shortfallQtl)} <small>qtl after matches</small></strong></article>
      <article><span>Demand matched</span><strong>{number(filteredKpis.matchedPercent)} <small>%</small></strong></article>
      <article><span>Avg. match distance</span><strong>{filteredKpis.averageDistanceKm === null ? "—" : number(filteredKpis.averageDistanceKm)} <small>km approx.</small></strong></article>
      <article className="sd-kpi-wide"><span>Biggest unmet crops</span><strong>{topGaps}</strong></article>
      <article><span>FPOs with no buyer</span><strong>{number(filteredKpis.noBuyerFpos)}</strong></article>
      <article><span>APUs without nearby FPO</span><strong>{number(filteredKpis.noNearbyApus)}</strong></article>
    </section>

    <CropGapChart rows={filteredSummary} />

    {tab === "map" ? <section className="sd-map-layout">
      <aside className="sd-filter-panel">
        <div className="sd-panel-heading"><div><span>Match filters</span><small>Update matches and KPIs</small></div><button type="button" onClick={() => { setCrop("all"); setDistrict("all"); setGapStatus("all"); setDistanceKm(200); setPilotOnly(false) }}>Reset</button></div>
        <label>Crop<select value={crop} onChange={(event) => setCrop(event.target.value)}><option value="all">All crops</option>{cropOptions.map((value) => <option key={value} value={value}>{commodityLabel(value)}</option>)}</select></label>
        <label>District<select value={district} onChange={(event) => setDistrict(event.target.value)}><option value="all">All districts</option>{districtOptions.map((value) => <option key={value}>{value}</option>)}</select></label>
        <label>Gap status<select value={gapStatus} onChange={(event) => setGapStatus(event.target.value)}><option value="all">All statuses</option><option value="high">High need</option><option value="unknown">Needs data</option><option value="balanced">Balanced</option><option value="partial">Partially matched</option><option value="matched">Matched</option><option value="surplus">Surplus FPO area</option><option value="no-buyer">FPOs without buyer</option></select></label>
        <label>Maximum distance <span>{distanceKm} km</span><input type="range" min="25" max="1000" step="25" value={distanceKm} onChange={(event) => setDistanceKm(Number(event.target.value))} /></label>
        <label className="sd-check-filter"><input type="checkbox" checked={pilotOnly} onChange={(event) => setPilotOnly(event.target.checked)} /><span>Only pilot-willing FPOs</span></label>
        <div className="sd-map-legend"><span><i className="red" />High need / gap</span><span><i className="amber" />Partial / surplus / no buyer</span><span><i className="green" />Matched / balanced</span><span><i className="amber" />Needs quantity data</span><small>Leaf = FPO · Factory = APU</small></div>

        <div className="sd-selected-panel">
          {selectedApu ? <>
            <div className="sd-selected-heading"><span className={`sd-status status-${selectedApu.status}`}>{GAP_LABEL[selectedApu.status]}</span><span className={`sd-need-flag flag-${selectedApu.flag}`}>{FLAG_LABEL[selectedApu.flag]}</span><span className={`sd-quantity-status quantity-${selectedApu.quantityData}`}>{quantityLabel(selectedApu.quantityData)}</span><strong>{selectedApu.apuName}</strong><small>{selectedApu.district} · {selectedApu.crops.map(commodityLabel).join(", ")}</small></div>
            <div className="sd-selected-metrics"><span>Need<strong>{number(selectedApu.needQtl)} qtl</strong></span><span>Local<strong>{number(selectedApu.localQtl)} qtl</strong></span><span>Imported{selectedApu.importedState && <em>{selectedApu.importedState}</em>}<strong>{number(selectedApu.importedQtl)} qtl</strong></span><span>Shortfall<strong>{number(selectedApu.shortfallQtl)} qtl</strong></span><span>Matched<strong>{number(selectedApu.matchedQtl)} qtl</strong></span><span>Still unmet<strong>{number(selectedApu.stillUnmetQtl)} qtl</strong></span></div>
            <div className="sd-match-list"><b>Top FPO matches · approximate distance</b>{selectedApu.allocations.slice(0, 3).map((match) => <div key={`${match.fpoId}-${match.crop}`}><span><strong>{match.fpoName}</strong><small>{commodityLabel(match.crop)} · {formatKm(match.distanceKm)} approx. · FPO surplus left {number(match.fpoSurplusLeftQtl)} qtl</small></span><b>{number(match.matchedQtl)} qtl</b></div>)}{!selectedApu.allocations.length && <p>No nearby FPO surplus for these crops and filters.</p>}</div>
            {canEdit && <button type="button" className="sd-edit-link" onClick={() => navigate("/admin/apus")}>Edit APU record</button>}
          </> : selectedFpo ? <>
            <div className="sd-selected-heading"><span className={`sd-status status-${selectedFpo.status}`}>{GAP_LABEL[selectedFpo.status]}</span><span className={`sd-quantity-status quantity-${selectedFpo.quantityData}`}>{quantityLabel(selectedFpo.quantityData)}</span><strong>{selectedFpo.fpoName}</strong><small>{selectedFpo.district} · {selectedFpo.crops.map(commodityLabel).join(", ")}</small></div>
            <div className="sd-selected-metrics"><span>Available surplus<strong>{number(selectedFpo.surplusQtl)} qtl</strong></span><span>Surplus left<strong>{number(selectedFpo.surplusLeftQtl)} qtl</strong></span><span>Buyers<strong>{selectedFpo.buyerCount}</strong></span><span>Pilot willing<strong>{selectedFpo.pilotWilling ? "Yes" : "No"}</strong></span></div>
            <div className="sd-match-list"><b>APUs that can buy this crop</b>{potentialBuyers.slice(0, 8).map(({ apu, allocation, distanceKm: buyerDistance }) => <div key={apu.apuId}><span><strong>{apu.apuName}</strong><small>{apu.crops.filter((item) => selectedFpo.crops.some((crop) => cropsMatch(item, crop))).map(commodityLabel).join(", ")} · {formatKm(buyerDistance)} km approx.</small></span><b>{allocation ? `${number(allocation.matchedQtl)} qtl matched` : "Potential"}</b></div>)}{!potentialBuyers.length && <p>No APUs with matching crops inside the current distance filter.</p>}</div>
            {canEdit && <button type="button" className="sd-edit-link" onClick={() => navigate("/admin/fpos")}>Edit FPO record</button>}
          </> : <div className="sd-empty-select"><span>⌖</span><strong>Select an APU or FPO</strong><small>APUs show their top three allocations. FPOs show nearby APUs with matching crops.</small></div>}
        </div>
      </aside>
      <div className="sd-map-frame">
      <div className="sd-map-note"><span>◌</span> Dashed lines are straight-line estimates. Quantities use an unverified unit assumption.</div>
        <LeafletMap allMarkers={markers} selectedId={selectedId} partnerId={null} showRoute={false} roadRoute={null} highlightDistrict={district === "all" ? "" : district} highlightState="Chhattisgarh" osmScope="cg" layers={[]} matchMode matchMarkerStatus={markerStatus} matchLines={mapLines} onSelect={setSelectedId} />
      </div>
    </section> : <section className="sd-table-layout">
      <aside className="sd-filter-panel">
        <div className="sd-panel-heading"><div><span>Match filters</span><small>Update table and KPIs</small></div><button type="button" onClick={() => { setCrop("all"); setDistrict("all"); setGapStatus("all"); setDistanceKm(200); setPilotOnly(false) }}>Reset</button></div>
        <label>Crop<select value={crop} onChange={(event) => setCrop(event.target.value)}><option value="all">All crops</option>{cropOptions.map((value) => <option key={value} value={value}>{commodityLabel(value)}</option>)}</select></label>
        <label>District<select value={district} onChange={(event) => setDistrict(event.target.value)}><option value="all">All districts</option>{districtOptions.map((value) => <option key={value}>{value}</option>)}</select></label>
        <label>Gap status<select value={gapStatus} onChange={(event) => setGapStatus(event.target.value)}><option value="all">All statuses</option><option value="high">High need</option><option value="unknown">Needs data</option><option value="balanced">Balanced</option><option value="partial">Partially matched</option><option value="matched">Matched</option><option value="surplus">Surplus FPO area</option><option value="no-buyer">FPOs without buyer</option></select></label>
        <label>Maximum distance <span>{distanceKm} km</span><input type="range" min="25" max="1000" step="25" value={distanceKm} onChange={(event) => setDistanceKm(Number(event.target.value))} /></label>
        <label className="sd-check-filter"><input type="checkbox" checked={pilotOnly} onChange={(event) => setPilotOnly(event.target.checked)} /><span>Only pilot-willing FPOs</span></label>
      </aside>
      <section className="sd-table-panel">
      <div className="sd-table-heading"><div><span>Crop-matched APU allocations</span><small>KG converted to quintals at {KG_PER_QUINTAL} KG per qtl. Multi-crop needs are estimated evenly.</small></div><div><label>Sort<select value={sortBy} onChange={(event) => setSortBy(event.target.value)}><option value="gap">Largest still unmet</option><option value="matched">Matched %</option><option value="distance">Nearest FPO</option><option value="apu">APU name</option></select></label><button type="button" onClick={exportCsv}>Export CSV</button></div></div>
      <div className="sd-table-scroll"><table><thead><tr><th>APU</th><th>Crop</th><th>Need</th><th>Local</th><th>Imported</th><th>Gap</th><th>Best FPO</th><th>Distance</th><th>Matched %</th><th>Matched qty</th><th>Still unmet</th><th>FPO surplus left</th></tr></thead><tbody>{tableRows.map((row) => <tr key={row.apuId} onClick={() => { setSelectedId(apuIdMap.get(row.apuId) ?? null); setTab("map") }}><td><strong>{row.apuName}</strong><small>{row.district} · <span className={`sd-status status-${row.status}`}>{GAP_LABEL[row.status]}</span> <span className={`sd-need-flag flag-${row.flag}`}>{FLAG_LABEL[row.flag]}</span> <span className={`sd-quantity-status quantity-${row.quantityData}`}>{quantityLabel(row.quantityData)}</span></small></td><td>{row.crops.map(commodityLabel).join(", ")}</td><td>{number(row.needQtl)}</td><td>{number(row.localQtl)}</td><td>{number(row.importedQtl)}</td><td className={row.shortfallQtl ? "sd-negative" : ""}>{number(row.shortfallQtl)}</td><td>{row.allocations[0]?.fpoName || "No nearby FPO"}</td><td>{row.allocations[0] ? `${formatKm(row.allocations[0].distanceKm)} approx.` : "—"}</td><td><span className="sd-progress"><i style={{ width: `${row.matchedPercent}%` }} /></span>{number(row.matchedPercent)}%</td><td>{number(row.matchedQtl)}</td><td className={row.stillUnmetQtl ? "sd-negative" : ""}>{number(row.stillUnmetQtl)}</td><td>{row.allocations[0] ? number(row.allocations[0].fpoSurplusLeftQtl) : "—"}</td></tr>)}{!tableRows.length && <tr><td colSpan={12} className="sd-empty-cell">No matches for these filters.</td></tr>}</tbody></table></div>
    </section></section>}
  </main>
}
