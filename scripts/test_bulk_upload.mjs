import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"
import * as XLSX from "xlsx"

const asModule = source => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
const cache = new Map()
function compile(file, overrides = {}) {
  const key = path.resolve(file)
  if (!Object.keys(overrides).length && cache.has(key)) return cache.get(key)
  let source = ts.transpileModule(fs.readFileSync(key, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  source = source.replace(/from\s+["']([^"']+)["']/g, (match, specifier) => {
    let url = overrides[specifier]
    if (!url) {
      if (specifier.startsWith(".")) {
        const target = path.resolve(path.dirname(key), specifier)
        const resolved = [target, `${target}.ts`, `${target}.tsx`, path.join(target, "index.ts")].find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile())
        url = compile(resolved)
      } else url = import.meta.resolve(specifier)
    }
    return `from ${JSON.stringify(url)}`
  })
  const url = asModule(source)
  if (!Object.keys(overrides).length) cache.set(key, url)
  return url
}
const root = fileURLToPath(new URL("../", import.meta.url))
const parserUrl = compile(path.join(root, "src/admin/csvParser.ts"))
const parser = await import(parserUrl)
const csv = "FPO Name,District\nTest Farmers,Raipur\n"
assert.deepEqual(parser.parseCSV(csv).headers, ["FPO Name", "District"])
assert.equal(parser.parseCSV(csv).rows[0][0], "Test Farmers")
assert.deepEqual(parser.parseCSV(`Registry title\n${csv}`).headers, ["FPO Name", "District"])
assert.equal(parser.parseCSV('FPO Name,District\n"Test\nFarmers",Raipur').rows[0][0], "Test\nFarmers")
for (const extension of ["xlsx", "XLSX", "xls", "XLS"]) {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["FPO Name", "District"], ["Test Farmers", "Raipur"]]), "Records")
  const file = new File([XLSX.write(book, { type: "buffer", bookType: extension.toLowerCase() })], `records.${extension}`)
  const result = await parser.parseFile(file)
  assert.equal(result.headers[0], "FPO Name")
  assert.equal(result.rows[0][0], "Test Farmers")
}

// Exercise the component's actual input and drop handlers without a live server.
const state = []
let cursor = 0
globalThis.bulkUploadTestHooks = {
  useState(initial) {
    const index = cursor++
    if (!(index in state)) state[index] = initial
    return [state[index], next => { state[index] = typeof next === "function" ? next(state[index]) : next }]
  },
  useRef: () => ({ current: null }),
  useMemo: fn => fn(),
  useEffect: () => {},
}
const hooksUrl = asModule("export const {useState,useRef,useMemo,useEffect}=globalThis.bulkUploadTestHooks")
const storeUrl = asModule("export const useAdminStore=()=>({fpos:[],apus:[]});export const refreshAdminRecords=async()=>{};export const refreshAuditLogs=async()=>{};export const toApi=x=>x")
const apiUrl = asModule("export const bulkApi={preview:async()=>({extraction:[]}),importAPUs:(...args)=>globalThis.bulkUploadTestLegacy(...args),importFPOs:(...args)=>globalThis.bulkUploadTestLegacy(...args)}")
const componentUrl = compile(path.join(root, "src/admin/tabs/BulkUpload.tsx"), {
  react: hooksUrl,
  "../components/MasterDataPanel": asModule("export default ()=>null"),
  "../adminStore": storeUrl,
  "../../lib/apiClient": apiUrl,
  "../../../cleaned_FPO_data.csv?raw": asModule("export default ''"),
  "../csvParser": parserUrl,
})
const { default: BulkUpload } = await import(componentUrl)
const render = () => { cursor = 0; return BulkUpload() }
const elements = node => {
  if (!node || typeof node !== "object") return []
  if (Array.isArray(node)) return node.flatMap(elements)
  return [node, ...elements(node.props?.children)]
}
const find = predicate => elements(render()).find(predicate)
const settle = () => new Promise(resolve => setImmediate(resolve))
const upload = async file => {
  const input = find(node => node.type === "input" && node.props.type === "file")
  assert.notEqual(input.props.style.display, "none", "File picker must use a native, clickable input")
  const event = { currentTarget: { files: [file], value: file.name } }
  input.props.onChange(event)
  assert.equal(event.currentTarget.value, "", "Same file can be retried")
  await settle()
}
await upload(new File(["not csv"], "bad.txt"))
assert.match(find(node => node.props?.role === "alert").props.children, /Choose a CSV/)
await upload(new File([], "empty.csv"))
assert.match(find(node => node.props?.role === "alert").props.children, /empty/)
const originalError = console.error
try {
  console.error = () => {}
  await upload(new File(["FPO Name,District\n"], "headers.csv"))
} finally { console.error = originalError }
assert.match(find(node => node.props?.role === "alert").props.children, /No records/)
await upload(new File([csv], "records.csv"))
assert.ok(find(node => node.props?.className === "mapping-container"), "Selected file advances to mapping")
// Fresh upload, through drag-and-drop without DataTransfer or DOM change events.
state.length = 0
const zone = find(node => node.props?.className === "upload-zone")
let prevented = false
zone.props.onDrop({ preventDefault: () => { prevented = true }, dataTransfer: { files: [new File([csv], "dropped.csv")] } })
await settle()
assert.equal(prevented, true)
assert.ok(find(node => node.props?.className === "mapping-container"), "Dropped file advances to mapping")
assert.equal(find(node => node.props?.role === "alert"), undefined)
state.length = 0
const cropBook = XLSX.utils.book_new()
XLSX.utils.book_append_sheet(cropBook, XLSX.utils.aoa_to_sheet([["FPO ID", "Detail Row ID", "FPO Name"], ["FPO001", "ROW001", "Test Farmers"]]), "Crop Details")
await upload(new File([XLSX.write(cropBook, { type: "buffer", bookType: "xlsx" })], "crops.xlsx"))
assert.ok(find(node => node.props?.["aria-label"] === "Workbook preview and import"), "Crop workbook advances to its preview step")
assert.equal(find(node => node.props?.className === "upload-zone"), undefined, "Workbook does not leave user on upload screen")
let selectedWorkbook = new File([XLSX.write(cropBook, { type: "buffer", bookType: "xlsx" })], "selected-crops.xlsx")
if (process.argv[2]) {
  selectedWorkbook = new File([fs.readFileSync(process.argv[2])], path.basename(process.argv[2]))
  const parsed = await parser.parseFile(selectedWorkbook)
  assert.ok(parsed.rows.length > 0)
  state.length = 0
  await upload(selectedWorkbook)
  assert.ok(find(node => node.props?.["aria-label"] === "Workbook preview and import"))
  console.log(`Provided workbook recognized: ${parsed.rows.length} crop rows.`)
}
let previewRequest
globalThis.bulkUploadTestPreview = async (file, dryRun, approval) => {
  previewRequest = { file, dryRun, approval }
  return { dry_run: dryRun, approval_token: dryRun ? "reviewed-plan" : undefined, fpos: { inserted: 1 }, details: { inserted: 1 }, validation: { total_rows: 1, accepted_rows: 1, rejected_rows: [], warnings: [], preview: [], column_mappings: [] } }
}
const masterUrl = compile(path.join(root, "src/admin/components/MasterDataPanel.tsx"), {
  react: hooksUrl,
  "../../lib/apiClient": asModule("export const masterApi={import:(...args)=>globalThis.bulkUploadTestPreview(...args)}"),
  "../adminStore": storeUrl,
})
const { default: MasterDataPanel } = await import(masterUrl)
state.length = 0
const renderMaster = () => { cursor = 0; return elements(MasterDataPanel({ mode: "import", selectedFile: selectedWorkbook })) }
assert.ok(renderMaster().some(node => node.props?.role === "status" && node.props.children === selectedWorkbook.name), "Forwarded filename appears immediately")
const previewButton = renderMaster().find(node => node.type === "button" && node.props.children === "Preview import")
assert.equal(previewButton.props.disabled, false, "Forwarded workbook is ready to preview")
previewButton.props.onClick()
await settle()
assert.equal(previewRequest.file, selectedWorkbook, "Preview uses the original selected file")
assert.equal(previewRequest.dryRun, true, "Selection never applies an import")
let applyButton = renderMaster().find(node => node.type === "button" && node.props.children === "Approve & import accepted rows")
assert.equal(applyButton.props.disabled, true, "Commit is disabled before explicit approval")
renderMaster().find(node => node.type === "input" && node.props.type === "checkbox").props.onChange({ target: { checked: true } })
applyButton = renderMaster().find(node => node.type === "button" && node.props.children === "Approve & import accepted rows")
assert.equal(applyButton.props.disabled, false)
applyButton.props.onClick()
await settle()
assert.equal(previewRequest.dryRun, false)
assert.deepEqual(previewRequest.approval, { approved: true, previewToken: "reviewed-plan" })
const masterInput = renderMaster().find(node => node.type === "input" && node.props.type === "file")
masterInput.props.onChange({ currentTarget: { files: [], value: "" } })
assert.ok(renderMaster().some(node => node.props?.role === "status" && node.props.children === selectedWorkbook.name), "Cancelling replacement preserves the selected workbook")
masterInput.props.onChange({ currentTarget: { files: [new File(["replacement"], "replacement.xlsx")], value: "replacement.xlsx" } })
assert.equal(renderMaster().find(node => node.type === "button" && node.props.children === "Approve & import accepted rows"), undefined, "Changing file clears the preview and approval")
const { rejectedRowsCsv } = await import(compile(path.join(root, "src/admin/components/BulkWorkbookPreview.tsx")))
const rejected = rejectedRowsCsv([{ row: 7, data: { name: '=HYPERLINK("bad")', count: 0, note: "line one\nline two" }, errors: [{ field: "count", message: "Invalid count" }] }])
assert.match(rejected, /'=HYPERLINK/)
assert.match(rejected, /Invalid count/)
assert.match(rejected, /"0"/)
assert.match(rejected, /line one\nline two/)
// Preserve explicit APU units and missing values through the ordinary upload flow.
state.length = 0
find(node => node.type === "button" && String(node.props.children).includes("APU Records")).props.onClick()
await upload(new File(["APU Name,District,State,Processing Capacity (KG),Status\nMill,Raipur,Chhattisgarh,20,N/A\n"], "apus.csv"))
find(node => node.type === "button" && String(node.props.children).includes("Preview & Validate Data")).props.onClick()
await settle()
let legacyRequest
globalThis.bulkUploadTestLegacy = async (file, mode, approval) => {
  legacyRequest = { text: await file.text(), mode, approval }
  return { inserted: 1, updated: 0, approval_token: "legacy-plan", errors: [] }
}
find(node => node.type === "button" && String(node.props.children).includes("Proceed to Confirmation")).props.onClick()
await settle()
assert.match(legacyRequest.text, /processingCapacityUnit/)
assert.match(legacyRequest.text, /KG/)
assert.doesNotMatch(legacyRequest.text, /healthScore/)
assert.equal(legacyRequest.approval.dryRun, true)
assert.equal(find(node => node.type === "button" && String(node.props.children).includes("Confirm & Execute Import")).props.disabled, true)
console.log("Bulk upload checks passed: native selection, drop, retry, invalid/empty files, two-column CSV, uppercase Excel, mapping and crop workbook advancement.")
console.log("Workbook handoff checks passed: visible filename, preview enabled, original file sent, replacement cancellation preserved.")
console.log("Approval, file replacement, rejected CSV export, explicit APU units and preservation of missing values passed.")
delete globalThis.bulkUploadTestHooks
delete globalThis.bulkUploadTestPreview
delete globalThis.bulkUploadTestLegacy
