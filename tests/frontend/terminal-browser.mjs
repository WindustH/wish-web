import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';
import contract from '../fixtures/error_contract/v1.json' with { type: 'json' };
const engine = process.env.WISH_ENGINE || 'xterm';
assert.ok(['xterm','restty','wraith'].includes(engine));
const html=String.raw`<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import IslandSidebar from '/src/ui/components/IslandSidebar.vue';
import {createApp,h,ref} from 'vue';import {TooltipProvider} from 'reka-ui';
import * as lifetime from '/src/features/sessions/terminalLifetime.ts';
import {pageActivityKey} from '/src/ui/composables/usePageActivity.ts';
import {i18n} from '/src/core/i18n/index.ts';
import SessionTasks from '/src/features/sessions/SessionTasks.vue';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';import {installShortcuts} from '/src/features/shell/shortcuts.ts';import {applyTokens} from '/src/ui/applyTokens.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';import '/src/styles/layout.css';
import {prefs} from '/src/core/state/prefsSlice.ts';
registerBrowserPlatform({namespace:'terminal-fixture',version:1});applyTokens();prefs.setTerminalEngine(${JSON.stringify(engine)});
let state=null,nextId=1,output='',socket;
const tickets=new Map(),encoder=new TextEncoder();
window.requests=[];window.inputs=[];window.interrupts=0;window.errors=[];window.busyJob=false;window.persistent=false;window.sockets=[];
function append(text){output+=text;socket?.flush()}
class FakeSocket extends EventTarget {
 static OPEN=1;static CLOSING=2;static CLOSED=3;
 readyState=0;bufferedAmount=0;pendingInput=0;peakInput=0;paused=false;
 constructor(url){
  super();
  const {pathname,searchParams}=new URL(url);
  const ticket=searchParams.get('ticket');
  if(pathname!=='/api/sessions/test/terminal/socket'||!tickets.has(ticket)||tickets.get(ticket)!==state?.id)throw Error('Invalid terminal ticket');
  tickets.delete(ticket);
  this.offset=this.ackOffset=Number(searchParams.get('offset'));
  if(!Number.isSafeInteger(this.offset)||this.offset<0)throw Error('Invalid terminal offset');
  sockets.push(this);socket=this;
  setTimeout(()=>{
   if(this.readyState===3)return;
   this.readyState=1;this.onopen?.();
   // This suffix arrived after the ticket's replay cursor, but shares its output frame.
   output+=window.liveAfterOpen||'';
   window.liveAfterOpen='';
   this.flush();
  },10);
 }
 frame(message){this.onmessage?.({data:JSON.stringify(message)});}
 flush(){
  if(this.readyState!==1||(this.paused&&state.running))return;
  const bytes=this.paused?new Uint8Array():encoder.encode(output).subarray(this.offset);
  if(!bytes.length&&state.running)return;
  this.offset+=bytes.length;
  this.frame({type:'output',output:{terminal:{...state,busy:busyJob},data:btoa(String.fromCharCode(...bytes)),next_offset:this.offset,reset:false,eof:!state.running}});
  if(!state.running)this.close();
 }
 send(value){
  if(typeof value==='string'){
   const m=JSON.parse(value);requests.push(m);
   if(m.type==='ping')this.frame({type:'pong',time:m.time});
   if(m.type==='resize'){state.cols=m.cols;state.rows=m.rows;}
   if(m.type==='ack')this.ackOffset=m.offset;
   if(m.type==='pause'){this.paused=m.paused;if(!this.paused)this.flush();}
   return;
  }
  this.peakInput=Math.max(this.peakInput,++this.pendingInput);
  const text=new TextDecoder().decode(value);inputs.push(text);
  if(text==='\x04'){state.running=false;state.exit_code=1;this.flush();}else append(text);
  setTimeout(()=>{this.pendingInput--;if(this.readyState===1)this.frame({type:'input_ack',bytes:value.byteLength});},10);
 }
 close(){
  if(this.readyState===3)return;
  this.readyState=3;
  setTimeout(()=>{const event=new Event('close');this.onclose?.(event);this.dispatchEvent(event);},0);
 }
}
window.WebSocket=FakeSocket;
const nativeFetch=window.fetch.bind(window);
window.fetch=async(input,opts={})=>{
 const url=new URL(input instanceof Request?input.url:String(input),location.href);
 if (!url.pathname.startsWith('/api/')) return nativeFetch(input,opts);
 const body=JSON.parse(opts.body||'{}');requests.push(body);
 if(url.pathname==='/api/sessions/test/tasks'&&opts.method==='GET')return Response.json({running:0,total:1,matched:1,matched_running:0,revision:'1',tasks:[{task_id:'bg1',command:'python render.py',started_at:1,background:true,process:{status:'exited',exit_code:0,term_signal:null,error:null}}]});
 const notFound=()=>Response.json({error:{code:'not_found',message:'Terminal not found',details:null}},{status:404});
 if(url.pathname==='/api/sessions/test/terminal/connect'&&opts.method==='POST'){
  if(!state?.running||body.id!==state.id)return notFound();
  const ticket='scoped-'+requests.length;
  tickets.set(ticket,state.id);
  return Response.json({ticket,pause_output:true,replay_until:encoder.encode(output).length});
 }
 if(url.pathname!=='/api/sessions/test/terminal'||opts.method!=='POST')return notFound();
 const settings={shell:'',persistence:persistent?'tmux':'none',font_size:14,colors:{}};
 if(body.action==='state')return Response.json({terminal:state,settings});
 if(body.action==='start'){await new Promise(r=>setTimeout(r,100));if(!state?.running){state={id:'pty'+nextId++,running:true,exit_code:null,error:null,cwd:'/home/example/repo/wish',cols:body.cols,rows:body.rows,persistent,busy:false};output='\x1b[32mWish terminal\x1b[0m\r\n用户交互终端 — UTF-8\r\n$ ';}return Response.json({terminal:state,settings});}
 if(body.action==='leave'){
  if(!state||body.id!==state.id)return notFound();
  const confirmation_required=state.running&&busyJob&&!state.persistent&&!body.force;
  if(!confirmation_required){state.running=false;socket?.flush();}
  return Response.json({terminal:state,confirmation_required,settings});
 }
 return notFound();
};
installShortcuts({interruptReply:()=>interrupts++,quickSwitchSessions(){},openNewSession(){},openSettings(){},focusSessionSearch:async()=>{},focusChatSearch:async()=>{},canSearchChat:()=>true,sidebarToggle:()=>null});
// The sidebar host supplies the active panel.
const open=ref(true),mobile=ref(false),mounted=ref(true),activity=ref(true),commandTab=ref('background');
const app=createApp({render:()=>h(TooltipProvider,{},()=>h('main',{style:'display:flex;height:100dvh;width:100vw'},mounted.value?[h(IslandSidebar,{title:'Terminal',open:open.value,overlay:mobile.value,onClose:()=>open.value=false,onBack:()=>open.value=false},()=>h(SessionTasks,{session:'test',open:open.value,mobile:mobile.value,commandTab:commandTab.value,onNavigate:tab=>commandTab.value=tab,onClose:()=>open.value=false}))]:[]))});
app.provide(pageActivityKey,activity);app.config.errorHandler=e=>errors.push(String(e));app.mount('#app');window.fixture={commandTab,open,mobile,mounted,append,activity,i18n,lifetime,get state(){return state},get socket(){return socket},detach(){state.running=false;state.exit_code=0;socket.flush();}};
</script></body></html>`;
await browserFixture(html,async({js,send,until,click,exceptions})=>{
 // Test the terminal through the same commandTab input the tab host supplies.
 const selectView = tab => js(`fixture.commandTab.value=${JSON.stringify(tab)}`);
 await until('document.querySelector(".task-open")?.textContent.includes("python render.py")','defaults to background tasks tab');
 assert.equal(await js('requests.some(r=>r.action==="start")'),false,'terminal does not auto-start while on default background tab');
 await selectView('terminal');
 await until('requests.some(r=>r.action==="start")','pending shell creation');
 await js('fixture.activity.value=false');
 await js('fixture.activity.value=true');
 await until(`document.querySelector('.terminal-host')?.dataset.engine===${JSON.stringify(engine)} && requests.some(r=>r.type==="ack")`,'selected emulator ready');
 const escape = async () => {
   for (const type of ['keyDown','keyUp'])
     await send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
 };
 const terminalEscape = async () => {
   const before=await js('inputs.filter(s=>s==="\\x1b").length');
   await until(`document.querySelector('.terminal-host')?.dataset.engine===${JSON.stringify(engine)} && fixture.socket?.readyState===1`,'terminal connected');
   await click('.terminal-host');
   await until('!!document.activeElement.closest(".terminal-host")','emulator owns keyboard focus');
   await escape();
   assert.equal(await js('fixture.open.value'),true,'Escape in terminal leaves sidebar open');
   await until(`inputs.filter(s=>s==="\\x1b").length === ${before+1}`,'Escape sent to PTY once');
 };
 const initialFocus=await js('!!document.activeElement.closest(".terminal-host")');
 await terminalEscape();
 if (engine !== 'xterm') {
   await js('fixture.mobile.value=true');
   await until('!!document.querySelector(".island-sheet")','mobile terminal sheet');
   await terminalEscape();
   await js('document.querySelector(".island-close").focus()');
   await escape();
   await until('!fixture.open.value','Escape outside terminal closes sheet');
   console.log(engine+' terminal Escape passed');
   return;
 }
 await until('document.querySelector(".xterm-rows")?.textContent.includes("Wish terminal")','automatic shell after hiding during startup');
 assert.equal(await js('requests.filter(r=>r.action==="start").length'),1);
 assert.equal(await js('!!document.querySelector(".terminal-toolbar")'),false,'no manual start/stop toolbar');
 assert.equal(initialFocus,false,'async startup does not steal focus');
 await click('.xterm-screen');
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'p',code:'KeyP',windowsVirtualKeyCode:80,modifiers:2});
 await send('Input.dispatchKeyEvent',{type:'keyUp',key:'p',code:'KeyP',windowsVirtualKeyCode:80,modifiers:2});
 await until('inputs.includes("\\x10")','Ctrl+P directly reaches PTY');
 assert.equal(await js('interrupts'),0);
 await js('fixture.append("\\x1b[5n".repeat(12))');
 await until('inputs.filter(text => text === "\\x1b[0n").length === 12', 'every terminal probe receives a reply');
 assert.ok(await js('fixture.socket.peakInput <= 4'), 'short replies respect the server input frame limit');
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'d',code:'KeyD',windowsVirtualKeyCode:68,modifiers:2});
 await send('Input.dispatchKeyEvent',{type:'keyUp',key:'d',code:'KeyD',windowsVirtualKeyCode:68,modifiers:2});
 await until('requests.filter(r=>r.action==="start").length===2','Ctrl+D restarts shell');
 assert.equal(await js('!!document.querySelector(".terminal-connection")'),false,'no status/path bar');
 await js('fixture.activity.value=false');
 await new Promise(r=>setTimeout(r,100));
 assert.equal(await js('fixture.state.running && fixture.socket.readyState===1'),true,'overlay keeps transport alive');
 await js('fixture.activity.value=true');
 await js('window.busyJob=true');await selectView('background');
 await until('document.querySelector(".task-open")?.textContent.includes("python render.py")','background tab');
 await until('fixture.socket.paused','hidden view pauses output transport');
 assert.equal(await js('!!document.querySelector(".modal-card[role=dialog]")'),false,'no close confirmation during navigation');
 assert.equal(await js('requests.some(r=>r.action==="leave")'),false);
 const pausedOffset=await js('fixture.socket.offset');
 await js('fixture.append("BACKGROUND_OUTPUT\\r\\n")');
 assert.equal(await js('fixture.socket.offset'),pausedOffset,'paused socket retains its cursor while output accumulates');
 await js('fixture.append("\\x1b[6n");fixture.mounted.value=false');
 await new Promise(r=>setTimeout(r,100));
 assert.equal(await js('fixture.state.running && fixture.socket.readyState===1'),true,'PTY survives component eviction');
 const connections=await js('sockets.length');
 await js('fixture.socket.close()');
 await until(`sockets.length>${connections} && fixture.socket.readyState===1`,'hidden transport reconnects');
 const inputCount=await js('inputs.length');
 await js('window.liveAfterOpen="\\x1b[5n";fixture.mounted.value=true');
 await selectView('terminal');
 await until('document.querySelector(".xterm-rows")?.textContent.includes("BACKGROUND_OUTPUT")','return replays hidden output');
 assert.equal(await js('requests.filter(r=>r.action==="start").length'),2,'same shell survives tab/route/cache changes');
 await until(`fixture.socket.ackOffset > ${pausedOffset}`,'return acknowledges accumulated output');
 await until(`inputs.length > ${inputCount}`,'live query in mixed replay frame receives a reply');
 assert.deepEqual(await js(`inputs.slice(${inputCount})`),['\x1b[0n'],'historical query suppressed while live suffix answers');
 await js('window.busyJob=false');
 await send('Emulation.setDeviceMetricsOverride',{width:850,height:680,deviceScaleFactor:1,mobile:false});
 await until('requests.some(r=>r.type==="resize")','resize over same socket');
 await writeScreenshot(send,'terminal-desktop.png');
 await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
 await send('Emulation.setDeviceMetricsOverride',{width:1024,height:768,deviceScaleFactor:1,mobile:false});
 await until('matchMedia("(pointer: coarse)").matches && !!document.querySelector(".terminal-keys")','landscape tablet gets terminal keys without phone layout');

 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await js('fixture.mobile.value=true');await until('!!document.querySelector(".terminal-keys")','mobile keys');
 await new Promise(resolve=>setTimeout(resolve,300));
 await terminalEscape();
 await js('[...document.querySelectorAll(".terminal-keys button")].find(b=>b.textContent==="Ctrl+C").click()');
 await until('inputs.includes("\\x03")','mobile Ctrl+C');
 assert.ok(await js('document.querySelector(".terminal-host").clientHeight>400'),'mobile terminal space');
 assert.ok(await js('document.querySelector(".island-heading").scrollWidth<=document.querySelector(".island-heading").clientWidth+1'),'heading fits mobile width');
 await writeScreenshot(send,'terminal-mobile.png');
 await js('fixture.i18n.setLocale("en")');
 await send('Emulation.setDeviceMetricsOverride',{width:320,height:844,deviceScaleFactor:1,mobile:true});
 await new Promise(r=>setTimeout(r,200));
 const point=await js('(()=>{const r=document.querySelector(".terminal-stage").getBoundingClientRect();return{x:r.left+30,y:r.top+60}})()');
 await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
 await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x,y:point.y+160}]});
 await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 assert.equal(await js('fixture.open.value'),true,'terminal gestures do not close sheet');
 await js(`fixture.socket.onmessage({data:JSON.stringify(${JSON.stringify({...contract.ws.terminal_invalid_size,message:'A reworded diagnostic'})})})`);
 await until('document.querySelector("[role=alert].terminal-message")?.textContent.includes("Use a terminal size")','typed terminal socket error');
 assert.equal(await js('fixture.socket.readyState'),3,'error frame closed socket');
 await js('window.dispatchEvent(new PageTransitionEvent("pagehide"))');
 await until('requests.some(r=>r.action==="leave"&&r.force)','document exit closes ordinary terminal');
 assert.equal(await js('fixture.state.running'),false);
 await js('window.persistent=true;window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}))');
 await until('fixture.state.running && fixture.state.persistent','restored page reconnects persistent terminal');
 await until('fixture.socket.readyState===1','persistent connection open');
 const starts=await js('requests.filter(r=>r.action==="start").length');
 await js('fixture.detach()');
 await new Promise(r=>setTimeout(r,400));
 assert.equal(await js('requests.filter(r=>r.action==="start").length'),starts,'persistent detach stays detached');
 await js('document.querySelector(".terminal-message button").click()');
 await until('fixture.state.running && fixture.socket.readyState===1','explicit reconnect after detach');
 await js('window.dispatchEvent(new PageTransitionEvent("pagehide"))');
 await until('requests.filter(r=>r.action==="leave"&&r.force).length===2','document exit detaches persistent client');
 await js('fixture.mounted.value=false');
 await js(`(()=>{
   window.dispatchEvent(new PageTransitionEvent('pageshow'));
   window.parkedSockets=[];
   for(const [session,id] of [['first','pty-a'],['second','pty-b']]) {
     const state={...fixture.state,id,running:true};
     const socket={readyState:1,send(){},close(){this.readyState=3;}};
     parkedSockets.push(socket);
     fixture.lifetime.parkTerminal(session,state,socket,0);
   }
 })()`);
 assert.equal(await js('parkedSockets.every(s=>s.readyState===1)'),true,'multiple session transports remain open');
 await js(`(()=>{const state={...fixture.state,id:'pty-a',running:true};fixture.lifetime.claimTerminal('first','pty-a',parkedSockets[0]);fixture.lifetime.parkTerminal('first',state,undefined,0);})()`);
 assert.equal(await js('parkedSockets[0].readyState'),1,'late Start does not close foreground socket');

 await js('window.dispatchEvent(new PageTransitionEvent("pagehide"))');
 assert.deepEqual(await js('requests.filter(r=>r.action==="leave").slice(-2).map(r=>r.id)'),['pty-a','pty-b'],'document exit releases every session owner');
 assert.equal(await js('parkedSockets.every(s=>s.readyState===3)'),true);
 await js('fixture.lifetime.rememberTerminal("late",{...fixture.state,id:"late-created",running:true})');
 assert.equal(await js('requests.filter(r=>r.action==="leave").at(-1).id'),'late-created','start completed after pagehide is released');
 assert.deepEqual(await js('errors'),[]);assert.deepEqual(exceptions,[]);
 console.log('Terminal auto-start, Ctrl-D restart, direct socket input, document-owned lifetime, persistent reconnect, inline tabs and mobile layout passed');
}, {
 // Prebundle the lazy terminal engines so opening the tab cannot reload the fixture.
 plugins: [{name:'terminal-fixture-engines', config:()=>({optimizeDeps:{include:['restty','wraithterm']}})}],
});
