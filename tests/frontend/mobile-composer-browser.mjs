// Mount the actual conversation. Only the session and catalog responses are faked.
import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1">
<body><div id="app"></div><script type="module">
import {createApp,h} from 'vue';
import {createRouter,createMemoryHistory,RouterView} from 'vue-router';
import {TooltipProvider} from 'reka-ui';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import ChatPane from '/src/features/sessions/ChatPane.vue';
import {chat} from '/src/core/state/chatSlice.ts';
import {sessionView} from '/src/core/api/projections.ts';
import '/src/styles/tokens.css'; import '/src/styles/base.css'; import '/src/styles/layout.css';
import '/src/styles/components.css'; import '/src/styles/features.css';
registerBrowserPlatform({namespace:'mobile-composer',version:1});
window.__BUILD_ID__='fixture';
const provider={id:'mock',preset:'custom',enabled:true,models:{'model-one':{},'model-two':{}}};
const snapshot={session:{id:'s1',name:'示例会话',provider:'mock',revision:1},
  status:{phase:'Idle',running:false,config:{model:'model-one'},metadata:{},queue_count:0}};
const changes=[];
window.fetch=async(input,init)=>{
  const path=new URL(String(input),location.href).pathname;
  if(path==='/api/providers')return Response.json({items:[provider]});
  if(path==='/api/sessions/s1'){
    if(init?.method==='PATCH'){
      snapshot.status.config=JSON.parse(init.body).config;
      snapshot.session.revision++;
      changes.push(snapshot.status.config.model);
    }
    return Response.json(snapshot);
  }
  if(path.endsWith('/tasks'))return Response.json({tasks:[]});
  return Response.json({items:[]});
};
chat.open=async id=>{
  chat.sessionId.value=id;
  chat.snapshot.value=sessionView(snapshot);
  chat.loadingInitial.value=false;
};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/s/:id',name:'chat',component:ChatPane}]});
await router.push('/s/s1');
createApp({render:()=>h(TooltipProvider,{},()=>h('main',{class:'sessions-split',style:'display:flex;width:100vw;height:100dvh'},h(RouterView)))}).use(router).mount('#app');
window.fixture={chat,changes};
</script></body></html>`;

await browserFixture(html,async({js,send,until,click})=>{
  const resize=width=>send('Emulation.setDeviceMetricsOverride',{width,height:760,deviceScaleFactor:2,mobile:width<900});
  const tap=async selector=>{
    const point=await js(`(()=>{const r=document.querySelector('${selector}').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  };
  async function checkFooter(width) {
    assert.ok(await js(`(()=>{const [menu,send,editor]=['.composer-menu','.send-btn','.composer-input'].map(sel=>document.querySelector(sel).getBoundingClientRect());
      return menu.left<send.left && Math.abs(menu.top+menu.height/2-send.top-send.height/2)<1 && editor.bottom<=menu.top && send.right<=innerWidth})()`),'one action row below the draft at '+width);
    await (width<900 ? tap : click)('.composer-menu');
    const labels=width<900?['图片','附件','录音','拍照','录像','设置']:['图片','附件','录音','相机','设置'];
    await until(`document.querySelectorAll('.menu-pop .menu-item').length===${labels.length}`,'attachment and settings actions open');
    assert.deepEqual(await js(`[...document.querySelectorAll('.menu-pop .menu-item')].map(el=>el.textContent.trim())`),labels);
    assert.equal(await js(`document.querySelector('.menu-pop').getAttribute('aria-orientation')`),'vertical');
    await js(`new Promise(resolve=>setTimeout(resolve,220))`);
    await writeScreenshot(send,`footer-${width}.png`);
  }
  await resize(390);
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await until('document.querySelector(".composer.mobile .composer-model") && document.querySelector(".composer-input").offsetHeight===36','collapsed conversation');
  assert.equal(await js('document.querySelector(".composer-model").offsetWidth'),0);
  await js(`fixture.stops=0;fixture.chat.interrupt=async()=>{fixture.stops++};fixture.chat.stream.value={...fixture.chat.stream.value,active:true}`);
  const openStop=async()=>{
    await until('!!document.querySelector(".composer .send-btn.stop")','running conversation');
    await tap('.composer .send-btn.stop');
    await until('document.querySelector(".stop-session-dialog")?.getAnimations().length===0','mobile stop confirmation');
    assert.equal(await js('fixture.stops'),0);
  };
  const closed=()=>until('!document.querySelector(".stop-session-dialog")','stop dialog closed');
  await openStop();
  await writeScreenshot(send,'stop-session.png');
  await tap('.stop-session-dialog [data-initial-focus]');await closed();
  await openStop();await js(`fixture.chat.stream.value={...fixture.chat.stream.value,active:false}`);await closed();
  await js(`fixture.chat.stream.value={...fixture.chat.stream.value,active:true}`);
  await openStop();await tap('.stop-session-dialog .btn.danger');await closed();
  assert.equal(await js('fixture.stops'),1);
  await js(`fixture.chat.stream.value={...fixture.chat.stream.value,active:false}`);
  await until('!document.querySelector(".composer .send-btn.stop")','idle after stop');
  await writeScreenshot(send,'collapsed.png');
  await js(`fixture.chat.deliveries.value=[{id:'q',mode:'queue',text:'next',attachments:[]}]`);
  await until('document.querySelector(".composer-queue")?.offsetWidth>0','collapsed queue ready');
  await js(`new Promise(done=>setTimeout(done,320))`);
  const compact=()=>js(`(()=>{const box=document.querySelector('.composer').getBoundingClientRect();return [box.top,box.height,document.querySelector('.composer-model').offsetWidth,document.activeElement.matches('.composer-input')]})()`);
  const idle=await compact();
  for(const [button,popup] of [['.composer-queue','.queue-bubble'],['.composer-menu','.menu-pop']]){
    await tap(button);
    await until(`!!document.querySelector('${popup}')`,'open without editing '+button);
    await js(`new Promise(done=>setTimeout(done,280))`);
    assert.deepEqual(await compact(),idle,'opening '+button+' leaves the composer collapsed');
    await writeScreenshot(send,button.slice(1)+'-compact.png');
    await tap('.menu-backdrop');
    await until(`!document.querySelector('${popup}')`,'dismiss '+button);
    assert.deepEqual(await compact(),idle,'closing '+button+' does not start editing');
  }
  await tap('.composer-queue');
  await until(`!!document.querySelector('.queue-item')`,'queue reopens');
  await tap('.queue-item');
  await js(`fixture.chat.deliveries.value=[]`);
  await until(`!document.querySelector('.queue-bubble,.composer-queue')`,'queue drains');
  assert.deepEqual(await compact(),idle,'last delivery does not open the input');
  await tap('.composer-input');
  await until('document.querySelector(".composer-input").offsetHeight>=68 && document.querySelector(".composer-input").getBoundingClientRect().bottom<=document.querySelector(".composer-actions").getBoundingClientRect().top && document.querySelector(".composer-model").offsetWidth>0','expanded toolbar');
  await writeScreenshot(send,'focused.png');
  // With an empty focused draft, blur changes the footer's layout between
  // mousedown and click. The first tap must still reach the original action.
  await js(`fixture.chat.deliveries.value=[{id:'q',mode:'queue',text:'next',attachments:[]}]`);
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:426,deviceScaleFactor:2,mobile:true});
  await until('document.querySelector(".composer-queue")?.offsetWidth>0','queue ready');
  await js(`new Promise(done=>setTimeout(done,280))`);
  // A blur followed by a focus is too late: Android already hid the IME.
  await js(`window.blurs=0;document.querySelector('.composer-input').addEventListener('blur',()=>window.blurs++)`);
  const retained=async label=>assert.deepEqual(await js(`[document.activeElement.matches('.composer-input'),window.blurs]`),[true,0],label);
  const checkTools=async()=>{
    for(const [button,popup] of [['.composer-queue','.queue-bubble'],['.composer-menu','.menu-pop']]){
      await tap(button);
      await until(`!!document.querySelector('${popup}')`,'first keyboard-up tap opens '+button);
      if(button==='.composer-queue')await tap('.queue-item');
      await retained('opening '+button);
      await tap('.menu-backdrop');
      await until(`!document.querySelector('${popup}')`,'dismiss '+button);
      await retained('closing '+button);
    }
  };
  const openPicker=async()=>{
    await tap('.composer-model');
    await until('document.querySelectorAll(".mp-row").length===2 && !document.querySelector(".command-panel").getAnimations().length','picker opened with one tap');
    await retained('opening model picker');
  };
  const pick=async selector=>{
    await openPicker();
    await tap(selector);
    await until('!document.querySelector(".command-panel")','picker closed');
    await retained('closing model picker');
  };
  await checkTools();
  await pick('.command-close');
  assert.deepEqual(await js('fixture.changes'),[]);
  await send('Input.insertText',{text:'帮我整理一下这段笔记'});
  await until('!document.querySelector(".send-btn").disabled && document.querySelector(".send-btn .send-arrow")','send ready');
  await js(`getSelection().collapse(document.querySelector('.composer-input').firstChild,3)`);
  await checkTools();
  await pick('.mp-row:not(.current) .mp-row-name');
  assert.equal(await js('getSelection().focusOffset'),3,'toolbar taps preserve the caret inside a draft');
  await openPicker();
  await tap('.mp-search input');
  await until(`document.activeElement.matches('.mp-search input')`,'explicit search takes focus');
  await send('Input.insertText',{text:'two'});
  await until(`document.querySelectorAll('.mp-row').length===1`,'model search works');
  await tap('.command-close');
  await until(`!document.querySelector('.command-panel') && document.activeElement.matches('.composer-input')`,'search hands focus back');
  assert.equal(await js('getSelection().focusOffset'),3,'return to the same caret after search');
  await js(`fixture.chat.deliveries.value=[]`);
  await resize(390);
  await until('!document.querySelector(".composer-queue")','queue removed');
  await until('document.querySelector(".composer-model").textContent.trim()==="MODEL TWO" && !document.querySelector(".send-btn").disabled','selection updated');
  assert.deepEqual(await js('fixture.changes'),['model-two']);
  assert.equal(await js('document.querySelector(".composer-input").textContent'),'帮我整理一下这段笔记');
  await writeScreenshot(send,'draft.png');
  await checkFooter(390);
  await tap('.menu-backdrop');
  await until('!document.querySelector(".menu-pop")','phone menu dismisses');
  await js(`fixture.chat.snapshot.value={...fixture.chat.snapshot.value,model:'long-name-'.repeat(20)};
    fixture.chat.deliveries.value=[{id:'q',mode:'queue',text:'next',attachments:[]}]`);
  await resize(320);
  await until('document.querySelector(".queue-dock-slot")?.offsetWidth===36','queue appears');
  assert.ok(await js(`(()=>{
    const buttons=['.composer-menu','.composer-model','.queue-dock-slot','.send-btn'].map(selector=>document.querySelector(selector).getBoundingClientRect());
    return buttons.every((b,i)=>b.width>=32 && b.left>=0 && b.right<=innerWidth && (i===0 || buttons[i-1].right<=b.left)) &&
      document.querySelector('.composer-model span').scrollWidth>document.querySelector('.composer-model span').clientWidth;
  })()`),'a long model label truncates before it can displace the queue or send button');
  await writeScreenshot(send,'narrow.png');
  // Emulate the keyboard leaving a short viewport. The field's own scrollport
  // must stop above all controls, even when native caret scrolling is minimal.
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:554,deviceScaleFactor:2,mobile:true});
  const frames=()=>js('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
  await js(`(()=>{const e=document.querySelector('.composer-input');e.focus();getSelection().collapse(e.lastChild,e.lastChild.length)})()`);
  const geometry=()=>js(`(()=>{
    const e=document.querySelector('.composer-input'), s=getSelection(), box=e.getBoundingClientRect();
    const toolbar=Math.min(...['.composer-actions','.send-btn'].map(sel=>document.querySelector(sel).getBoundingClientRect().top));
    const range=s.getRangeAt(0);const caret=range.getClientRects()[0]??range.getBoundingClientRect();
    return {toolbar,field:box.bottom,top:box.top,caret:caret.bottom,start:caret.top,scroll:e.scrollTop,max:e.scrollHeight-e.clientHeight,offset:s.focusOffset};
  })()`);
  const lineVisible=async()=>{
    await frames();
    const g=await geometry();
    assert.ok(g.start>=g.top && g.caret<=Math.min(g.field,g.toolbar)+.5,`visible caret: ${JSON.stringify(g)}`);
    assert.ok(g.field<=g.toolbar+.5,`controls outside editor: ${JSON.stringify(g)}`);
    return g;
  };
  await send('Input.insertText',{text:'一条需要反复折行的中文消息。'.repeat(15)});
  await frames();
  await writeScreenshot(send,'wrapped.png');

  const full=await lineVisible();
  assert.ok(full.max>0 && Math.abs(full.max-full.scroll)<=1,'automatically follows long insert');
  for(let i=0;i<6;i++){
    await send('Input.insertText',{text:'继续补充一段内容'});
    const current=await lineVisible();
    assert.ok(Math.abs(current.max-current.scroll)<=1,'stays at the end across soft wraps');
    if(i===1)await writeScreenshot(send,'wrap-1.png');
  }
  await send('Input.imeSetComposition',{text:'正在输入一段尚未提交的中文内容用来测试自动换行',selectionStart:23,selectionEnd:23});
  await lineVisible();
  await send('Input.insertText',{text:'测试中文输入法'});
  await lineVisible();
  await js(`(()=>{const e=document.querySelector('.composer-input');getSelection().collapse(e.firstChild,20);e.scrollTop=0;})()`);
  await send('Input.insertText',{text:'插入'});
  const middle=await lineVisible();
  assert.ok(middle.scroll<middle.max-60,'editing above does not jump to the end');
  await resize(320);
  await lineVisible();
  await resize(1100);
  await until('!!document.querySelector(".chatbar .model-chip") && !document.querySelector(".composer-model")','desktop keeps its existing header selector');
  // The delivery control isn't part of the contenteditable. It occupies the start of
  // the first line only and must scroll out of the way along with that line.
  for(const width of [390,1100]) {
    await resize(width);
    await until(`!!document.querySelector('.composer.${width<900?'mobile':'desktop'}')`,'composer breakpoint');
    const draft=await js(`document.querySelector('.composer-input').textContent`);
    await js(`fixture.chat.setDraftInputMode('s1','queue')`);
    await until(`document.querySelector('.composer-delivery-chip')?.offsetWidth>0`,'queued draft');
    await frames();
    await js(`document.querySelector('.composer-input').scrollTop=0`);
    await frames();
    const rows=await js(`(()=>{
      const e=document.querySelector('.composer-input'), chip=document.querySelector('.composer-delivery-chip').getBoundingClientRect();
      const r=document.createRange(); r.selectNodeContents(e);
      const lines=[...r.getClientRects()].filter(b=>b.width>1);
      return {first:lines[0].left,second:lines.find(b=>b.top>lines[0].top+5)?.left,left:chip.left,right:chip.right};
    })()`);
    assert.ok(rows.first>=rows.right && rows.first-rows.right<12,`first line follows queue: ${JSON.stringify(rows)}`);
    assert.ok(Math.abs(rows.second-rows.left)<1,`second line reclaims queue width: ${JSON.stringify(rows)}`);
    assert.equal(await js(`document.querySelector('.composer-input').textContent`),draft);
    await writeScreenshot(send,`queue-wrap-${width}.png`);
    if(width<900){
      await js(`document.querySelector('.composer-input').scrollTop=1000`);
      await frames();
      assert.ok(await js(`document.querySelector('.composer-delivery-chip').getBoundingClientRect().bottom<=document.querySelector('.composer-input').getBoundingClientRect().top`),'queue scrolls out with line one');
      await js(`document.querySelector('.composer-input').scrollTop=0`);
      await frames();
    }
    await (width<900 ? tap : click)('.composer-delivery-clear');
    await until(`!document.querySelector('.composer-delivery-chip')`,'clear queued mode');
    assert.equal(await js(`document.querySelector('.composer-input').textContent`),draft);
  }
  await checkFooter(1100);
  await click('.menu-pop .menu-item:last-child');
  await until('!!document.querySelector(".session-settings-intro")','desktop opens this conversation settings');
  console.log('Collapsed and focused composer, touch picker, draft, long name, queue and desktop passed.');
});
