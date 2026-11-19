import assert from "node:assert/strict"
import fs from "node:fs"
import ts from "typescript"

const compile = file => ts.transpileModule(fs.readFileSync(new URL(file, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const moduleUrl = source => "data:text/javascript;base64," + Buffer.from(source).toString("base64")
const weightUrl = moduleUrl(compile("../src/utils/weight.ts"))
const source = compile("../src/utils/cropDetails.ts").replace('"./weight"', JSON.stringify(weightUrl))
const { confirmedDetailKg, fpoQuantity, projectFpoDetails } = await import(moduleUrl(source))
const { fpoIdentityKey } = await import(moduleUrl(compile("../src/utils/fpoIdentity.ts")))
const identity = { fpoName: "Registered Farmers Ltd.", registrationNumber: "CIN-123", district: "Raipur", block: "Arang", sNo: "1" }
assert.equal(fpoIdentityKey(identity), fpoIdentityKey({ ...identity, fpoName: "REGISTERED  FARMERS LTD", registrationNumber: "cin 123", sNo: "900", block: "Other" }))
assert.notEqual(fpoIdentityKey(identity), fpoIdentityKey({ ...identity, district: "Balod" }))
assert.notEqual(fpoIdentityKey(identity), fpoIdentityKey({ ...identity, registrationNumber: "CIN-456" }))
assert.notEqual(fpoIdentityKey(identity), fpoIdentityKey({ ...identity, fpoName: "Another Farmers Ltd." }))
assert.equal(fpoIdentityKey({ ...identity, registrationNumber: "N/A" }), fpoIdentityKey({ ...identity, registrationNumber: "", sNo: "999" }))
assert.notEqual(fpoIdentityKey({ ...identity, registrationNumber: "" }), fpoIdentityKey({ ...identity, registrationNumber: "", district: "Balod" }))
const row = (id, crop, quantity, extra = {}) => ({ detailRowId: id, crop, availableQuantityKg: quantity, produceQuantityKg: quantity * 2, availableStatus: "Confirmed", produceStatus: "Converted", reviewStatus: "confirmed", isActive: true, ...extra })
const fpo = { id: "existing-id", externalFpoId: "FPO001", produceQuantity: "999 tonnes", cropDetails: [
  row("one", "Paddy", 2000), row("two", "Maize", 1000),
  row("three", "Paddy", 500000, { availableStatus: "Unit inferred", produceStatus: "Missing" }),
  row("four", "Paddy", 600000, { reviewStatus: "pending" }),
  row("five", "Paddy", 700000, { relationshipReview: "Ambiguous source relationship" }),
  row("six", "Paddy", 800000, { isActive: false }),
  row("seven", "Paddy", 900000, { cropReview: "Crop unresolved" }),
] }
assert.equal(fpoQuantity(fpo, "available"), 3000)
assert.equal(fpoQuantity(fpo, "produce"), 6000)
assert.equal(fpoQuantity(fpo, "available", "paddy"), 2000)
assert.equal(fpoQuantity(fpo, "available", "Maize"), 1000)
assert.equal(fpoQuantity(fpo, "available", "Wheat"), 0)
for (const invalid of [NaN, Infinity, -1]) assert.equal(confirmedDetailKg(row("invalid", "Paddy", invalid), "available"), null)
assert.equal(confirmedDetailKg(row("zero", "Paddy", 0, { availableStatus: "Zero" }), "available"), 0)
const before = JSON.stringify(fpo)
const projected = projectFpoDetails(fpo)
assert.equal(projected.id, "existing-id")
assert.equal(projected.produceQuantity, "6000 KG")
assert.equal(JSON.stringify(fpo), before)
assert.equal(fpoQuantity({ externalFpoId: "FPO002", produceQuantity: "999 tonnes" }, "produce"), 0)
assert.equal(fpoQuantity({ majorCrops: ["Paddy", "Maize"], produceQuantity: "5 tonnes" }, "produce", "Paddy"), 0)
assert.equal(fpoQuantity({ majorCrops: ["Paddy"], produceQuantity: "5 tonnes" }, "produce", "Paddy"), 5000)
console.log("Normalized crop totals, confirmation rules, crop allocation and source preservation passed")
