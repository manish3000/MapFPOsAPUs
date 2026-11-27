import { weightKg } from "../../utils/weight"
// ── FPO Analytics & KPI Dashboard ────────────────────────────────────
// Authoritative 38-field analytics with official vs sample data segregation,
// 12 KPI cards, financial comparisons across FY1/FY2/FY3, and interactive charts.

import { useState, useMemo } from "react"
import { useAdminStore } from "../adminStore"
import CropIcon from "../../components/common/CropIcon"
import { normalizeAgency } from "../../utils/agencyMaster"
import { commodityLabel, normalizeCommodity, commodityGroup, commodityGroupLabel, commodityGroups, isMatchableCommodity } from "../../utils/commodities"

export default function FPOAnalytics() {
  const { fpos } = useAdminStore()
  const [datasetMode, setDatasetMode] = useState<"master" | "official" | "sample" | "all">("master")
  const [selectedDistrict, setSelectedDistrict] = useState<string>("all")

  // Filter records according to dataset mode (Exclude sample by default)
  const activeFPOs = useMemo(() => {
    const aliases = new Set(fpos.flatMap((f) => f.mergedFpoIds || []))
    const seenMasters = new Set<string>()
    let list = fpos.filter((f) => {
      if (aliases.has(f.id)) return false
      const masterKey = f.externalFpoId?.trim().toLowerCase()
      if (!masterKey) return true
      if (seenMasters.has(masterKey)) return false
      seenMasters.add(masterKey)
      return true
    })
    if (datasetMode === "master") {
      list = list.filter((f) => Boolean(f.externalFpoId))
    } else if (datasetMode === "official") {
      list = list.filter((f) => !f.isSample)
    } else if (datasetMode === "sample") {
      list = list.filter((f) => Boolean(f.isSample))
    }

    if (selectedDistrict !== "all") {
      list = list.filter((f) => f.district.toLowerCase() === selectedDistrict.toLowerCase())
    }
    return list
  }, [fpos, datasetMode, selectedDistrict])

  // All distinct districts in view
  const allDistricts = useMemo(() => {
    return [...new Set(fpos.map((f) => f.district))].filter(Boolean).sort()
  }, [fpos])

  // ── KPI Calculations ────────────────────────────────────────────────
  const kpis = useMemo(() => {
    const total = activeFPOs.length
    const districtsCovered = new Set(activeFPOs.map((f) => f.district).filter(Boolean)).size
    const blocksCovered = new Set(activeFPOs.map((f) => `${f.district}-${f.block}`).filter(Boolean)).size

    const totalMembers = activeFPOs.reduce((acc, f) => acc + (f.members || 0), 0)
    const womenMembers = activeFPOs.reduce((acc, f) => acc + (f.womenMembers || 0), 0)
    const womenPercent = totalMembers > 0 ? ((womenMembers / totalMembers) * 100).toFixed(1) : "0"

    const processingCount = activeFPOs.filter(
      (f) => f.hasProcessingFacility === "Yes" || f.hasProcessingFacility === true
    ).length
    const processingPercent = total > 0 ? ((processingCount / total) * 100).toFixed(1) : "0"

    const pilotCount = activeFPOs.filter(
      (f) => f.willingForContractFarming === "Yes" || f.willingForContractFarming === true
    ).length
    const pilotPercent = total > 0 ? ((pilotCount / total) * 100).toFixed(1) : "0"

    const validGpsCount = activeFPOs.filter(
      (f) => f.latitude && f.longitude && f.latitude !== 0 && f.longitude !== 0
    ).length
    const gpsPercent = total > 0 ? ((validGpsCount / total) * 100).toFixed(1) : "0"

    const completeContactCount = activeFPOs.filter(
      (f) => (f.ceoName || f.officer) && (f.ceoContact || f.phone) && f.emailId
    ).length
    const contactPercent = total > 0 ? ((completeContactCount / total) * 100).toFixed(1) : "0"

    // Numeric Aggregation for Turnovers
    const parseLakhs = (val?: string | number): number => {
      if (!val) return 0
      const s = String(val)
      const num = parseFloat(s.replace(/[^0-9.-]/g, ""))
      if (isNaN(num)) return 0
      if (s.toLowerCase().includes("cr")) return num * 100
      return num
    }

    const fy1TotalLakhs = activeFPOs.reduce((acc, f) => acc + parseLakhs(f.turnoverFY1), 0)
    const fy2TotalLakhs = activeFPOs.reduce((acc, f) => acc + parseLakhs(f.turnoverFY2), 0)
    const fy3TotalLakhs = activeFPOs.reduce(
      (acc, f) => acc + parseLakhs(f.turnoverFY3 || f.turnover),
      0
    )

    const aggregateGrowth =
      fy2TotalLakhs > 0 ? (((fy3TotalLakhs - fy2TotalLakhs) / fy2TotalLakhs) * 100).toFixed(1) : "0"

    // Quantities
    const parseQtyKG = (val?: string, unit?: string): number => weightKg(val, unit) ?? 0

    const availableSaleQtyKG = activeFPOs.reduce((acc, f) => acc + parseQtyKG(f.availableQuantityForSale, (f as any).availableQuantityForSaleUnit), 0)
    const totalProduceQtyKG = activeFPOs.reduce((acc, f) => acc + parseQtyKG(f.produceQuantity, (f as any).produceQuantityUnit), 0)

    return {
      total,
      districtsCovered,
      blocksCovered,
      totalMembers,
      womenMembers,
      womenPercent,
      processingCount,
      processingPercent,
      pilotCount,
      pilotPercent,
      validGpsCount,
      gpsPercent,
      completeContactCount,
      contactPercent,
      fy1TotalLakhs,
      fy2TotalLakhs,
      fy3TotalLakhs,
      aggregateGrowth,
      availableSaleQtyKG,
      totalProduceQtyKG,
    }
  }, [activeFPOs])

  // ── District Distribution ───────────────────────────────────────────
  const districtDistribution = useMemo(() => {
    const counts: Record<string, { fpos: number; members: number; women: number; processing: number }> = {}
    activeFPOs.forEach((f) => {
      const d = f.district || "Unassigned"
      if (!counts[d]) {
        counts[d] = { fpos: 0, members: 0, women: 0, processing: 0 }
      }
      counts[d].fpos++
      counts[d].members += f.members || 0
      counts[d].women += f.womenMembers || 0
      if (f.hasProcessingFacility === "Yes" || f.hasProcessingFacility === true) {
        counts[d].processing++
      }
    })
    return Object.entries(counts).sort((a, b) => b[1].fpos - a[1].fpos)
  }, [activeFPOs])

  // ── Crop Distribution ───────────────────────────────────────────────
  const cropDistribution = useMemo(() => {
    const fpoIds: Record<string, Set<string>> = {}
    activeFPOs.forEach((f) => {
      const crops = f.cropDetails?.length
        ? f.cropDetails.filter(row => row.isActive !== false).map(row => row.crop || "").filter(Boolean)
        : f.majorCrops && f.majorCrops.length > 0 ? f.majorCrops : (f.cropName || "").split(/[;,]/)
      new Set(crops.map((raw) => isMatchableCommodity(raw) ? normalizeCommodity(raw) : raw.trim()).filter(Boolean)).forEach((crop) => {
        fpoIds[crop] ||= new Set()
        fpoIds[crop].add(f.externalFpoId || f.id)
      })
    })
    return Object.entries(fpoIds).map(([crop, ids]) => [crop, ids.size] as [string, number]).sort((a, b) => b[1] - a[1])
  }, [activeFPOs])

  const groupDistribution = useMemo(() => commodityGroups.map((group) => {
    const ids = new Set(activeFPOs.filter((f) => {
      const crops = f.cropDetails?.length
        ? f.cropDetails.filter(row => row.isActive !== false && row.reviewStatus === "confirmed" && !row.cropReview).map(row => row.crop || "")
        : f.majorCrops?.length ? f.majorCrops : (f.cropName || "").split(/[;,]/)
      return crops.some((crop) => commodityGroup(normalizeCommodity(crop)) === group.id)
    }).map((f) => f.externalFpoId || f.id))
    return [group.id, ids.size] as [string, number]
  }).filter(([, count]) => count > 0).sort((a, b) => b[1] - a[1]), [activeFPOs])

  // ── Promoting Agency Distribution ───────────────────────────────────
  const agencyDistribution = useMemo(() => {
    const counts: Record<string, number> = {}
    activeFPOs.forEach((f) => {
      const a = normalizeAgency(f.promotingAgency, f.otherPromotingAgency)
      counts[a] = (counts[a] || 0) + 1
    })
    return Object.entries(counts).sort((a, b) => b[1] - a[1])
  }, [activeFPOs])

  return (
    <div className="admin-tab-content admin-analytics">
      {/* Top Filter Bar */}
      <div
        className="analytics-toolbar"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 12,
          padding: "12px 18px",
          background: "linear-gradient(135deg, #f0fdf4 0%, #e6f7ec 100%)",
          borderRadius: 10,
          border: "1px solid #bbf7d0",
          marginBottom: 16,
        }}
      >
        <div className="analytics-heading">
          <h2>Chhattisgarh FPO Analytics</h2>
          <p>
            FPO coverage, membership, facilities and financial performance across the selected dataset.
          </p>
        </div>

        <div className="analytics-controls">
          {/* Dataset Selector */}
          <label className="analytics-filter">
            <span>Dataset</span>
            <select
              value={datasetMode}
              onChange={(e) => setDatasetMode(e.target.value as any)}
              className="admin-filter-select"
            >
              <option value="master">Cleaned master</option>
              <option value="official">Official records</option>
              <option value="sample">Sample records</option>
              <option value="all">All records</option>
            </select>
          </label>

          {/* District Scope */}
          <label className="analytics-filter">
            <span>District</span>
            <select
              value={selectedDistrict}
              onChange={(e) => setSelectedDistrict(e.target.value)}
              className="admin-filter-select"
            >
              <option value="all">All Districts ({allDistricts.length})</option>
              {allDistricts.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* ── 12 Comprehensive KPI Cards ─────────────────────────────────── */}
      <div className="admin-overview-grid analytics-kpi-grid">
        {/* KPI 1: Total FPOs */}
        <div className="admin-overview-card">
          <span className="admin-overview-card__icon" style={{ backgroundColor: "#dcfce7", color: "#15803d" }}>
            🌾
          </span>
          <div className="admin-overview-card__info">
            <span className="admin-overview-card__label">Total FPO Collectives</span>
            <strong className="admin-overview-card__val" style={{ color: "#15803d" }}>
              {kpis.total}
            </strong>
            <small style={{ color: "var(--muted)" }}>
              {datasetMode === "official" ? "Official FPO records" : datasetMode === "sample" ? "Sample FPO records" : "Official + sample records"}
            </small>
          </div>
        </div>

        {/* KPI 2: Geographical Coverage */}
        <div className="admin-overview-card">
          <span className="admin-overview-card__icon" style={{ backgroundColor: "#e0f2fe", color: "#0369a1" }}>
            📍
          </span>
          <div className="admin-overview-card__info">
            <span className="admin-overview-card__label">Geographic Coverage</span>
            <strong className="admin-overview-card__val" style={{ color: "#0369a1" }}>
              {kpis.districtsCovered} <span style={{ fontSize: 13, fontWeight: 500 }}>Districts</span>
            </strong>
            <small style={{ color: "var(--muted)" }}>{kpis.blocksCovered} Development Blocks</small>
          </div>
        </div>

        {/* KPI 3: Total Farmer Members */}
        <div className="admin-overview-card">
          <span className="admin-overview-card__icon" style={{ backgroundColor: "#fef3c7", color: "#b45309" }}>
            👨‍🌾
          </span>
          <div className="admin-overview-card__info">
            <span className="admin-overview-card__label">Total Farmer Members</span>
            <strong className="admin-overview-card__val" style={{ color: "#b45309" }}>
              {kpis.totalMembers.toLocaleString()}
            </strong>
            <small style={{ color: "var(--muted)" }}>Shareholders Mobilized</small>
          </div>
        </div>

        {/* KPI 4: Women Members & Gender Parity */}
        <div className="admin-overview-card">
          <span className="admin-overview-card__icon" style={{ backgroundColor: "#fdf2f8", color: "#be185d" }}>
            👩‍🌾
          </span>
          <div className="admin-overview-card__info">
            <span className="admin-overview-card__label">Women Members</span>
            <strong className="admin-overview-card__val" style={{ color: "#be185d" }}>
              {kpis.womenMembers.toLocaleString()}
            </strong>
            <small style={{ color: "#be185d", fontWeight: 600 }}>
              {kpis.womenPercent}% of total membership
            </small>
          </div>
        </div>

        {/* KPI 5: Processing Facilities */}
        <div className="admin-overview-card">
          <span className="admin-overview-card__icon" style={{ backgroundColor: "#f3e8ff", color: "#7e22ce" }}>
            🏭
          </span>
          <div className="admin-overview-card__info">
            <span className="admin-overview-card__label">Processing Facilities</span>
            <strong className="admin-overview-card__val" style={{ color: "#7e22ce" }}>
              {kpis.processingCount} <span style={{ fontSize: 12, fontWeight: 500 }}>({kpis.processingPercent}%)</span>
            </strong>
            <small style={{ color: "var(--muted)" }}>Primary / Secondary value addition</small>
          </div>
        </div>

        {/* KPI 6: Contract Farming Willingness */}
        <div className="admin-overview-card">
          <span className="admin-overview-card__icon" style={{ backgroundColor: "#ecfdf5", color: "#047857" }}>
            🤝
          </span>
          <div className="admin-overview-card__info">
            <span className="admin-overview-card__label">Pilot / Contract Farming</span>
            <strong className="admin-overview-card__val" style={{ color: "#047857" }}>
              {kpis.pilotCount} <span style={{ fontSize: 12, fontWeight: 500 }}>({kpis.pilotPercent}%)</span>
            </strong>
            <small style={{ color: "var(--muted)" }}>Ready for corporate/APU tie-ups</small>
          </div>
        </div>

        {/* KPI 7: GPS Plottable Coordinates */}
        <div className="admin-overview-card">
          <span className="admin-overview-card__icon" style={{ backgroundColor: "#f0fdfa", color: "#0f766e" }}>
            🗺️
          </span>
          <div className="admin-overview-card__info">
            <span className="admin-overview-card__label">GPS Coordinate Availability</span>
            <strong className="admin-overview-card__val" style={{ color: "#0f766e" }}>
              {kpis.validGpsCount} <span style={{ fontSize: 12, fontWeight: 500 }}>({kpis.gpsPercent}%)</span>
            </strong>
            <small style={{ color: "var(--muted)" }}>Plotted accurately on state map</small>
          </div>
        </div>

        {/* KPI 8: Complete Contacts */}
        <div className="admin-overview-card">
          <span className="admin-overview-card__icon" style={{ backgroundColor: "#f8fafc", color: "#475569" }}>
            📞
          </span>
          <div className="admin-overview-card__info">
            <span className="admin-overview-card__label">Complete Contact Details</span>
            <strong className="admin-overview-card__val" style={{ color: "#475569" }}>
              {kpis.completeContactCount} <span style={{ fontSize: 12, fontWeight: 500 }}>({kpis.contactPercent}%)</span>
            </strong>
            <small style={{ color: "var(--muted)" }}>With CEO, phone & email</small>
          </div>
        </div>

        {/* KPI 9: Available Qty for Sale */}
        <div className="admin-overview-card">
          <span className="admin-overview-card__icon" style={{ backgroundColor: "#fff7ed", color: "#c2410c" }}>
            ⚖️
          </span>
          <div className="admin-overview-card__info">
            <span className="admin-overview-card__label">Available for Sale</span>
            <strong className="admin-overview-card__val" style={{ color: "#c2410c" }}>
              {kpis.availableSaleQtyKG.toLocaleString()} <span style={{ fontSize: 12, fontWeight: 500 }}>KG</span>
            </strong>
            <small style={{ color: "var(--muted)" }}>Ready commercial aggregation</small>
          </div>
        </div>

        {/* KPI 10: Total Produce Volume */}
        <div className="admin-overview-card">
          <span className="admin-overview-card__icon" style={{ backgroundColor: "#fefce8", color: "#a16207" }}>
            📦
          </span>
          <div className="admin-overview-card__info">
            <span className="admin-overview-card__label">Total Produce Volume</span>
            <strong className="admin-overview-card__val" style={{ color: "#a16207" }}>
              {kpis.totalProduceQtyKG.toLocaleString()} <span style={{ fontSize: 12, fontWeight: 500 }}>KG</span>
            </strong>
            <small style={{ color: "var(--muted)" }}>Annual farm production</small>
          </div>
        </div>

        {/* KPI 11: FY3 Aggregate Turnover */}
        <div className="admin-overview-card">
          <span className="admin-overview-card__icon" style={{ backgroundColor: "#ecfeff", color: "#0891b2" }}>
            💳
          </span>
          <div className="admin-overview-card__info">
            <span className="admin-overview-card__label">Aggregate FY3 Turnover</span>
            <strong className="admin-overview-card__val" style={{ color: "#0891b2" }}>
              ₹{(kpis.fy3TotalLakhs / 100).toFixed(2)} Cr
            </strong>
            <small style={{ color: "var(--muted)" }}>₹{kpis.fy3TotalLakhs.toLocaleString()} Lakhs</small>
          </div>
        </div>

        {/* KPI 12: Turnover Growth Rate */}
        <div className="admin-overview-card">
          <span className="admin-overview-card__icon" style={{ backgroundColor: "#eff6ff", color: "#2563eb" }}>
            📈
          </span>
          <div className="admin-overview-card__info">
            <span className="admin-overview-card__label">Turnover Growth (FY2→FY3)</span>
            <strong className="admin-overview-card__val" style={{ color: "#2563eb" }}>
              ▲ {kpis.aggregateGrowth}%
            </strong>
            <small style={{ color: "var(--muted)" }}>Calculated from validated FY2 & FY3</small>
          </div>
        </div>
      </div>

      {/* ── Visualizations & Charts Grid ──────────────────────────────── */}
      <div className="analytics-chart-grid">
        {/* Chart 1: 3-Year Turnover Progression (FY1 vs FY2 vs FY3) */}
        <div className="admin-details-card">
          <h4 style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>📈 Annual Turnover Progression (FY1 → FY2 → FY3)</span>
            <span className="admin-crop-tag" style={{ backgroundColor: "#dcfce7", color: "#166534" }}>
              ▲ {kpis.aggregateGrowth}% Growth
            </span>
          </h4>
          <p style={{ fontSize: 12, color: "var(--muted)", margin: "0 0 16px 0" }}>
            Aggregate commercial turnover of active FPOs across three reporting financial years.
          </p>

          <div style={{ display: "flex", alignItems: "flex-end", gap: 24, height: 160, paddingBottom: 24 }}>
            {/* FY1 Bar */}
            <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", height: "100%", justifyContent: "flex-end" }}>
              <strong style={{ fontSize: 13, marginBottom: 6 }}>₹{(kpis.fy1TotalLakhs / 100).toFixed(1)} Cr</strong>
              <div
                style={{
                  width: "70%",
                  height: `${Math.max(15, (kpis.fy1TotalLakhs / (kpis.fy3TotalLakhs || 1)) * 100)}%`,
                  background: "#cbd5e1",
                  borderRadius: "6px 6px 0 0",
                  transition: "height 0.4s ease",
                }}
              />
              <span style={{ fontSize: 12, marginTop: 8, fontWeight: 600 }}>FY1</span>
            </div>

            {/* FY2 Bar */}
            <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", height: "100%", justifyContent: "flex-end" }}>
              <strong style={{ fontSize: 13, marginBottom: 6 }}>₹{(kpis.fy2TotalLakhs / 100).toFixed(1)} Cr</strong>
              <div
                style={{
                  width: "70%",
                  height: `${Math.max(20, (kpis.fy2TotalLakhs / (kpis.fy3TotalLakhs || 1)) * 100)}%`,
                  background: "#7ca98a",
                  borderRadius: "6px 6px 0 0",
                  transition: "height 0.4s ease",
                }}
              />
              <span style={{ fontSize: 12, marginTop: 8, fontWeight: 600 }}>FY2</span>
            </div>

            {/* FY3 Bar */}
            <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", height: "100%", justifyContent: "flex-end" }}>
              <strong style={{ fontSize: 13, marginBottom: 6, color: "#16a34a" }}>₹{(kpis.fy3TotalLakhs / 100).toFixed(1)} Cr</strong>
              <div
                style={{
                  width: "70%",
                  height: "100%",
                  background: "#176b3a",
                  borderRadius: "6px 6px 0 0",
                  transition: "height 0.4s ease",
                }}
              />
              <span style={{ fontSize: 12, marginTop: 8, fontWeight: 700, color: "#16a34a" }}>FY3 (Latest)</span>
            </div>
          </div>
        </div>

        {/* Chart 2: Processing & Contract Farming Preparedness */}
        <div className="admin-details-card">
          <h4>🏭 Facilities & Commercial Pilot Readiness</h4>
          <p style={{ fontSize: 12, color: "var(--muted)", margin: "0 0 16px 0" }}>
            Readiness for primary processing value addition and contract farming partnerships.
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
                <strong>Processing Facilities Available</strong>
                <span>{kpis.processingCount} of {kpis.total} ({kpis.processingPercent}%)</span>
              </div>
              <div style={{ width: "100%", height: 12, background: "#e2e8f0", borderRadius: 6, overflow: "hidden" }}>
                <div style={{ width: `${kpis.processingPercent}%`, height: "100%", background: "#0284c7" }} />
              </div>
            </div>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
                <strong>Willingness for Pilot / Contract Farming</strong>
                <span>{kpis.pilotCount} of {kpis.total} ({kpis.pilotPercent}%)</span>
              </div>
              <div style={{ width: "100%", height: 12, background: "#e2e8f0", borderRadius: 6, overflow: "hidden" }}>
                <div style={{ width: `${kpis.pilotPercent}%`, height: "100%", background: "#7e22ce" }} />
              </div>
            </div>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
                <strong>GPS Coordinates Mapped</strong>
                <span>{kpis.validGpsCount} of {kpis.total} ({kpis.gpsPercent}%)</span>
              </div>
              <div style={{ width: "100%", height: 12, background: "#e2e8f0", borderRadius: 6, overflow: "hidden" }}>
                <div style={{ width: `${kpis.gpsPercent}%`, height: "100%", background: "#16a34a" }} />
              </div>
            </div>
          </div>
        </div>

        {/* Chart 3: Top Commodity Distribution */}
        <div className="admin-details-card">
          <h4>🌾 All Commodities & Crop Specializations</h4>
          <p style={{ fontSize: 12, color: "var(--muted)", margin: "0 0 12px 0" }}>
            Leading crops cultivated and marketed by collectives.
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {cropDistribution.map(([crop, count]) => {
              const pct = kpis.total > 0 ? ((count / kpis.total) * 100).toFixed(0) : 0
              return (
                <div key={crop} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ width: 110, fontSize: 12, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <CropIcon crop={crop} size={14} /> {commodityLabel(crop)}
                  </span>
                  <div style={{ flex: 1, height: 10, background: "#f1f5f9", borderRadius: 5, overflow: "hidden" }}>
                    <div style={{ width: `${Math.min(100, count * 3)}%`, height: "100%", background: "#15803d" }} />
                  </div>
                  <span style={{ fontSize: 11, width: 60, textAlign: "right", color: "var(--muted)" }}>
                    {count} FPOs ({pct}%)
                  </span>
                </div>
              )
            })}
          </div>
        </div>

        <div className="admin-details-card">
          <h4>Commodity Groups</h4>
          <p style={{ fontSize: 12, color: "var(--muted)", margin: "0 0 12px 0" }}>
            Unique FPOs represented in each parent category.
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {groupDistribution.map(([group, count]) => (
              <div key={group} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ width: 140, fontSize: 12, fontWeight: 600 }}>{commodityGroupLabel(group)}</span>
                <div style={{ flex: 1, height: 10, background: "#f1f5f9", borderRadius: 5, overflow: "hidden" }}>
                  <div style={{ width: `${kpis.total ? Math.min(100, count / kpis.total * 100) : 0}%`, height: "100%", background: "#15803d" }} />
                </div>
                <span style={{ fontSize: 11, width: 60, textAlign: "right", color: "var(--muted)" }}>{count} FPOs</span>
              </div>
            ))}
          </div>
        </div>

        {/* Chart 4: Promoting Agency Breakdown */}
        <div className="admin-details-card">
          <h4>🏛️ Promoting Agency & Institutional Sponsoring</h4>
          <p style={{ fontSize: 12, color: "var(--muted)", margin: "0 0 12px 0" }}>
            Distribution across Central & State agricultural promotion bodies.
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {agencyDistribution.map(([agency, count]) => {
              const pct = kpis.total > 0 ? ((count / kpis.total) * 100).toFixed(0) : 0
              return (
                <div key={agency} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ width: 140, fontSize: 12, fontWeight: 600 }}>🏢 {agency}</span>
                  <div style={{ flex: 1, height: 10, background: "#f1f5f9", borderRadius: 5, overflow: "hidden" }}>
                    <div style={{ width: `${Math.min(100, count * 3)}%`, height: "100%", background: "#0369a1" }} />
                  </div>
                  <span style={{ fontSize: 11, width: 60, textAlign: "right", color: "var(--muted)" }}>
                    {count} ({pct}%)
                  </span>
                </div>
              )
            })}
          </div>
        </div>

        {/* Chart 5: District-wise Collectives & Membership */}
        <div className="admin-details-card admin-details-card--full">
          <h4>🗺️ District-Wise FPO Concentration & Member Mobilization</h4>
          <p style={{ fontSize: 12, color: "var(--muted)", margin: "0 0 12px 0" }}>
            Number of registered collectives and total farmer membership per district.
          </p>

          <div className="analytics-district-charts">
            <section className="analytics-mini-chart" aria-label="District FPO distribution chart">
              <div className="analytics-mini-chart__head">
                <strong>FPO distribution</strong>
                <span>Top districts</span>
              </div>
              {districtDistribution.slice(0, 8).map(([dist, data]) => {
                const maxFpos = Math.max(...districtDistribution.map(([, value]) => value.fpos), 1)
                return (
                  <div className="analytics-bar-row" key={`fpos-${dist}`}>
                    <span className="analytics-bar-row__label">{dist}</span>
                    <div className="analytics-bar-track"><div className="analytics-bar-fill" style={{ width: `${(data.fpos / maxFpos) * 100}%` }} /></div>
                    <strong>{data.fpos}</strong>
                  </div>
                )
              })}
            </section>

            <section className="analytics-mini-chart" aria-label="Farmer membership by district">
              <div className="analytics-mini-chart__head">
                <strong>Farmer membership</strong>
                <span>Members by district</span>
              </div>
              {districtDistribution.slice(0, 8).map(([dist, data]) => {
                const maxMembers = Math.max(...districtDistribution.map(([, value]) => value.members), 1)
                return (
                  <div className="analytics-bar-row" key={`members-${dist}`}>
                    <span className="analytics-bar-row__label">{dist}</span>
                    <div className="analytics-bar-track"><div className="analytics-bar-fill" style={{ width: `${(data.members / maxMembers) * 100}%` }} /></div>
                    <strong>{data.members.toLocaleString()}</strong>
                  </div>
                )
              })}
            </section>

            <section className="analytics-mini-chart" aria-label="Women farmer participation by district">
              <div className="analytics-mini-chart__head">
                <strong>Women participation</strong>
                <span>Share of members</span>
              </div>
              {districtDistribution.slice(0, 8).map(([dist, data]) => {
                const percent = data.members > 0 ? (data.women / data.members) * 100 : 0
                return (
                  <div className="analytics-bar-row" key={`women-${dist}`}>
                    <span className="analytics-bar-row__label">{dist}</span>
                    <div className="analytics-bar-track"><div className="analytics-bar-fill analytics-bar-fill--women" style={{ width: `${percent}%` }} /></div>
                    <strong>{percent.toFixed(0)}%</strong>
                  </div>
                )
              })}
            </section>
          </div>

          <div className="admin-table-wrap" style={{ maxHeight: 260 }}>
            <table className="admin-table admin-table--compact">
              <thead>
                <tr>
                  <th>District (ज़िला)</th>
                  <th>FPO Collectives</th>
                  <th>Total Farmers</th>
                  <th>Women Farmers</th>
                  <th>Women %</th>
                  <th>Processing Hubs</th>
                </tr>
              </thead>
              <tbody>
                {districtDistribution.map(([dist, data]) => {
                  const wPct = data.members > 0 ? ((data.women / data.members) * 100).toFixed(1) : "0"
                  return (
                    <tr key={dist}>
                      <td>
                        <strong>{dist}</strong>
                      </td>
                      <td>
                        <span className="admin-crop-tag" style={{ backgroundColor: "#f0fdf4", color: "#166534" }}>
                          {data.fpos} FPOs
                        </span>
                      </td>
                      <td>{data.members.toLocaleString()}</td>
                      <td style={{ color: "#d97706" }}>{data.women.toLocaleString()}</td>
                      <td>{wPct}%</td>
                      <td>
                        {data.processing > 0 ? (
                          <span style={{ color: "#0284c7", fontWeight: 600 }}>✓ {data.processing} Units</span>
                        ) : (
                          <span style={{ color: "var(--muted)" }}>—</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}

