import assert from 'node:assert/strict';
import contract from '../fixtures/error_contract/v1.json' with { type: 'json' };
import { browserFixture } from './browserFixture.mjs';

const html = `<meta name="viewport" content="width=device-width,initial-scale=1"><div id="app" style="display:flex;height:100vh;width:100vw"></div>
<script type="module">
import IslandSidebar from '/src/ui/components/IslandSidebar.vue';
import { createApp, ref, h } from 'vue';
import { TooltipProvider } from 'reka-ui';
import SessionBrowser from '/src/features/sessions/SessionBrowser.vue';
import { replyContextKey } from '/src/domain/references/context.ts';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import '/src/styles/tokens.css';
import '/src/styles/layout.css';
registerBrowserPlatform({namespace:'device-browser-layout-test',version:1});
const events = [], sockets = [], replies = new Map(), ticket = {refusal:null};
window.fetch = async () => ticket.refusal ? Response.json({error:{code:ticket.refusal,message:'Reworded diagnostic'}},{status:409}) : Response.json({ticket:'test'});
class Socket {
  static OPEN = 1;
  readyState = 1;
  constructor() {
    sockets.push(this);
    setTimeout(() => this.receive({type:'ready'}), 0);
  }
  receive(message) { this.onmessage?.({data:JSON.stringify(message)}); }
  send(raw) { const reply=JSON.parse(raw); replies.get(reply.id)?.(reply); }
  addEventListener(name, callback) { if (name === "close") this.closed = callback; }
  close() { this.closed?.(); this.readyState = 3; this.onclose?.(); }
}
window.WebSocket = Socket;
let documentId = 0, url = '';
const device = { transient: [] };
window.__TAURI_INTERNALS__ = {invoke: async (cmd) => { if (cmd === "device_browser_proxy") return null; throw new Error(cmd); }};
window.wishDeviceBrowser = { postMessage(raw) {
  const msg = JSON.parse(raw);
  events.push(msg);
  let result = true;
  if (msg.type === 'snapshot') {
    const canvas = document.createElement('canvas');
    canvas.width = 400; canvas.height = 200;
    canvas.getContext('2d').fillRect(0, 0, canvas.width, canvas.height);
    result = canvas.toDataURL();
  }
  if (['start','navigate'].includes(msg.type)) { url = msg.url; documentId++; }
  if (msg.type === 'run') result = device.transient.shift() ?? { result: {url, documentId, loaded: true, text: 'Local page'} };
  queueMicrotask(() => this.onmessage?.({data:JSON.stringify({id:msg.id,result})}));
}};
const open = ref(false), enabled = ref(false);
const app = createApp({render:()=>h(TooltipProvider,{},()=>h(IslandSidebar,{title:'Browser',open:true,overlay:false,onClose:()=>open.value=false,onBack:()=>open.value=false},()=>h(SessionBrowser,{session:'fixture',mobile:true,open:open.value,enabled:enabled.value})))});
app.provide(replyContextKey,{session:ref('fixture'),revision:ref(0),add:async(reference,image)=>{window.cropped={reference,bytes:image.size}}});
app.mount('#app');
let sequence = 0;
window.fixture = {events,sockets,open,enabled,app,ticket,device, command(args) {
  const id = ++sequence;
  return new Promise(resolve=>{replies.set(id,resolve);sockets.at(-1).receive({id,type:'command',args});});
}};
</script>`;

await browserFixture(html, async ({js, until, send}) => {
  await until('!!window.fixture','mounted');
  assert.equal(await js('fixture.sockets.length'),0);
  await js('fixture.enabled.value=true');
  await until('fixture.sockets.length===1 && !!fixture.sockets[0].onmessage','enabled session attaches without opening sidebar');
  assert.equal(await js('fixture.events.some(e=>e.type==="start")'),false);
  const result = await js('fixture.command({action:"open",url:"https://example.org/"})');
  assert.equal(result.result.url,'https://example.org/');
  assert.equal(await js('fixture.events.some(e=>e.type==="bounds" && e.width>0)'),false, 'hidden guest has no visible native surface');
  await js('fixture.open.value=true');
  await until('fixture.events.some(e=>e.type==="bounds" && e.width>0 && e.height>0)','visible native viewport');
  assert.ok(await js(`fixture.events.filter(e=>e.type==="bounds" && e.width>0).at(-1).radius > 0 &&
    fixture.events.filter(e=>e.type==="bounds" && e.width>0).at(-1).radius === parseFloat(getComputedStyle(document.querySelector(".surface")).borderTopLeftRadius)`));
  await js('document.querySelector(".browser-pane button[aria-haspopup=menu]").click()');
  await until('!!document.querySelector("[role=menu]") && fixture.events.filter(e=>e.type==="bounds").at(-1)?.width===0','menu clears native overlay');
  await js('document.querySelector("[role=menu]").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
  await until('!document.querySelector("[role=menu]") && fixture.events.filter(e=>e.type==="bounds").at(-1)?.width>0','same guest returns after menu dismissal');
  await js(`const el=document.createElement("div");el.id="test-overlay";el.setAttribute("role","alertdialog");
    el.style.cssText="position:fixed;inset:5%;z-index:3000";document.body.appendChild(el);`);
  await until('fixture.events.filter(e=>e.type==="bounds").at(-1)?.width===0','global dialog hides native guest');
  await js('document.querySelector("#test-overlay").remove()');
  await until('fixture.events.filter(e=>e.type==="bounds").at(-1)?.width>0','same native page resumes after global dialog');
  await js(`const tip=document.createElement('div');tip.id='moving-tip';tip.setAttribute('role','tooltip');
    tip.style.cssText='position:fixed;top:-200px;width:20px;height:20px;pointer-events:none;z-index:999';document.body.appendChild(tip);`);
  await js(`const box=document.querySelector('.surface').getBoundingClientRect();
    tip.style.top=(box.top+4)+'px';tip.style.left=(box.left+4)+'px';`);
  await until('fixture.events.filter(e=>e.type==="bounds").at(-1)?.width===0','moving pointer-transparent tooltip hides guest');
  await js(`document.querySelector('#moving-tip').remove();const scrim=document.createElement('div');scrim.className='modal-overlay';scrim.id='test-scrim';
    scrim.style.cssText='position:fixed;inset:0;z-index:900';document.body.appendChild(scrim);`);
  await until('fixture.events.filter(e=>e.type==="bounds").at(-1)?.width===0','detached backdrop covers guest');
  await js('document.querySelector("#test-scrim").remove()');
  await until('fixture.events.filter(e=>e.type==="bounds").at(-1)?.width>0','guest returns after backdrop');
  await js('fixture.open.value=false');
  await until('fixture.events.filter(e=>e.type==="bounds").at(-1)?.width===0','hidden native viewport');
  assert.equal((await js('fixture.command({action:"read"})')).result.text,'Local page');
  await js("fixture.device.transient=[{error:'new loading prose',error_code:'device.page_loading'},{error:'new navigation prose',error_code:'device.page_changed'}]");
  assert.equal((await js('fixture.command({action:"open",url:"https://other.example/"})')).result.url,'https://other.example/');
  await js("fixture.device.transient=[{error:'Page is loading',error_code:'device.unknown'}]");
  assert.ok((await js('fixture.command({action:"open",url:"https://other.example/"})')).error, 'identical prose for a different device error is not a transient state');
  assert.equal(await js('fixture.events.filter(e=>e.type==="start").length'),1);
  await js('fixture.open.value=true');
  await until('fixture.events.filter(e=>e.type==="bounds").at(-1)?.width>0','reopened native viewport');
  assert.equal(await js('document.querySelector(".bt-input").value'), 'https://other.example/');
  await js('document.querySelector(".page-quote").click()');
  await until('document.querySelector(".frozen-page img")?.naturalWidth===400 && fixture.events.filter(e=>e.type==="bounds").at(-1)?.width===0','reference mode freezes and hides native viewport');
  const point=await js('(()=>{const r=document.querySelector(".frozen-page").getBoundingClientRect();return {x:r.x+12,y:r.y+12}})()');
  await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,...point});
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',button:'left',buttons:1,x:point.x+45,y:point.y+35});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,x:point.x+45,y:point.y+35});
  await until('window.cropped?.bytes>0 && !document.querySelector(".frozen-page") && fixture.events.filter(e=>e.type==="bounds").at(-1)?.width>0','cropping adds the image and restores the guest');
  assert.equal(await js('cropped.reference.source'),'webpage');
  // The WS race is delivered to a browser socket by a structured error frame;
  // a matching English phrase in a different failure must not close the native page.
  await js(`fixture.sockets[0].receive({error:'already connected',error_code:'browser.unknown'})`);
  assert.equal(await js('fixture.events.filter(e=>e.type==="close").length'),0);
  await until('fixture.sockets.length===2 && !!fixture.sockets[1].onmessage', 'ordinary disconnect reconnects');
  await js(`fixture.sockets[1].receive(${JSON.stringify({...contract.ws.browser_occupied,error:'Reworded diagnostic'})})`);
  await until('fixture.events.filter(e=>e.type==="close").length===1', 'structured competition closes local page');
  await until('document.body.textContent.includes("另一台设备已连接此会话")', 'competition explanation is localized');
  await js('fixture.enabled.value=false');
  await until('!document.body.textContent.includes("另一台设备已连接此会话")','detach');
  await js('fixture.ticket.refusal="browser.client_already_connected"; fixture.enabled.value=true');
  await until('document.body.textContent.includes("另一台设备已连接此会话")', 'preflight code is visible before creating a socket');
  assert.equal(await js('fixture.sockets.length'),2);
  await js('fixture.app.unmount()');
  assert.equal(await js('fixture.sockets[0].readyState'),3);
  assert.equal(await js('fixture.events.filter(e=>e.type==="close").length'),1);
});
