import type { CropProductDetail } from "../adminTypes"
import { confirmedDetailKg } from "../../utils/cropDetails"
import { detailText } from "../../utils/detailDisplay"

function quantity(row: CropProductDetail, kind: "available" | "produce") {
  return confirmedDetailKg(row, kind)?.toLocaleString("en-IN", { maximumFractionDigits: 6 }) ?? "Not confirmed"
}

export default function CropProductTable({ rows, compact = false }: { rows?: CropProductDetail[]; compact?: boolean }) {
  const activeRows = rows?.filter(row => row.isActive !== false) || []
  if (!activeRows.length) return null
  return <section className="crop-detail-table">
    <div className="profile-product-heading"><h3>Crop & product details</h3><span>{activeRows.length} {activeRows.length === 1 ? "record" : "records"}</span></div>
    <p className="profile-quantity-note">Quantities in KG. Only confirmed values contribute to totals.</p>
    {compact ? <div className="profile-product-list">{activeRows.map(row => {
      const review = [row.relationshipReview, row.quantityReview, row.cropReview, row.reviewStatus !== "confirmed" ? row.reviewStatus : ""].map(value => detailText(value, "")).filter(Boolean)
      return <article className="profile-product-card" key={row.detailRowId}>
        <header><div><h4>{detailText(row.crop, "Crop not provided")}</h4><p>{detailText(row.workingProductName, "Product not provided")}{detailText(row.brandName, "") && ` · ${row.brandName}`}</p></div><span>{row.detailRowId}</span></header>
        <dl><div><dt>Available · KG</dt><dd>{quantity(row, "available")}</dd></div><div><dt>Production · KG</dt><dd>{quantity(row, "produce")}</dd></div></dl>
        {review.length > 0 && <p className="profile-product-review"><strong>Needs review</strong> {review.join(" · ")}</p>}
        <details><summary>Source quantities & status</summary><p>Available: {detailText(row.availableQuantityOriginal)} · {detailText(row.availableStatus)}</p><p>Production: {detailText(row.produceQuantityOriginal)} · {detailText(row.produceStatus)}</p></details>
      </article>
    })}</div> : <div className="crop-detail-table-scroll" tabIndex={0} role="region" aria-label="Crop quantities, scroll horizontally for all columns"><table className="admin-table"><thead><tr><th>Detail Row ID</th><th>Crop</th><th>Product / brand</th><th>Available KG</th><th>Production KG</th><th>Review</th></tr></thead><tbody>{activeRows.map(row => <tr key={row.detailRowId}><td>{row.detailRowId}</td><td>{detailText(row.crop, "—")}</td><td>{[row.workingProductName, row.brandName].map(value => detailText(value, "")).filter(Boolean).join(" · ") || "—"}</td><td>{quantity(row, "available")}</td><td>{quantity(row, "produce")}</td><td>{[row.reviewStatus, row.relationshipReview, row.quantityReview, row.cropReview].filter(Boolean).join(" · ")}</td></tr>)}</tbody></table></div>}
  </section>
}
