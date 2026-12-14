import { browserSession } from './browserFixture.mjs';
// Isolated real-browser transcript regression. Uses synthetic history, never a live backend.
// Run: node tests/run.mjs browser chat-browser-regression.mjs (CHROME may override the executable).
import assert from 'node:assert/strict';
import { createFixtureServer as createServer } from './browserFixture.mjs';
import vue from '@vitejs/plugin-vue';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="app"></div><script type="module">
import { createApp, h, ref, provide } from 'vue';
import { TooltipProvider } from 'reka-ui';
import InfoPane from '/src/features/sessions/InfoPane.vue';
import ToolExecutionRow from '/src/domain/settings/ToolExecutionRow.vue';
import PickerDialog from '/src/domain/providers/PickerDialog.vue';
import Modal from '/src/ui/components/Modal.vue';
import VirtualImageGrid from '/src/domain/chat/entries/VirtualImageGrid.vue';
import VirtualRows from '/src/ui/components/VirtualRows.vue';
import { createRouter, createMemoryHistory } from 'vue-router';
import ChatLog from '/src/features/sessions/ChatLog.vue';
import { chat } from '/src/core/state/chatSlice.ts';
import { sync } from '/src/core/state/syncSlice.ts';
import { cfg } from '/src/core/config.ts';
import { installConnectionLifecycle } from '/src/features/connection/connectionLifecycle.ts';
import ToastHost from '/src/ui/components/ToastHost.vue';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import { pageActivityKey } from '/src/ui/composables/usePageActivity.ts';
import { createBackLayers, setBackLayers } from '/src/ui/backLayers.ts';
import { applyTokens } from '/src/ui/applyTokens.ts';
import '/src/styles/tokens.css'; import '/src/styles/base.css'; import '/src/styles/layout.css';
import '/src/styles/components.css'; import '/src/styles/features.css';
window.fixtureErrors=[]; window.addEventListener('error',event=>window.fixtureErrors.push(event.message));
registerBrowserPlatform({ namespace: 'wish-webui', version: 1 }); applyTokens(); setBackLayers(createBackLayers(window));
chat.sessionId.value='fixture'; chat.loadingInitial.value=false;
chat.entries.value=Array.from({length:2000},(_,i)=>({seq:i+1,id:i+1,created_at:0,kind:i%2?'assistant_message':'user_message',payload:{content:[{type:'text',text:'Message '+(i+1)+' — '+ '长会话滚动与手势验证。'.repeat(30)}]}}));
chat.entries.value=chat.entries.value.map((entry,i)=>i>=500&&i<1500?{...entry,kind:'assistant_message',payload:{content:[{type:'tool_call',id:'call-'+i,name:'shell_edit',arguments:{command:'echo '+i}}]}}:entry);
const active=ref(true), mobile=ref(true), session=ref('fixture'), dialog=ref('');
const realFetch=window.fetch.bind(window);
window.fetch=async (input,options)=>{
 const url=String(input);
 let value;
 const parsed=new URL(url,location.href);
 const link=window.connectionFixture;
 if(link && parsed.pathname.endsWith('/version'))return Response.json({name:'wish',api_contract:5});
 if(link && parsed.pathname.endsWith('/events')) {
  link.attempts++;
  if(link.status) return new Response(null,{status:link.status});
  return new Response(new ReadableStream({
   start(controller) {
    link.streams.push(controller);
    options.signal.addEventListener('abort',()=>{try{controller.error(options.signal.reason)}catch{}},{once:true});
   },
  }),{headers:{'Content-Type':'text/event-stream'}});
 }
 if(link && parsed.pathname.includes('/sessions/reconnect-test')) {
  if(parsed.pathname.endsWith('/image')) {
   return new Promise(resolve=>link.finishImage=()=>resolve(new Response(window.testPhoto,{headers:{'Content-Type':'image/svg+xml'}})));
  }
  if(parsed.pathname.endsWith('/blobs')) {
   return Response.json({id:'a'.repeat(64),byte_count:window.testPhoto.length,mime_type:'image/svg+xml'});
  }
  if(parsed.pathname.endsWith('/input')) {
   link.request=JSON.parse(options.body);
   link.inputAttempts=(link.inputAttempts ?? 0)+1;
   return new Promise(resolve=>link.finishInput=()=>resolve(Response.json({title:'Gateway unavailable'},{status:502})));
  }
  const data=parsed.pathname.endsWith('/reconnect-test')
   ?{session:{id:'reconnect-test',revision:1},status:{phase:'Idle',config:{model:'test'},queue_head:0}}
   :{items:[],has_more:false};
  return new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});
 }
 const generations=[{id:0,status:'Sealed',config:{model:'old'},compaction_cursor:0,source:null},{id:1,status:'Standby',config:{model:'new'},compaction_cursor:0,source:[2,10]},{id:2,status:'Active',config:{model:'new'},compaction_cursor:3,source:null}];
 if(parsed.pathname.endsWith('/generations')) value={items:generations,next:null};
 else if(parsed.pathname.endsWith('/structure')) {
  if(window.generationDelay) await new Promise(resolve=>setTimeout(resolve,window.generationDelay));
  const seg=parsed.pathname.split('/').at(-2); const generation=seg==='active'?generations.find(g=>g.status==='Active'):generations[Number(seg)];
  const start=Number(parsed.searchParams.get('start')||0),kind=parsed.searchParams.get('kind'),kinds=(parsed.searchParams.get('kinds')||'').split(',').filter(Boolean),origin=parsed.searchParams.get('origin');
  const reversed=parsed.searchParams.get('order')==='desc';
  (window.generationReads??=[]).push([kind,start,reversed]);
  const all=Array.from({length:45},(_,i)=>({position:i,entry:{id:i+100,origin:i%2?'Input':'Model',recorded_at:0,model_call_id:null,message:{[i%2?'User':'Assistant']:{content:[{Text:{text:'# raw **text** generation '+generation.id+' item '+i}}]}}}}));
  if(window.toolResultFixture) {
   all[0].entry={id:100,origin:'Tool',recorded_at:0,model_call_id:7,message:{ToolResult:{name:'shell',call_id:'call-result',content:{status:'success',output:{text:'Complete execution output',exit_code:0},model_text:'Condensed model result'}}}};
   all[1].entry={id:101,origin:'Model',recorded_at:0,model_call_id:7,message:{ToolUse:{name:'shell',call_id:'call-other',arguments:{command:'printf important'}}}};
   all[2].entry={id:102,origin:'Tool',recorded_at:0,model_call_id:7,message:{ToolResult:{name:'shell',call_id:'call-other',content:{status:'success',output:{text:'Hidden execution data'},model_text:''}}}};
   all[3].entry={id:103,origin:'Tool',recorded_at:0,model_call_id:7,message:{ToolResult:{name:'shell',call_id:'call-failed',content:{status:'success',output:{process:{exit_code:7},text:'Internal log'},model_value:{status:'success',output:{execution_id:'opaque-id',text:'Useful output on the next line\\nSecond line'}}}}}};
  }
  const matching=all.filter(row=>(reversed ? !start || row.position<start : row.position>=start)&&(!kind||Object.keys(row.entry.message)[0]===kind)&&(!kinds.length||kinds.includes(Object.keys(row.entry.message)[0]))&&(!origin||row.entry.origin===origin));
  if(reversed) matching.reverse();
  const shown=matching.slice(0,20);
  const last=shown.at(-1)?.position;
  const next=matching.length>20 ? last+(reversed?0:1) : null;
  value={generation,count:45,start,next,positions:shown.map(row=>row.position),items:shown.map(row=>row.entry)};
 }
 else return realFetch(input,options);
 return new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});
};
const executionMode=ref('Parallel');
const choices=Array.from({length:500},(_,i)=>({key:String(i),title:'Provider '+i,description:'Search provider or subscription'}));
createApp({setup(){provide(pageActivityKey,active);return()=>h(TooltipProvider, {}, {default:()=>h('main',{style:{height:'100vh',display:active.value?'flex':'none'}},[h('div',{style:'display:flex;flex:1;min-width:0;min-height:0'},[h(ChatLog,{sessionId:session.value,mobile:mobile.value})]),h(ToastHost),
 dialog.value==='generation'?h(InfoPane,{sidebar:true,initialSection:'context',onClose:()=>dialog.value=''}):null,
 dialog.value==='execution'?h(Modal,{open:true,title:'工具执行方式',onClose:()=>dialog.value=''}, {default:()=>h(ToolExecutionRow,{modelValue:executionMode.value,'onUpdate:modelValue':value=>executionMode.value=value})}):null,
 dialog.value==='picker'?h(PickerDialog,{title:'添加搜索提供商',items:choices,placeholder:'搜索服务或订阅…',onClose:()=>dialog.value=''}, {'footer-start':()=>h('button',{class:'btn'},'自定义提供商')}):null,
 dialog.value==='album'?h(Modal,{open:true,title:'500 张图片',bodyScroll:'content',contentClass:'image-album-window',onClose:()=>dialog.value=''}, {default:()=>h('div',{class:'album-thumbnails modal-scroll-region'},[h(VirtualImageGrid,{count:500},{default:({start,limit})=>Array.from({length:limit-start},(_,i)=>h('div',{style:{aspectRatio:'4/3',background:'#888'}},'Image '+(start+i)))})])}):null,
 dialog.value==='activity'?h(Modal,{open:true,title:'1000 项活动',bodyScroll:'content',sheet:mobile.value,onClose:()=>dialog.value=''}, {default:()=>h(VirtualRows,{count:1000,class:'modal-scroll-region'}, {default:({index})=>h('div',{},'Activity '+index)})}):null
])});}}).use(createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:{render:()=>null}}]})).mount('#app');
window.fixture={chat,active,mobile,session,dialog,executionMode,sync,startConnectionTest(){
 cfg.sse.reconnectBaseMs=50;cfg.sse.reconnectMaxMs=200;
 const link=window.connectionFixture={attempts:0,status:0,hidden:false,streams:[],
  show(visible){this.hidden=!visible;document.dispatchEvent(new Event('visibilitychange'));},
  fail(status){this.status=status;for(const connection of this.streams.splice(0)){try{connection.error(new TypeError('Failed to fetch'))}catch{}}},
 };
 Object.defineProperty(document,'hidden',{configurable:true,get:()=>link.hidden});
 link.lifecycle=installConnectionLifecycle();
 session.value='reconnect-test';
}};
</script></body></html>`;
const server = await createServer({ configFile: false, define:{__BUILD_ID__:JSON.stringify('chat-test')}, root: process.cwd(), plugins: [vue(), {
  name: 'chat-regression', resolveId(id){if(id==='virtual:pwa-register')return id;},load(id){if(id==='virtual:pwa-register')return 'export const registerSW=()=>()=>{}';}, configureServer(server) { server.middlewares.use('/__chat_regression', async (_, res) => {
    res.setHeader('content-type', 'text/html'); res.end(await server.transformIndexHtml('/__chat_regression', html));
  }); },
}], server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { entries: ['src/features/sessions/ChatLog.vue'], include: ['vue', '@mdit/plugin-tex', '@tanstack/vue-virtual', 'dompurify', 'markdown-it', 'motion-v', 'reka-ui', 'temml', 'vue-router'] } });
await browserSession(server, async ({ port, send, js, until, click, exceptions }) => {
  await send('Runtime.enable');await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/__chat_regression`});
  await until('!!window.fixture && !!document.querySelector(".chat-virtual-row")','transcript mounted');
  await sleep(700);
  const geometry=()=>js(`(()=>{const e=document.querySelector('.chatlog');return{top:e.scrollTop,height:e.scrollHeight,viewport:e.clientHeight,rows:document.querySelectorAll('.chat-virtual-row').length}})()`);
  let before=await geometry();assert.ok(before.height>before.viewport);assert.ok(before.rows<60,'transcript must stay virtualized');
  // Actual touch input travels through browser pointer handling and CSS touch-action.
  await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:80,y:300}]});
  for(let x=90;x<=145;x+=5){await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:300}]});await sleep(17);}
  await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await sleep(250);
  const transform=await js(`getComputedStyle(document.querySelector('.chatlog-content')).transform`);
  assert.match(transform, /44/, 'right swipe opens the rail');
  await js('fixture.active.value=false');await sleep(100);await js('fixture.active.value=true');await sleep(300);
  await until('document.querySelectorAll(".chat-virtual-row").length>0','reactivation restores rows without new messages');
  const beforeWheel=await geometry();
  await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:200,y:300,deltaX:0,deltaY:-500});await sleep(350);
  const after=await geometry();assert.ok(after.top<beforeWheel.top-100,'wheel escapes the tail after reactivation');
  await js(`fixture.chat.stream.value={...fixture.chat.stream.value,active:true,text:'New live output'};`);
  await sleep(200);
  const afterStream=await geometry();assert.ok(afterStream.top<afterStream.height-afterStream.viewport-100,'new output respects browsing history');
  // Resize repeatedly across the mobile/desktop boundary; no empty range or runaway DOM.
  for(const width of [700,1000,600,390]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<700});
    await js(`fixture.mobile.value=${width<700}`);await sleep(150);
    const g=await geometry();assert.ok(g.rows>0&&g.rows<80,'resizing retains a bounded visible range');
  }
  // Distant pages start outside the native document. Locate across the
  // cold gap, return to the live tail, then reveal the activity-heavy page.
  const locate=async seq=>{
    await js(`fixture.chat.pendingSeq.value=${seq}`);
    await until(`(()=>{const node=document.querySelector('.entry-anchor[data-seq="${seq}"]');if(!node)return false;
      const box=node.getBoundingClientRect(),view=document.querySelector('.chatlog').getBoundingClientRect();
      return fixture.chat.pendingSeq.value==null&&box.top<view.bottom&&box.bottom>view.top;})()`, 'locate '+seq);
    await sleep(100);
    assert.ok((await geometry()).rows<80,'cold jump keeps the mounted document bounded');
  };
  await locate(100);
  await js(`document.querySelector('.jump-latest').click()`);
  await until(`document.querySelector('.live-text') && document.querySelector('.chatlog').dataset.following==='true'`, 'return to the streaming tail');
  await sleep(500);
  await locate(1505);
  // Desktop pointer tests must enter the mouse branch before measuring the rail.
  await send('Emulation.setTouchEmulationEnabled',{enabled:false});
  const railGaps=[];
  for(const width of [1000,1200,1600]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:false});
    await js('fixture.mobile.value=false');await sleep(200);
    const g=await js(`(()=>{const words=document.querySelector('.chatlog-inner').getBoundingClientRect();const node=document.querySelector('.history-rail-node').getBoundingClientRect();return {gap:words.left-node.right,left:node.left,words:words.width};})()`);
    assert.ok(g.left>=0&&g.gap>=15,'desktop rail stays visible and clear of messages');
    railGaps.push(g.gap);
  }
  assert.ok(railGaps[2]>railGaps[0]+20,'wide desktop gives the rail more breathing room');
  await until(`navigator.maxTouchPoints === 0 && !matchMedia('(any-pointer: coarse)').matches &&
    !document.querySelector('.chatlog-wrap').matches('.rail-touch-lane, .rail-drawer')`, 'floating mouse rail');
  const railX=await js(`document.querySelector('.rail-clip').getBoundingClientRect().left+12`);
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:railX,y:300});
  await until(`document.querySelector('.rail-clip').style.getPropertyValue('--rail-proximity')==='1'`,'near rail fully visible');
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:railX,y:650});await sleep(120);
  assert.equal(await js(`document.querySelector('.rail-clip').style.getPropertyValue('--rail-proximity')`),'1','vertical movement keeps the rail equally visible');
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:railX+125,y:300});await sleep(120);
  const partial=await js(`Number(document.querySelector('.rail-clip').style.getPropertyValue('--rail-proximity'))`);
  assert.ok(partial>0&&partial<1,'horizontal distance fades gradually');
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:railX+300,y:300});
  await until(`document.querySelector('.rail-clip').style.getPropertyValue('--rail-proximity')==='0'`,'far from rail hidden');
  // A crowded desktop keeps the reveal arrow on the rail's horizontal axis, following only Y.
  await js(`document.querySelector('main').style.cssText+=';width:580px;margin-left:80px'`);
  await until(`!!document.querySelector('.rail-drawer-toggle')`,'crowded desktop rail drawer');
  const arrowBox=()=>js(`(()=>{const r=document.querySelector('.rail-drawer-toggle').getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}})()`);
  const arrow=await arrowBox();
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:arrow.x,y:330});
  await until(`document.querySelector('.rail-drawer-toggle').style.getPropertyValue('--rail-proximity')==='1'`,'arrow reveals nearby');
  assert.ok(Math.abs((await arrowBox()).y-330)<2,'arrow follows vertical pointer');
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:arrow.x+100,y:570});await sleep(120);
  assert.ok(Math.abs((await arrowBox()).x-arrow.x)<2,'arrow does not follow horizontal pointer');
  assert.ok(Math.abs((await arrowBox()).y-570)<2);
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:arrow.x,y:570});await sleep(120);
  assert.equal(await js(`getComputedStyle(document.querySelector('.rail-drawer-toggle')).backgroundColor`),'rgba(0, 0, 0, 0)','hover keeps background clear');
  await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,x:arrow.x,y:570});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,x:arrow.x,y:570});await sleep(250);
  const openRailX=await js(`document.querySelector('.rail-clip').getBoundingClientRect().left+12`);
  assert.ok(Math.abs(openRailX-(await arrowBox()).x)<2,'arrow and expanded rail share the same horizontal position: '+JSON.stringify(await js(`(()=>{const wrap=document.querySelector('.chatlog-wrap'),line=document.querySelector('.rail-clip'),arrow=document.querySelector('.rail-drawer-toggle'),content=document.querySelector('.chatlog-content');return{wrap:wrap.getBoundingClientRect().toJSON(),line:line.getBoundingClientRect().toJSON(),arrow:arrow.getBoundingClientRect().toJSON(),transform:getComputedStyle(content).transform,expanded:arrow.getAttribute('aria-expanded'),cls:wrap.className}})()`)));
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:arrow.x+300,y:400});
  await until(`document.querySelector('.rail-drawer-toggle').style.getPropertyValue('--rail-proximity')==='0'`,'far arrow hidden');
  await js(`document.querySelector('main').style.width='';document.querySelector('main').style.marginLeft=''`);
  await until(`!document.querySelector('.rail-drawer-toggle')`,'wide rail restored');
  console.log('Transcript rail: touch drawer, responsive layout, hover fading, vertically tracked arrow and horizontal alignment passed');
  assert.deepEqual(await js('window.fixtureErrors'),[],'no document or observer errors');
  if (!process.env.WISH_RAIL_ONLY) {
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  const textHits=await js(`(async()=>{
    const {glyphAt,selectionCovers}=await import('/src/ui/textAtPoint.ts');
    const el=document.createElement('div');
    el.style.cssText='position:fixed;left:100px;top:100px;width:240px;font:16px/48px monospace;white-space:pre;z-index:9999';
    el.textContent='first selected line\\nsecond selected line';
    document.body.append(el);
    const range=document.createRange();range.selectNodeContents(el.firstChild);
    const rects=[...range.getClientRects()].filter(r=>r.width>1);
    const x=rects[0].left+20,y=(rects[0].bottom+rects[1].top)/2;
    const result={gap:y>rects[0].bottom&&y<rects[1].top,selected:selectionCovers(range,x,y),glyph:!!glyphAt(x,y,el),blank:selectionCovers(range,rects[0].right+40,y)};
    el.remove();return result;
  })()`);
  assert.deepEqual(textHits,{gap:true,selected:true,glyph:true,blank:false},'line leading belongs to text, outer whitespace does not');
  const selectedGap=await js(`(()=>{
    for(const p of document.querySelectorAll('.message-context .markdown p')){
      const range=document.createRange();range.selectNodeContents(p);
      const rects=[...range.getClientRects()].filter(r=>r.width>1);
      for(let i=1;i<rects.length;i++){
        const a=rects[i-1],b=rects[i],y=(a.bottom+b.top)/2,x=Math.max(a.left,b.left)+10;
        if(b.top>a.bottom&&y>100&&y<700&&x<Math.min(a.right,b.right)){
          const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
          p.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'mouse',isPrimary:true,button:2,clientX:x,clientY:y}));
          p.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2,clientX:x,clientY:y}));
          return true;
        }
      }
    }return false;
  })()`);
  assert.ok(selectedGap,'selected wrapped paragraph has a visible interline gap');
  await until(`!!document.querySelector('.menu-pop .menu-item-label')`,'selection context menu');
  assert.equal(await js(`document.querySelector('.menu-pop .menu-item-label').textContent`),'复制','interline right click acts on selection, not whole message');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await js('getSelection().removeAllRanges()');await sleep(200);
  const dialogs=[];
  for(const kind of ['picker','activity','album']){
    await js(`fixture.dialog.value='${kind}'`);
    for(const [width,height] of [[390,844],[390,380],[1100,400]]){
      await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<900});
      await js(`fixture.mobile.value=${width<900}`);await sleep(100);
      await until(`!!document.querySelector('.modal-card') && document.querySelector('.modal-card').getAnimations().every(a=>a.playState!=='running')`,'dialog animation settled');
      const layout=await js(`(()=>{const body=document.querySelector('.modal-body'),list=document.querySelector('${kind==='picker'?'.picker-list':'.virtual-rows'}');return {outer:body.scrollHeight-body.clientHeight,inner:list.scrollHeight-list.clientHeight,height:list.clientHeight,card:document.querySelector('.modal-card').getBoundingClientRect().toJSON()}})()`);
      assert.ok(layout.outer<=1,kind+' outer body must not also scroll: '+JSON.stringify(layout));
      assert.ok(layout.height>40&&layout.inner>0,kind+' inner viewport remains usable');
      assert.ok(layout.card.bottom<=height+1,kind+' dialog fits viewport '+JSON.stringify({width,height,layout}));
      await js(`(()=>{const list=document.querySelector('${kind==='picker'?'.picker-list':'.virtual-rows'}');list.scrollTop=list.scrollHeight;})()`);await sleep(100);
      assert.ok(await js(`(()=>{const list=document.querySelector('${kind==='picker'?'.picker-list':'.virtual-rows'}');return list.scrollTop>0})()`),'inner list can reach later records');
      dialogs.push({kind,width,height,outer:layout.outer,innerHeight:layout.height});
    }
    await js(`fixture.dialog.value=''`);await sleep(350);
  }
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await js(`fixture.mobile.value=true;fixture.dialog.value='picker'`);
  await until(`!!document.querySelector('.picker-dialog.modal-page')`,'full-screen local picker');
  const url=await js('location.href');
  await js('history.back()');
  await until(`fixture.dialog.value===''`,'Back closes the full-screen local picker');
  assert.equal(await js('location.href'),url,'Back leaves the underlying page unchanged');
  await js(`fixture.dialog.value='execution'`);
  await until(`!!document.querySelector('.choice-capsule')`,'tool execution setting mounted');
  await js(`document.querySelector('.choice-capsule [value="Serial"]').click()`);
  await until(`fixture.executionMode.value==='Serial'`,'serial mode selected');
  await js(`document.querySelector('.choice-capsule [value="Parallel"]').click()`);
  await until(`fixture.executionMode.value==='Parallel'`,'parallel mode selected');
  await js(`fixture.dialog.value=''`);await sleep(350);
  await js(`fixture.dialog.value='generation'`);
  await until(`document.querySelectorAll('.generation-entry').length>0`,'generation loads');
  await send('Emulation.setDeviceMetricsOverride',{width:320,height:660,deviceScaleFactor:1,mobile:true});
  await until(`document.querySelector('.generation-filters [aria-label="Generation"]')?.textContent.includes('(45)')`,'mobile generation count');
  const mobileContextLayout=await js(`(() => {
    const tabs=[...document.querySelectorAll('.island-heading .session-sidebar-title')];
    const list=document.querySelector('.generation-cards');
    const bar=list.querySelector('.generation-toolbar');
    return { tabLines: new Set(tabs.map(b=>Math.round(b.getBoundingClientRect().top))).size,
      height: bar.offsetHeight, inlineCount: !bar.querySelector('.generation-meta'),
      firstRowAligned: Math.abs(bar.getBoundingClientRect().bottom-list.querySelector('.generation-entry').getBoundingClientRect().top)<2,
      padding: parseFloat(getComputedStyle(list).paddingBottom) };
  })()`);
  assert.equal(mobileContextLayout.tabLines,1,'context section menu stays in the heading at 320px');
  assert.ok(mobileContextLayout.inlineCount && mobileContextLayout.height<=52,'compact toolbar stays in one row: '+JSON.stringify(mobileContextLayout));
  assert.ok(mobileContextLayout.firstRowAligned && mobileContextLayout.padding>=16,'virtual rows start after the toolbar and leave bottom spacing');
  await js(`document.querySelector('.generation-cards').scrollTop=200`);
  await until(`document.querySelector('.generation-toolbar').getBoundingClientRect().bottom < document.querySelector('.generation-cards').getBoundingClientRect().top`,'toolbar scrolls out of the reading area');
  await js(`document.querySelector('.generation-cards').scrollTop=0`);
  await send('Emulation.setTouchEmulationEnabled',{enabled:false});
  await send('Emulation.setDeviceMetricsOverride',{width:1280,height:860,deviceScaleFactor:1,mobile:false});
  await until(`(() => {
    const pane = document.querySelector('#session-sidebar:not(.island-sheet)');
    return pane?.querySelector('.generation-refresh') && pane.querySelector('.generation-entry') &&
      pane.getAnimations().every(animation => animation.playState !== 'running');
  })()`,'desktop toolbar stays above the list');
  assert.ok(await js(`document.querySelectorAll('.generation-entry').length<20`),'generation DOM is virtualized');
  assert.ok(await js(`document.querySelector('.generation-filters [aria-label="Generation"]').textContent.includes('#2')`),'defaults to current');
  assert.ok(await js(`!!document.querySelector('.generation-entry[data-role="Tools"]')`),'tools lead generation');
  assert.equal(await js(`!!document.querySelector('.generation-filters select')`),false,'no native selects');
  assert.equal(await js(`document.querySelector('.generation-boundary + .generation-entry .generation-position')?.textContent`),'#3','compaction marker precedes the first entry after the cursor');
  assert.ok(await js(`(()=>{const el=document.querySelector('.generation-filters');return el.scrollWidth <= el.clientWidth;})()`),'context toolbar fits the mobile viewport');
  const chooseGenerationOption=async(label,value)=>{
    const trigger = `.generation-filters [aria-label="${label}"]`;
    await until(`document.querySelector(${JSON.stringify(trigger)})?.disabled === false`,'picker ready');
    await click(trigger);
    const option = `.control-select-option[data-value="${value}"]`;
    await until(`!!document.querySelector(${JSON.stringify(option)})`,'styled options');
    await js(`document.querySelector(${JSON.stringify(option)}).scrollIntoView({block:'nearest'})`);
    await click(option);
  };
  await click('.generation-filter-toggle');
  await chooseGenerationOption('消息类型','User');
  await until(`document.querySelectorAll('.generation-entry[data-role="User"]').length>0&&!document.querySelector('.generation-entry[data-role="Tools"]')&&!document.querySelector('.generation-refresh').disabled`,'type filter');
  assert.ok(await js(`document.querySelector('.generation-preview').textContent.includes('raw text generation 2')`),'dialogue preview drops Markdown punctuation');
  await js(`document.querySelector('.generation-cards').scrollTop=100000`);
  await until(`window.generationReads.some(([kind,start])=>kind==='User' && start>0) && !document.querySelector('.generation-load-status button')`,'scroll loads filtered remainder');
  assert.ok(await js(`document.querySelectorAll('.generation-entry').length<20`),'appended records stay virtual');
  const generationOffset=await js(`document.querySelector('.generation-cards').scrollTop`);
  await js(`window.generationDelay=150;document.querySelector('.generation-refresh').click()`);
  assert.ok(await js(`document.querySelectorAll('.generation-entry').length>0`),'refresh keeps cards mounted');
  await until(`!document.querySelector('.generation-refresh').disabled`,'refresh complete');
  assert.ok(Math.abs(await js(`document.querySelector('.generation-cards').scrollTop`)-generationOffset)<4,'refresh preserves scroll');
  await js(`window.generationDelay=0`);
  await js('document.querySelector(".generation-order").click()');
  await until('document.querySelector(".generation-preview")?.textContent.endsWith("item 43")','reverse order starts with newest filtered entry');
  assert.equal(await js('document.querySelector(".generation-order").getAttribute("aria-pressed")'),'true');
  await js('document.querySelector(".generation-cards").scrollTop=100000');
  await until('window.generationReads.some(([kind,start,reversed])=>kind==="User" && reversed && start>0) && !document.querySelector(".generation-refresh").disabled','reverse order loads older pages');
  assert.equal(await js('!!document.querySelector(".generation-inspector [role=alert]")'),false);
  await js('document.querySelector(".generation-order").click()');
  await until('document.querySelector(".generation-preview")?.textContent.endsWith("item 1")','toggle restores the original order');
  await chooseGenerationOption('Generation','0');
  await until(`document.querySelector('.generation-preview')?.textContent.includes('generation 0')`,'historical switch');
  await js(`document.querySelector('.generation-entry').click()`);
  await until(`!!document.querySelector('.generation-full-text')`,'full detail');
  await js('history.back()');
  await until(`!document.querySelector('.generation-full-text')`,'Back closes detail');
  assert.equal(await js('fixture.dialog.value'),'generation');
  await js('window.toolResultFixture=true');
  await chooseGenerationOption('消息类型','ToolResult');
  await until(`!!document.querySelector('.generation-entry[data-role="ToolResult"]')`,'tool result loaded');
  assert.equal(await js(`document.querySelector('.generation-preview').textContent`),'Condensed model result','list previews the model-visible text');
  await until(`document.querySelectorAll('.generation-preview')[1]?.textContent==='无输出'`,'empty model-visible result never falls back to internal logs');
  assert.equal(await js(`document.querySelectorAll('.generation-preview')[2]?.textContent`),'Useful output on the next line','structured model result skips execution wrappers');
  assert.equal(await js(`document.querySelector('.generation-chip.failed')?.textContent`),'exit 7','failing process has an exit badge');
  await js(`document.querySelector('.generation-entry[data-role="ToolResult"]').click()`);
  await until(`!!document.querySelector('.generation-result-tabs button')`,'result formats');
  await until(`document.querySelector('.generation-full-text')?.textContent==='Condensed model result'`,'details initially open on the model-visible result');
  await js(`[...document.querySelectorAll('.generation-result-tabs button')].find(b=>b.textContent.includes('执行数据')).click()`);
  assert.ok(await js(`document.querySelector('.generation-full-text').textContent.includes('Complete execution output')`),'switch to full recorded output');
  assert.equal(await js(`document.querySelector('.generation-full-text').textContent.includes('Condensed model result')`),false,'model text separated from execution data');
  await js(`document.querySelector('[aria-label="下一条"]').click()`);
  await until(`document.querySelector('.generation-detail-body')?.textContent.includes('模型可见结果为空')`,'next entry restores the default detail view');
  assert.equal(await js(`document.querySelector('.generation-call-id')?.textContent`),'call-other','detail preserves tool call ID');
  await js('history.back()');
  await until(`!document.querySelector('.generation-detail-body')`,'Back closes result comparison');
  await chooseGenerationOption('消息类型','all');
  await until(`!!document.querySelector('.generation-entry[data-role="ToolUse"] .generation-role-icon')`,'tool entry roles have icons');
  assert.equal(await js(`document.querySelector('.generation-entry[data-role="ToolUse"] .generation-preview').textContent`),'printf important','tool call preview shows the command');
  assert.equal(await js(`document.querySelector('.generation-entry[data-role="ToolUse"] .generation-tool-name').textContent`),'shell','tool name stays visible in the heading');
  assert.equal(await js(`document.querySelector('.generation-entry[data-role="ToolUse"] .generation-role-icon').innerHTML`),await js(`document.querySelector('.generation-entry[data-role="ToolResult"] .generation-role-icon').innerHTML`),'calls and results share the tool’s icon');
  assert.ok(await js(`!!document.querySelector('.generation-entry[data-role="ToolUse"].link-after') && !!document.querySelector('.generation-entry[data-role="ToolResult"].link-before')`),'adjacent matching call and result differ from unrelated rows');
  const checkContextScrollFrame = async (radius) => {
    await until(`(() => {
      const list = document.querySelector('.generation-cards');
      return list?.clientHeight > 0 && list.scrollHeight > list.clientHeight &&
        getComputedStyle(list.parentElement).borderRadius === '${radius}px';
    })()`, 'context scrollport is ready');
    const layout = await js(`(() => {
      const list = document.querySelector('.generation-cards');
      const frame = list.parentElement;
      const style = getComputedStyle(frame);
      return { radius: parseInt(style.borderRadius), clipped: style.overflow === 'clip',
        scrollable: getComputedStyle(list).overflowY === 'auto' && list.scrollHeight > list.clientHeight };
    })()`);
    assert.deepEqual(layout, { radius, clipped: true, scrollable: true }, 'a rounded card clips the inner scrollport');
  };
  await checkContextScrollFrame(14);
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  // Wait for the sheet branch itself, not just for mobile CSS on the old pane.
  await until(`!!document.querySelector('#session-sidebar.island-sheet .generation-entry')`,'context sidebar becomes a loaded sheet');
  await checkContextScrollFrame(16);
  await js(`if (document.querySelector('.generation-filter-toggle').getAttribute('aria-expanded') === 'false') document.querySelector('.generation-filter-toggle').click()`);
  await until(`document.querySelector('.generation-meta button[value="tools"]')?.disabled === false`,'context filters are ready');
  await js(`document.querySelector('.generation-meta button[value="tools"]').click()`);
  await until(`document.querySelector('.generation-meta button[value="tools"]')?.dataset.state === 'on' && !!document.querySelector('.generation-entry[data-role="ToolUse"]') && !document.querySelector('.generation-entry[data-role="User"]') && !document.querySelector('.generation-entry[data-role="Assistant"]')`,'Tools shortcut shows tool entries');
  await until(`document.querySelector('.generation-meta button[value="dialogue"]')?.disabled === false`,'tool pages finish loading');
  await js(`document.querySelector('.generation-meta button[value="dialogue"]').click()`);
  await until(`!!document.querySelector('.generation-entry[data-role="User"]') && !document.querySelector('.generation-entry[data-role="ToolUse"]') && !document.querySelector('.generation-entry[data-role="ToolResult"]')`,'Dialogue shortcut shows dialogue entries');

  await js(`fixture.dialog.value=''`);await sleep(350);
  // Activity windows belong to the session, not to whichever virtual row currently hosts a chip.
  await js(`fixture.chat.entries.value=[{seq:1,id:1,kind:'assistant_message',payload:{content:[{type:'tool_call',id:'activity-call',name:'shell',arguments:{command:'printf test'}}]}}]`);
  await until('document.querySelectorAll(".history-rail-node").length===1','single activity');
  await js(`document.querySelector('.history-rail-node').click()`);
  await until('!!document.querySelector(".process-detail")','activity detail opens');
  await js(`window.activityDialogElement=document.querySelector('.process-detail');fixture.chat.entries.value=[...fixture.chat.entries.value,{seq:2,id:2,kind:'assistant_message',payload:{content:[{type:'text',text:'Reply moves the tool into a different row'}]}}]`);
  await sleep(150);
  assert.ok(await js(`window.activityDialogElement===document.querySelector('.process-detail')`),'regrouping preserves the actual dialog instance');
  await js(`fixture.chat.entries.value=[...fixture.chat.entries.value,...Array.from({length:200},(_,i)=>({seq:i+3,id:i+3,kind:'user_message',payload:{content:[{type:'text',text:'Virtual row '+i+' long content '.repeat(100)}]}}))];document.querySelector('.chatlog').scrollTop=9999999`);
  await sleep(300);
  assert.ok(await js(`window.activityDialogElement===document.querySelector('.process-detail')`),'virtual row recycling cannot replace the dialog');
  for(let cycle=0;cycle<8;cycle++) {
    if(cycle) {await js(`document.querySelector('.history-rail-node').click()`);await until('!!document.querySelector(".process-detail")','reopen activity');}
    await js(`document.querySelector('.process-detail-heading button:last-child').click()`);
    await until('!document.querySelector(".modal-card,.modal-overlay")','activity layers removed');
    assert.notEqual(await js('document.body.style.pointerEvents'),'none','no page pointer lock after close');
    assert.equal(await js('document.querySelectorAll(".activity-dialog-host .history-chip-host").length'),0,'closed activity host is released');
  }
  // Output updates are data, never an instruction to reopen a closed activity.
  await js(`window.savedActivityEntries=fixture.chat.entries.value;fixture.chat.entries.value=[]`);
  await sleep(80);
  await js(`fixture.chat.entries.value=window.savedActivityEntries`);
  await sleep(150);
  assert.equal(await js('document.querySelectorAll(".process-detail,.modal-overlay").length'),0,'stream replacement cannot reopen a closed detail');
  await js(`document.querySelector('.history-rail-node').click()`);
  await until('!!document.querySelector(".process-detail")','detail before transient removal');
  await js(`fixture.chat.entries.value=[]`);
  await sleep(80);
  await js(`fixture.chat.entries.value=window.savedActivityEntries`);
  await sleep(150);
  assert.equal(await js('document.querySelectorAll(".process-detail,.modal-overlay").length'),0,'an old open intent cannot replay when streaming restores a chip');
  await js('fixture.chat.pendingSeq.value=1');
  await until('!!document.querySelector(".process-detail")','search opens an offscreen activity');
  await sleep(300);
  assert.ok(await js('!!document.querySelector(".process-detail")'),'search clearing its temporary locate state does not dismiss the activity');
  await js(`document.querySelector('.process-detail-heading button:last-child').click()`);
  await until('!document.querySelector(".modal-card,.modal-overlay")','search activity closes');
  await js(`document.querySelector('.history-rail-node').click()`);
  await until('!!document.querySelector(".process-detail")','activity before session switch');
  await js(`fixture.session.value='another-session'`);
  await until('!document.querySelector(".modal-card,.modal-overlay")','session switch disposes its activity windows');
  assert.notEqual(await js('document.body.style.pointerEvents'),'none');
  await js(`fixture.chat.entries.value=[{seq:1,id:1,kind:'system_message',payload:{content:[],instruction_sections:[{kind:'base',content:'Base instructions'},{kind:'mcp',content:'MCP instructions'},{kind:'skills',content:'Skills instructions',supplemental:true},{kind:'sessions-groups',content:'Session instructions'}]}},{seq:2,id:2,kind:'assistant_message',payload:{content:[{type:'text',text:'Reply '.repeat(200)}]}}]`);
  await until(`!!document.querySelector('button[aria-label="技能使用指令"]')`,'independent instruction node');
  await js(`document.querySelector('button[aria-label="技能使用指令"]').click()`);
  await until(`document.querySelector('.system-detail .detail-pre')?.textContent==='Skills instructions'`,'instruction opens its own text directly');
  assert.ok(await js(`!document.querySelector('.instruction-note')`),'instruction body has no supplemental banner');
  await js('history.back()');
  await until(`!document.querySelector('.system-detail')`,'Back closes instruction');
  await js('fixture.startConnectionTest()');
  await until('fixture.sync.state.value==="online"','paired application events connected');
  await js(`fixture.chat.open('reconnect-test')`);
  await js(`(() => {
    window.testPhoto='<svg xmlns="http://www.w3.org/2000/svg" width="160" height="96"><rect width="160" height="96" fill="blue"/></svg>';
    const placeholder='<image-'+'a'.repeat(64)+'>';
    const photo={kind:'image',mime:'image/svg+xml',name:'photo.svg',bytes:new TextEncoder().encode(testPhoto).buffer,placeholder};
    const text='locally staged '+placeholder;
    fixture.chat.stageMessage('reconnect-test',text,[photo],{text,attachments:[photo]});
  })()`);
  await until('!!connectionFixture.finishInput && document.querySelector("[data-pending-input] .entry.user .bubble")?.textContent.includes("locally staged")','a normal user bubble appears before the response');
  assert.ok(await js('typeof connectionFixture.request.request_id==="string"'),'request carries the local event ID');
  await js('connectionFixture.finishInput()');
  await until('!document.querySelector("[data-pending-input]") && fixture.chat.pendingMessages.value[0]?.state==="failed"','unknown delivery withdraws the prediction and keeps the draft');
  await js('window.firstInputRequest=connectionFixture.request.request_id;fixture.chat.retryPendingMessage(firstInputRequest)');
  await until('connectionFixture.inputAttempts===2 && document.querySelector("[data-pending-input] .entry.user .bubble")','manual retry restores the bubble');
  await until('document.querySelector("[data-pending-input] .image-frame.image-ready")','local photo is already visible');
  assert.equal(await js('connectionFixture.request.request_id'),await js('firstInputRequest'));
  await js('window.pendingBubble=document.querySelector("[data-pending-input] .entry.user .bubble");window.pendingHeight=pendingBubble.getBoundingClientRect().height');
  await js(`fixture.chat.entries.value=[{seq:80,id:47,created_at:0,kind:"user_message",payload:{content:[{type:"text",text:"locally staged "},{type:"image",blob_id:'reconnect-test/'+'a'.repeat(64),filename:'photo.svg',dimensions:[160,96]}],metadata:{input_request_id:connectionFixture.request.request_id}}}]`);
  await until('fixture.chat.pendingMessages.value.length===0 && document.querySelector(".chatlog-content")?.textContent.includes("locally staged")','true history replaces the local draft');
  assert.equal(await js('document.querySelector(\'[data-seq="80"] .entry.user .bubble\')===pendingBubble'),true,'confirmation keeps the same mounted bubble');
  assert.equal(await js('pendingBubble.getBoundingClientRect().height-pendingHeight'),0,'confirmation keeps the bubble height');
  await until('connectionFixture.finishImage && document.querySelector(\'[data-seq="80"] .image-placeholder\')?.naturalWidth===160','local photo stays visible while the remote copy loads');
  await js('connectionFixture.finishImage()');
  await until('!document.querySelector(\'[data-seq="80"] .image-placeholder\') && document.querySelector(\'[data-seq="80"] .image-ready img\')?.naturalWidth===160','remote photo replaces the local photo');
  await js('connectionFixture.fail(502);connectionFixture.show(false)');
  const pausedAttempts=await js('connectionFixture.attempts');
  await sleep(450);
  assert.equal(await js('connectionFixture.attempts'),pausedAttempts,'hidden pages pause retries');
  await js('connectionFixture.show(true)');
  await until('connectionFixture.attempts>' + pausedAttempts,'foreground retries immediately');
  assert.equal(await js('document.querySelectorAll(".toast, .history-error, .offline-banner").length'),0,'brief recovery stays quiet');
  await until('document.querySelectorAll(".toast[data-tone=warning]").length===1','persistent outage uses one notification');
  assert.equal(await js('document.querySelectorAll(".history-error, .offline-banner").length'),0,'transport failures never enter the transcript');
  const beforeRetry=await js('connectionFixture.attempts');
  await js('document.querySelector(".toast-actions button").click()');
  assert.ok(await js('connectionFixture.attempts>' + beforeRetry),'retry button bypasses backoff');
  assert.equal(await js('document.querySelectorAll(".toast[data-tone=warning]").length'),1,'retry keeps a single notification');
  await js('connectionFixture.status=0;window.dispatchEvent(new Event("online"))');
  await until('fixture.sync.state.value==="online" && !document.querySelector(".toast[data-tone=warning]")','recovery removes the notification');
  await js('connectionFixture.fail(401)');
  await until('document.querySelector(".toast[data-tone=error] .toast-actions button")?.textContent.includes("重新登录")','credentials failure offers reauthentication');
  assert.equal(await js('document.querySelectorAll(".toast[data-tone=error]").length'),1,'both streams share the authorization notice');
  assert.ok(await js('!document.querySelector(".history-error")'),'auth failure stays outside the transcript');
  await js('fixture.chat.stream.value={...fixture.chat.stream.value,active:false,error:{message:"Upstream model failed"}}');
  await until('document.querySelector(".history-error")?.textContent.includes("Upstream model failed")','model run failure still appears in the transcript');
  await js('fixture.sync.stop();fixture.chat.close();connectionFixture.lifecycle.dispose();delete document.hidden');
  assert.deepEqual(await js('window.fixtureErrors'),[],'no layout observer errors');
  console.log(JSON.stringify({ok:true,entries:2000,toolCalls:1000,before,beforeWheel,after,transform}));
  }
});
