// Run with an isolated browser exposing Chrome DevTools on port 9224.
// API responses are intercepted; this check never commits to a real database.
import assert from "node:assert/strict"
import fs from "node:fs"

const targets = await fetch("http://localhost:9224/json").then(response => response.json())
const target = targets.find(item => item.type === "page")
const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
let sequence = 0
const pending = new Map()
socket.onmessage = event => {
  const message = JSON.parse(event.data)
  const handler = pending.get(message.id)
  if (handler) { pending.delete(message.id); message.error ? handler.reject(message.error) : handler.resolve(message.result) }
}
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++sequence; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })) })
const evaluate = async expression => {
  const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails))
  return result.result.value
}
const settle = () => evaluate("new Promise(resolve => setTimeout(resolve, 200))")
try {
  await send("Page.enable")
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await send("Page.navigate", { url: "http://localhost:8443/" })
  for (let i = 0; i < 40; i++) { if (await evaluate("Boolean(document.querySelector('#root'))")) break; await settle() }
  await evaluate(`(async () => {
    const ReactModule=await import('/node_modules/.vite/deps/react.js'); const React=ReactModule.default||ReactModule;
    const RootModule=await import('/node_modules/.vite/deps/react-dom_client.js'); const {createRoot}=RootModule.default||RootModule;
    const {default:Panel}=await import('/src/admin/components/MasterDataPanel.tsx');
    const validation={total_rows:3,accepted_rows:2,rejected_rows:[{row:4,fpo_id:'F2',data:{'FPO Name':'Example rejected organization','Processing Facility (Y/N)':'Unknown'},errors:[{field:'Processing Facility (Y/N)',message:'Use Yes, No or N/A'}]}],warnings:[{row:2,data:{},warnings:[{field:'Status',message:'Standardized to Active; original retained'}]}],column_mappings:[{source:'Processing Facility (Y/N)',target:'Processing Facility (Y/N)',field:'has_processing_facility'}],preview:[{row:2,data:{'FPO Name':'Example Farmers Producer Company','District':'Raipur','Crop':'Paddy','Working Product Name':'Rice','Available Quantity (kg)':1000,'Produce Quantity (kg)':2000,'Processing Facility (Y/N)':'Yes','Status':'Active'}},{row:3,data:{'FPO Name':'Example Farmers Producer Company','District':'Raipur','Crop':'Maize','Available Quantity (kg)':500,'Status':'Active'}}]};
    const originalFetch=window.fetch.bind(window);window.importCalls=[];
    window.fetch=async (url,options={})=>{
      const path=String(url);
      if(path.includes('/api/master/import?')){
        window.importCalls.push(path);const dry=new URL(path,location.origin).searchParams.get('dry_run')==='true';
        return new Response(JSON.stringify({dry_run:dry,approval_token:dry?'browser-fixture-token':undefined,unique_fpos:1,fpos:{inserted:0,updated:1},details:{inserted:2},validation,changes:[{entity:'FPO',id:'existing-id',fields:{members:{existing:99,incoming:120}}}]}),{headers:{'Content-Type':'application/json'}})
      }
      if(path.includes('/api/fpos')||path.includes('/api/apus')||path.includes('/api/admin/audit'))return new Response(JSON.stringify({items:[],pages:1}),{headers:{'Content-Type':'application/json'}});
      return originalFetch(url,options)
    };
    document.querySelector('#root').style.display='none';
    const host=document.createElement('main');host.id='bulk-test';host.className='admin-tab-content';host.style.cssText='height:100dvh;overflow:auto;width:100%;padding:24px;background:#f7faf8';document.body.append(host);
    window.bulkTestRoot=createRoot(host);window.bulkTestRoot.render(React.createElement(Panel,{mode:'import',selectedFile:new File(['fixture'],'FPO_Yes_No_Status_Standardized.xlsx')}));
  })()`)
  await settle()
  assert.equal(await evaluate("document.querySelector('#bulk-test').textContent.includes('FPO_Yes_No_Status_Standardized.xlsx')"), true)
  assert.equal(await evaluate("window.importCalls.length"), 0)
  await evaluate("[...document.querySelectorAll('#bulk-test button')].find(b=>b.textContent==='Preview import').click()")
  await settle()
  assert.equal(await evaluate("Boolean(document.querySelector('.bulk-workbook-preview'))"), true)
  assert.equal(await evaluate("document.querySelector('.bulk-admin-approval button').disabled"), true)
  assert.equal(await evaluate("window.importCalls.length"), 1)
  assert.equal(await evaluate("document.querySelector('#bulk-test').textContent.includes('Download rejected rows with errors')"), true)
  assert.equal(await evaluate("document.querySelector('#bulk-test').textContent.includes('Quantity warnings')"), false)
  let screenshot = await send("Page.captureScreenshot", { format: "png" })
  fs.writeFileSync(".tmp-bulk-desktop.png", Buffer.from(screenshot.data, "base64"))
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await settle()
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true, "Mobile layout should contain its tables")
  screenshot = await send("Page.captureScreenshot", { format: "png" })
  fs.writeFileSync(".tmp-bulk-mobile.png", Buffer.from(screenshot.data, "base64"))
  await evaluate("document.querySelector('.bulk-admin-approval input').click()")
  await settle()
  assert.equal(await evaluate("document.querySelector('.bulk-admin-approval button').disabled"), false)
  await evaluate("document.querySelector('.bulk-admin-approval button').click()")
  await settle()
  assert.equal(await evaluate("window.importCalls.length"), 2)
  assert.equal(await evaluate("window.importCalls[1].includes('approved=true') && window.importCalls[1].includes('preview_token=browser-fixture-token')"), true)
  assert.equal(await evaluate("document.querySelector('#bulk-test').textContent.includes('Import committed.')"), true)
  console.log("Browser checks passed: filename, standardized preview, rejected-row download, mobile containment, approval gating and exact preview token handoff. All writes were mocked.")
} finally {
  await send("Browser.close").catch(() => {})
  socket.close()
}
