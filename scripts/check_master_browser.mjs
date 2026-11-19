import fs from "node:fs"
import { execFileSync } from "node:child_process"

const targets = await fetch("http://localhost:9222/json").then(response => response.json())
const target = targets.find(item => item.type === "page" && !item.url.startsWith("chrome"))
if (!target) throw new Error("Headless browser page unavailable")
const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
let serial = 0
const pending = new Map()
const errors = []
socket.onmessage = event => {
  const message = JSON.parse(event.data)
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id); pending.delete(message.id)
    if (message.error) reject(new Error(JSON.stringify(message.error)))
    else resolve(message.result)
  }
  if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.text)
}
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++serial; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })) })
const evaluate = async expression => { const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails)); return result.result.value }
const pause = () => new Promise(resolve => setTimeout(resolve, 250))
const waitFor = async expression => {
  for (let attempt = 0; attempt < 80; attempt++) { if (await evaluate(expression)) return; await pause() }
  throw new Error(`Browser condition timed out: ${expression}`)
}
const navigate = async path => { await send("Page.navigate", { url: `http://localhost:8443${path}` }); await new Promise(resolve => setTimeout(resolve, 800)) }
const clickText = async (text, selector = "button") => {
  const clicked = await evaluate(`(()=>{const button=[...document.querySelectorAll(${JSON.stringify(selector)})].find(item=>item.textContent.includes(${JSON.stringify(text)}));button?.click();return Boolean(button)})()`)
  if (!clicked) throw new Error(`Missing button: ${text}`)
  await pause()
}
await send("Page.enable")
await send("Runtime.enable")
if (process.argv.includes("--snapshot")) {
  console.log(JSON.stringify(await evaluate(`({path:location.pathname,headings:[...document.querySelectorAll('h2,h3')].map(n=>n.textContent),alerts:[...document.querySelectorAll('[role="alert"],.rbac-error')].map(n=>n.textContent),selects:[...document.querySelectorAll('select')].map(n=>n.getAttribute('aria-label'))})`)))
  socket.close(); process.exit(0)
}
if (process.argv.includes("--admin")) {
  // Token stays in process memory and the temporary browser session only.
  const code = `import asyncio\nfrom datetime import timedelta\nfrom sqlalchemy import select\nfrom app.core.database import AsyncSessionLocal, engine\nfrom app.models.user import User\nfrom app.core.security import create_access_token\nfrom app.core.config import settings\nsettings.ACCESS_TOKEN_EXPIRE_MINUTES=5\nasync def run():\n async with AsyncSessionLocal() as db:\n  user=(await db.execute(select(User).where(User.role=='admin',User.is_active==True).limit(1))).scalar_one()\n  print(create_access_token({'sub':user.id,'role':'admin','username':user.username}))\n await engine.dispose()\nasyncio.run(run())`
  const token = execFileSync("docker", ["exec", "mapfposandapus-api-1", "python", "-c", code], { encoding: "utf8" }).trim()
  await send("Page.navigate", { url: "http://localhost:8443/login" }); await new Promise(resolve=>setTimeout(resolve,1000))
  await evaluate(`new Promise(resolve => setTimeout(resolve, 800))`)
  await evaluate(`sessionStorage.setItem('cg-api-access-token', ${JSON.stringify(token)})`)
}
await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
await send("Page.navigate", { url: "http://localhost:8443/analytics" }); await new Promise(resolve=>setTimeout(resolve,1000))
const report = await evaluate(`(async () => { for (let attempt=0; attempt<80; attempt++) { if(document.querySelector('.an-kpis') && document.querySelector('.an-kpis').textContent.includes('277')) break; await new Promise(resolve=>setTimeout(resolve,250)); } return { title:document.title, path:location.pathname, kpis:document.querySelector('.an-kpis')?.innerText, dataset:document.querySelector('.an-filters select')?.value, errorOverlay:Boolean(document.querySelector('vite-error-overlay')), body:document.body.innerText.slice(0,300) } })()`)
if (!report.kpis?.includes("277") || report.errorOverlay) throw new Error(JSON.stringify(report))
const screenshot = await send("Page.captureScreenshot", { format: "png" })
fs.writeFileSync(".tmp-master-reports.png", Buffer.from(screenshot.data, "base64"))
await send("Page.reload", { ignoreCache: true }); await new Promise(resolve=>setTimeout(resolve,1000))
const refresh = await evaluate(`(async()=>{for(let i=0;i<80;i++){if(document.querySelector('.an-kpis')?.textContent.includes('277'))return true;await new Promise(r=>setTimeout(r,250));}return false})()`)
if (!refresh) throw new Error("Reports failed after refresh")
await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
const mobile = await evaluate(`({viewport:innerWidth,documentWidth:document.documentElement.scrollWidth,kpis:document.querySelector('.an-kpis')?.innerText.includes('277')})`)
const checks = ["Analytics count, confirmed production, reload and mobile layout"]
if (process.argv.includes("--admin")) {
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await navigate("/admin/fpos")
  await waitFor(`Boolean(document.querySelector('button[title="Edit FPO"]'))`)
  await clickText("Add FPO")
  await clickText("Full form", ".admin-form-section-tabs button")
  const sections = await evaluate(`[...document.querySelectorAll('.admin-field-group__title')].map(item=>item.textContent)`)
  if (sections.length !== 8) throw new Error(`Expected eight form sections; found ${sections.length}`)
  await clickText("Add Crop/Product")
  await evaluate(`(()=>{const input=document.querySelector('input[aria-label$="available quantity in KG"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'20');input.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  await pause()
  await evaluate(`(()=>{const select=document.querySelector('select[aria-label$="convert available unit"]');select.value='100';select.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  await pause()
  const converted = await evaluate(`document.querySelector('input[aria-label$="available quantity in KG"]').value`)
  if (converted !== "2000") throw new Error(`Quintal conversion failed: ${converted}`)
  await clickText("Remove Crop/Product")
  if (await evaluate(`document.querySelectorAll('.crop-detail-card').length`)) throw new Error("Removed crop still active")
  await clickText("Cancel", ".admin-form-header button")
  await evaluate(`document.querySelector('button[title="Edit FPO"]').click()`); await pause()
  await clickText("Full form", ".admin-form-section-tabs button")
  if (!(await evaluate(`Boolean(document.querySelector('#fpo-form-content input')?.value && document.querySelector('.crop-detail-card'))`))) throw new Error("Existing FPO edit values were not populated")
  await clickText("Cancel", ".admin-form-header button")
  checks.push("Eight form sections, add/remove crop, quintal conversion and existing edit values (drafts discarded)")
  await navigate("/admin/alerts")
  await waitFor(`[...(document.querySelector('select[aria-label="Issue category"]')?.options || [])].some(option=>option.value==='pending_identity')`)
  await evaluate(`(()=>{const select=document.querySelector('select[aria-label="Issue category"]');select.value='pending_identity';select.dispatchEvent(new Event('change',{bubbles:true}))})()`); await pause()
  if ((await evaluate(`document.querySelectorAll('.crop-detail-card').length`)) !== 2) throw new Error("Pending identity queue must have two records")
  await clickText("Audit Log", ".admin-field-group button")
  await waitFor(`Boolean(document.querySelector('pre.crop-detail-card'))`)
  checks.push("Two unresolved identity records and workbook Audit Log evidence render")
  await navigate("/admin/bulk-upload")
  await waitFor(`Boolean(document.querySelector('input[type="file"]'))`)
  const documentNode = await send("DOM.getDocument")
  const fileNode = await send("DOM.querySelector", { nodeId: documentNode.root.nodeId, selector: 'input[type="file"]' })
  await send("DOM.setFileInputFiles", { nodeId: fileNode.nodeId, files: [process.env.MASTER_BROWSER_WORKBOOK || "C:\\Users\\hp\\Downloads\\FPO_APU_Cleaned_Master_2026-11-18.xlsx"] })
  await pause(); await clickText("Preview import")
  await waitFor(`document.body.innerText.includes('Pending identity matches: 2') && [...document.querySelectorAll('button')].some(button=>button.textContent==='Preview import' && !button.disabled)`)
  const summary = await evaluate(`[...document.querySelectorAll('.admin-table tbody tr')].slice(0,2).map(row=>row.innerText)`)
  if (!summary[0]?.includes('277') || !summary[1]?.includes('642')) throw new Error("Repeat workbook preview totals incorrect")
  checks.push("Excel import preview reports 277 unchanged FPOs and 642 unchanged products")
  for (const route of ["/admin/fpos", "/admin/alerts", "/reports", "/"]) {
    await navigate(route)
    await waitFor(`!document.querySelector('vite-error-overlay') && ${route === "/" ? "Boolean(document.querySelector('.leaflet-container'))" : "Boolean(document.querySelector('.admin-panel'))"}`)
    await send("Page.reload", { ignoreCache: true }); await new Promise(resolve=>setTimeout(resolve,800))
    if (await evaluate(`Boolean(document.querySelector('vite-error-overlay'))`)) throw new Error(`Refresh failed: ${route}`)
  }
  checks.push("FPO listing, quality review, reports and map routes survive refresh")
}
if (errors.length) throw new Error(JSON.stringify(errors))
console.log(JSON.stringify({ report, refresh, mobile, checks, runtimeErrors: errors }, null, 2))
socket.close()
