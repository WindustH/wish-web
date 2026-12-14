import { browserSession } from './browserFixture.mjs';
// Mobile recents gestures and stall diagnostics; no live backend.
// Run: node tests/run.mjs browser recents-browser-regression.mjs (CHROME may override the executable).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFixtureServer as createServer } from './browserFixture.mjs';
import vue from '@vitejs/plugin-vue';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const html = `<!doctype html><html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}.sessions-split{position:relative;height:100dvh}.sessions-pane,.content-pane{position:absolute;inset:0;display:flex;flex-direction:column;background:white}.sessions-pane{z-index:2}.sheet-closed,.sheet-covered{visibility:hidden}.sl-scroll,.start-chat{overflow:auto;flex:1;min-height:0}.row{display:block;height:60px}header{height:60px}</style><body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';import {createRouter,createMemoryHistory,useRoute} from 'vue-router';
import {useRecentsSheet} from '/src/features/sessions/useRecentsSheet.ts';
import {installScrollStallLog,stalls} from '/src/domain/diagnostics/scrollStalls.ts';
import {noteTouchAction} from '/src/ui/interactionSignals.ts';
import {setActivityEnabled} from '/src/domain/diagnostics/activityStore.ts';setActivityEnabled(true);installScrollStallLog();window.stalls=stalls;window.noteTouchAction=noteTouchAction;
const Shell = {
  setup() {
    const split = ref(null), route = useRoute();
    useRecentsSheet(split);
    window.fixture = { go: path => router.push(path), route, delayChat: false };
    router.beforeResolve(async to => { if(to.name==='chat' && window.fixture.delayChat) await new Promise(resolve=>setTimeout(resolve,500)); });
    const rows = (count, recent = false) => Array.from({ length: count }, (_, index) =>
      h('a', { class: 'row', href: '#', onClick: event => {
        event.preventDefault(); window.clicked = index; window.surface = recent ? "home" : "list";
      } }, (recent ? 'Recent ' : 'Session ') + index));
    return () => h('div', { ref: split, class: 'sessions-split' }, [
      h('div', { id: 'session-list', class: ['sessions-pane', route.name !== 'all-sessions' ? 'sheet-closed' : ''] }, [
        h('header', 'All sessions'), h('div', { class: 'sl-scroll' }, rows(24)),
      ]),
      h('div', { class: ['content-pane', route.name === 'all-sessions' ? 'sheet-covered' : ''] }, [
        h('div', { class: 'start-chat' }, [
          h('header', 'Home'), h('section', { class: 'recent-sessions' }, [h('h2', 'Recent'), ...rows(5, true)]),
        ]),
      ]),
    ]);
  },
};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/',redirect:'/sessions'},{path:'/sessions',name:'sessions',component:Shell},{path:'/sessions/all',name:'all-sessions',component:Shell},{path:'/chat',name:'chat',component:Shell}]});
const app=createApp(Shell).use(router);await router.push('/sessions');await router.isReady();app.mount('#app');
</script></body></html>`;
const server = await createServer({ configFile: false, define: {__WEB_BUILD_ID__: JSON.stringify('regression-build')}, root: process.cwd(), plugins: [vue(), {
  name: 'recents-regression', configureServer(server) { server.middlewares.use('/__recents_regression', async (_, res) => {
    res.setHeader('content-type', 'text/html'); res.end(await server.transformIndexHtml('/__recents_regression', html));
  }); },
}], server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { entries: ['src/features/sessions/useRecentsSheet.ts'], include: ['vue', 'motion-v', 'vue-router'] } });
await browserSession(server, async ({ port, send, js, until, exceptions }) => {
  await send('Runtime.enable');await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/__recents_regression`});
  await until('!!window.fixture','sheet mounted');
  const swipe=async(from,to)=>{
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:120,y:from}]});
    for(let n=1;n<=12;n++){await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:120,y:from+(to-from)*n/12}]});await sleep(17);}
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await sleep(750);
  };
  const state=()=>js(`({route:fixture.route.name,scroll:document.querySelector('.sl-scroll').scrollTop,pane:document.querySelector('#session-list').getAttribute('style'),page:document.querySelector('.content-pane').getAttribute('style'),inert:[...document.querySelectorAll('[inert]')].map(e=>e.className)})`);
  await sleep(2200);
  await swipe(350,100);
  assert.equal((await state()).route,'all-sessions','swipe opens full list');
  await swipe(500,180);
  assert.ok(await js("document.querySelector('.sl-scroll').scrollTop>100"),'opened list scrolls');
  assert.deepEqual(await js('JSON.parse(JSON.stringify(window.stalls.value))'),[],'successful sheet navigation is not a scroll stall');
  await js("fixture.go('/sessions')");await sleep(50);
  await swipe(350,100);
  assert.equal((await state()).route,'all-sessions','opening can interrupt a closing animation');
  await js("fixture.go('/chat')");await sleep(50);await js("fixture.go('/sessions/all')");await sleep(600);
  assert.equal(await js("document.querySelector('#session-list').inert"),false,'returning list remains interactive');
  await js("document.querySelector('.sl-scroll').scrollTop=0");await sleep(150);
  await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:120,y:90}]});
  await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await sleep(400);
  assert.equal(await js('window.clicked'),0,'a list row still answers taps');
  // During Back the full list is still mounted above the home page. Check
  // real hit testing before either a new click or the end of the spring.
  const tap = async y => {
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:120,y}]});
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  };
  await js("window.surface=null;fixture.go('/sessions')");
  assert.ok(await js(`document.querySelector('#session-list').inert`),'release list when leaving');
  await tap(180);await sleep(750);
  assert.equal((await state()).route,'sessions','a tap during Back cannot reopen the sheet');
  assert.notEqual(await js('window.surface'),'list','no activation of the departing list');
  await js("fixture.go('/sessions/all')");await sleep(750);
  await js("window.surface=null;fixture.go('/sessions')");
  const hit=await js(`new Promise(resolve=>{
    function sample(){
      const pane=document.querySelector('#session-list');
      if(pane.style.opacity && +pane.style.opacity>.15)return requestAnimationFrame(sample);
      resolve([pane.style.opacity!=='' && +pane.style.opacity>0,pane.inert,
        !!document.elementFromPoint(120,180)?.closest('.recent-sessions')]);
    }
    requestAnimationFrame(sample);
  })`);
  assert.deepEqual(hit,[true,true,true],'faint list remains visible but the recent row owns the tap');
  await tap(180);await sleep(350);
  assert.equal(await js('window.surface'),'home','the home row handles the first tap before fade ends');
  // An inner region can take over after a finger catches an opening animation.
  for (const stopped of [false,true]) {
    await js("fixture.go('/sessions')");await sleep(700);
    await js("fixture.go('/sessions/all')");await sleep(60);
    await js(`{
      const list=document.querySelector('.sl-scroll');
      const point=new Touch({identifier:91,target:list,clientX:120,clientY:300});
      list.dispatchEvent(new TouchEvent('touchstart',{bubbles:true,touches:[point],changedTouches:[point]}));
      list.addEventListener('touchmove',event=>{event.preventDefault();if(${stopped})event.stopPropagation()},{once:true,passive:false});
      if(${stopped})list.addEventListener('touchend',event=>event.stopPropagation(),{once:true});
      const moved=new Touch({identifier:91,target:list,clientX:120,clientY:250});
      list.dispatchEvent(new TouchEvent('touchmove',{bubbles:true,cancelable:true,touches:[moved],changedTouches:[moved]}));
      list.dispatchEvent(new TouchEvent('touchend',{bubbles:true,touches:[],changedTouches:[moved]}));
    }`);
    await sleep(750);
    assert.equal(await js("document.querySelector('.content-pane').inert"),true,'child takeover must not strand the opening spring');
    await swipe(500,180);
    assert.ok(await js("document.querySelector('.sl-scroll').scrollTop>100"),'native scroll works after child takeover');
  }
  // A slow route load cannot be cancelled by the departing sheet animation.
  await js("fixture.go('/sessions')");await sleep(700);
  await js("fixture.go('/sessions/all')");await sleep(40);
  await js("fixture.delayChat=true;window.navigation=fixture.go('/chat')");
  await sleep(800);
  assert.equal((await state()).route,'chat','animation must not override navigation to a conversation');
  await js("fixture.delayChat=false;fixture.go('/sessions/all')");await sleep(750);
  await js("document.querySelector('.sl-scroll').scrollTop=0;window.stalls.value=[]");
  // Deliberately strand a gesture: successful actions alone should be excluded, never all drags.
  await js(`const list=document.querySelector('.sl-scroll');list.addEventListener('touchmove',event=>{event.preventDefault();event.stopPropagation()},{passive:false});list.addEventListener('touchend',()=>window.noteTouchAction('unfinished test action',()=>false));`);
  await sleep(2100);await swipe(500,180);
  const recorded=await js('JSON.parse(JSON.stringify(window.stalls.value))');
  assert.equal(recorded.length,1,'a genuinely blocked scroll is still recorded');
  assert.equal(recorded[0].build,'regression-build','record identifies the running bundle');
  assert.equal(recorded[0].gestureAction,'unfinished test action');
  assert.ok(!recorded[0].inertAncestor,'hidden inert home does not imply the list is inert');
  assert.ok(!recorded[0].layers.some(layer=>layer.startsWith('inert')),'hidden inert surfaces are excluded');
  assert.match(recorded[0].moves,/^[1-9]\d* cancelled, [1-9]\d* stopped/,'cancelled moves counted even when propagation stops');
  assert.ok(recorded[0].movement.y<0,'swipe direction is preserved');
  await send('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false});await sleep(100);
  assert.equal(await js("document.querySelectorAll('[inert]').length"),0,'desktop clears mobile inert state');
  assert.deepEqual(exceptions,[],'no runtime exceptions');
  console.log(JSON.stringify({ok:true,checks:['sheet navigation','native scrolling','interrupted transition','route return and taps','child takeover releases sheet','slow conversation navigation retains ownership','no false stall','blocked scroll still captured','build and cancellation evidence','desktop cleanup']}));
});
