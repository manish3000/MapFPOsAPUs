import assert from "node:assert/strict"
import fs from "node:fs"

const targets = await fetch("http://localhost:9222/json").then(response => response.json())
const target = targets.find(item => item.type === "page")
const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
let serial = 0
const pending = new Map()
socket.onmessage = event => {
  const message = JSON.parse(event.data)
  const handler = pending.get(message.id)
  if (handler) { pending.delete(message.id); message.error ? handler.reject(message.error) : handler.resolve(message.result) }
}
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++serial; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })) })
const evaluate = async expression => {
  const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails))
  return result.result.value
}
const settle = () => evaluate("new Promise(resolve => setTimeout(resolve, 150))")
const clickSection = async name => { await evaluate(`([...document.querySelectorAll('.drawer-section-nav button,.drawer-section-mobile__menu button')].find(button=>button.textContent.includes(${JSON.stringify(name)}))).click()`); await settle() }
try {
  await send("Page.enable")
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await send("Page.navigate", { url: "http://localhost:8443/" })
  for (let i = 0; i < 30; i++) { if (await evaluate("Boolean(document.querySelector('#root'))")) break; await settle() }
  await evaluate(`(async () => {
    const ReactModule = await import('/node_modules/.vite/deps/react.js');const React=ReactModule.default || ReactModule;
    const RootModule = await import('/node_modules/.vite/deps/react-dom_client.js');const {createRoot}=RootModule.default || RootModule;
    const {default:Drawer} = await import('/src/components/profile/ProfileDrawer.tsx');
    const {default:Modal} = await import('/src/admin/components/RecordDetailsModal.tsx');
    document.getElementById('root').style.display='none';
    const host=document.createElement('div');host.className='workspace';host.style.cssText='height:100dvh;width:100%;display:flex;position:relative;background:#edf2ef';document.body.append(host);
    window.previewRoot=createRoot(host);
    const detail={detailRowId:'FPO-001-R01',crop:'Paddy',workingProductName:'Rice',brandName:'Harvest',availableQuantityKg:0,produceQuantityKg:1250.125,availableStatus:'Zero',produceStatus:'Converted',reviewStatus:'confirmed',isActive:true};
    const fpo={id:1,apiId:'fixture-fpo',name:'Hareli Farmers Producer Company Limited',type:'fpo',district:'Balod',state:'Chhattisgarh',block:'Balod',village:'Belmand',x:81.2,y:20.7,crops:['Paddy'],members:0,womenMembers:0,verified:false,recordSource:'imported',legalForm:'Registered company',registrationNumber:'TEST-CIN-001',ceoName:'Organization representative',ceoContact:'9876543210, 9123456780',emailId:'office@example.org',cropDetails:[detail],produceQuantity:'1250.125 KG',availableQuantityForSale:'0 KG'};
    const far={...fpo,id:2,apiId:'fixture-far',name:'Alpha Processing',type:'apu',processingCapacity:'20 tonnes',crops:['Paddy','Maize'],cropDetails:undefined};
    const near={...far,id:3,apiId:'fixture-near',name:'Zeta Processing'};
    window.fixtures={fpo,apu:{...far,id:4,name:'Bastar Agro Processing & Food Products',apiId:undefined,procurementQuantity:'5 tonnes',rawMaterialRequirements:'2 tonnes',recordSource:'manual'},details:detail};
    const originalFetch=window.fetch;window.fetch=(url,...args)=>String(url).includes('/matching')?Promise.resolve(new Response(JSON.stringify({matches:[{id:'fixture-far',score:80,distance_km:15,shared_crops:['Paddy']},{id:'fixture-near',score:90,distance_km:2,shared_crops:['Paddy']}]}),{headers:{'Content-Type':'application/json'}})):originalFetch(url,...args);
    const all=[fpo,far,near];window.renderDrawer=(kind)=>window.previewRoot.render(React.createElement(Drawer,{marker:window.fixtures[kind],allMarkers:all,onClose:()=>window.closed=true,onSelectPartner:partner=>window.selectedPartner=partner.id}));
    window.renderModal=(kind)=>{const m=window.fixtures[kind];const r={...m,fpoName:m.name,apuName:m.name,stateName:m.state,majorCrops:m.crops,latitude:0,longitude:0,updatedAt:'2026-11-19T10:00:00Z',id:String(m.id)};window.previewRoot.render(React.createElement(Modal,{isOpen:true,record:r,type:kind,onClose:()=>window.modalClosed=true,onEdit:()=>{}}))};
    window.renderDrawer('fpo');
  })()`)
  await settle()
  assert.equal(await evaluate("Boolean(document.querySelector('.crop-detail-table'))"), false, "Products should not occupy the overview")
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.drawer-section-nav')).flexDirection"), "row")
  await clickSection("Products & Capacity")
  assert.match(await evaluate("document.querySelector('.profile-product-list').textContent"), /1,250.125/)
  assert.equal(await evaluate("[...document.querySelectorAll('.profile-product-card dd')].some(n=>n.textContent==='0')"), true)
  await clickSection("Contacts")
  assert.equal(await evaluate("document.querySelectorAll('.contact-tab-content a[href^=\"tel:\"]').length"), 3)
  await clickSection("Partner Matches")
  await evaluate("document.querySelector('.matches-sort-select').value='name';document.querySelector('.matches-sort-select').dispatchEvent(new Event('change',{bubbles:true}))")
  await settle()
  await evaluate("document.querySelector('.paction-btn--secondary').click()")
  assert.equal(await evaluate("window.selectedPartner"), 3, "Nearest route must ignore alphabetical sort")
  await evaluate("window.renderDrawer('apu')")
  await settle()
  assert.equal(await evaluate("document.querySelector('.drawer-section-nav button.active').textContent"), "Overview")
  await clickSection("Products & Capacity")
  assert.equal(await evaluate("document.querySelectorAll('.capacity-summary-row').length"), 3)
  assert.equal(await evaluate("document.querySelectorAll('.crop-card__metrics').length"), 0, "APU totals should not repeat per crop")
  let screenshot = await send("Page.captureScreenshot", { format: "png" })
  fs.writeFileSync(".tmp-detail-desktop.png", Buffer.from(screenshot.data, "base64"))
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await settle()
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true, "Mobile should not overflow")
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.drawer-section-nav')).display"), "none")
  await evaluate("document.querySelector('.drawer-section-mobile__trigger').click()")
  await clickSection("Contacts")
  assert.equal(await evaluate("Boolean(document.querySelector('.contact-tab-content'))"), true)
  screenshot = await send("Page.captureScreenshot", { format: "png" })
  fs.writeFileSync(".tmp-detail-mobile.png", Buffer.from(screenshot.data, "base64"))
  await evaluate("window.renderModal('fpo')")
  await settle()
  assert.equal(await evaluate("Boolean(document.querySelector('[role=dialog][aria-modal=true]'))"), true)
  assert.equal(await evaluate("document.activeElement.getAttribute('aria-label')"), "Close record details")
  assert.equal(await evaluate("document.querySelector('.record-details').textContent.includes('Official Verified')"), false)
  assert.equal(await evaluate("document.querySelector('.record-details').textContent.includes('0.00000, 0.00000')"), true)
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true)
  await evaluate("window.renderModal('apu')")
  await settle()
  assert.match(await evaluate("document.querySelector('.record-detail-kpis').textContent"), /20,000 KG/)
  assert.equal(await evaluate("document.querySelector('.record-details').textContent.includes('NABARD')"), false)
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 })
  assert.equal(await evaluate("window.modalClosed"), true)
  console.log("FPO/APU desktop and mobile panels, section reset, crop precision, zero values, separate phone links, nearest route sorting, modal accessibility and honest missing data passed")
} finally { socket.close() }
