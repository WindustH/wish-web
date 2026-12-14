import { browserFixture, browserSession } from './browserFixture.mjs';
// Mobile settings navigation regression; uses a local draft and never a live backend.
// Run: node tests/run.mjs browser settings-navigation-browser.mjs (CHROME may override the executable).
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createFixtureServer as createServer } from './browserFixture.mjs';
import vue from '@vitejs/plugin-vue';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref,computed,inject} from 'vue';
import {createRouter,createWebHashHistory,RouterView} from 'vue-router';
import {TooltipProvider} from 'reka-ui';
import {useMobileBackNavigation} from '/src/features/shell/useMobileBackNavigation.ts';
import {useDeviceProxyDraft} from '/src/features/settings/useDeviceProxyDraft.ts';
import {useSettingsGuard} from '/src/features/settings/useSettingsGuard.ts';
import {shortcuts} from '/src/core/state/shortcutsSlice.ts';
import {prefs} from '/src/core/state/prefsSlice.ts';
import {settingsReturnKey} from '/src/features/settings/settingsReturn.ts';
import DraftActions from '/src/ui/components/DraftActions.vue';
import Modal from '/src/ui/components/Modal.vue';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {createBackLayers,setBackLayers} from '/src/ui/backLayers.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/domain/settings/settings.css';
registerBrowserPlatform({ namespace: 'wish-webui', version: 1 });window.historyPushes=0;const nativePush=history.pushState;history.pushState=function(...args){window.historyPushes++;return nativePush.apply(this,args);};const layers=createBackLayers(window);setBackLayers(layers);
const draft=ref({name:'Original'}),source=ref(JSON.stringify(draft.value)),busy=ref(false),revision=ref('1'),opened=ref(false);let saves=0,failNext=false;
const Nested={setup(){const returns=inject(settingsReturnKey);return()=>h(Modal,{page:true,open:opened.value,title:'Nested',beforeClose:returns.confirm,onClose:()=>opened.value=false},{default:()=>h('input',{class:'input',value:draft.value.name,onInput:e=>draft.value.name=e.target.value})});}};
const Settings={setup(){
 const guard=useSettingsGuard({deviceProxy:useDeviceProxyDraft(),isMobile:ref(true),busy,serverDirty:computed(()=>JSON.stringify(draft.value)!==source.value),source,revision,accept:v=>draft.value=v.config,saveConfig:async()=>{if(failNext){failNext=false;return false;}saves++;source.value=JSON.stringify(draft.value);return true;}});
 window.fixture={draft,guard,opened,shortcuts,prefs,get saves(){return saves;},failSave:()=>{failNext=true;},go:url=>router.push(url)};
 return()=>h(TooltipProvider,{},()=>h('main',[h('header',[h('h1','Settings'),h(DraftActions)]),h('button',{id:'open',onClick:()=>opened.value=true},'Edit'),h(Nested),guard.leave.value?h('div',{id:'leave-prompt'},'Confirm'):null]));
}};
const router=createRouter({history:createWebHashHistory(),routes:[{path:'/',redirect:'/sessions'},{path:'/settings',component:Settings},{path:'/chat',component:{render:()=>h('p','Chat')}},{path:'/sessions',component:{render:()=>h('p','Home')}}]});
const tickets=new WeakMap();
router.beforeEach(async(to,from)=>{if(to.fullPath!==from.fullPath)tickets.set(to,await layers.beforeNavigation());});
router.afterEach((to,from,failure)=>{const ticket=tickets.get(to);if(ticket!=null)layers.afterNavigation(!failure,ticket);});
const app=createApp({setup(){
 const navigation=useMobileBackNavigation(router,ref(true),()=>'/sessions');
 window.navigationFixture={...navigation,router};
 return()=>h(TooltipProvider,{},()=>[h(RouterView),navigation.exitRequested.value?h(Modal,{open:true,backLayer:false,title:'Leave Wish?',onClose:()=>navigation.exitRequested.value=false},{default:()=>h('button',{id:'cancel-exit',onClick:()=>navigation.exitRequested.value=false},'Cancel')}):null]);
}}).use(router);
await router.push('/settings?section=accounts');
await router.isReady();app.mount('#app');
</script></body></html>`;
const server = await createServer({ configFile: false, root: process.cwd(), plugins: [vue(), {
  name: 'chat-regression', configureServer(server) { server.middlewares.use('/__before_wish', (_, res) => { res.setHeader('content-type', 'text/html'); res.end('<html><body>Before Wish</body></html>'); }); server.middlewares.use('/__accounts_regression', async (_, res) => {
    res.setHeader('content-type', 'text/html'); res.end(await server.transformIndexHtml('/__accounts_regression', html));
  }); },
}], server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { entries: ['src/features/settings/AccountSettings.vue'], include: ['vue', '@mdit/plugin-tex', '@tanstack/vue-virtual', 'dompurify', 'markdown-it', 'motion-v', 'reka-ui', 'temml', 'vue-router'] } });
await browserSession(server, async ({ port, send, js, until, exceptions }) => {
  await send('Runtime.enable');await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/__before_wish`});
  await until('document.body?.textContent === "Before Wish"','external browser page');
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/__accounts_regression`});
  await until('!!window.fixture','settings mounted');
  await js('fixture.shortcuts.setBrowserBlocked("print",false)');
  assert.equal(await js('fixture.guard.dirty.value'),false,'shortcuts save immediately');
  await js('fixture.guard.resolveLeave(true)');
  assert.equal(await js('fixture.shortcuts.value.value.blockedBrowser.print'),false,'discard does not reset local shortcuts');
  const original=await js('[fixture.prefs.originalImages.value,fixture.prefs.textSize.value]');
  await js('fixture.prefs.setOriginalImages(!fixture.prefs.originalImages.value);fixture.prefs.setTextSize(1.2)');
  assert.equal(await js('fixture.guard.dirty.value'),false,'local preferences do not mark server drafts dirty');
  await js('fixture.guard.resolveLeave(true)');
  assert.deepEqual(await js('[fixture.prefs.originalImages.value,fixture.prefs.textSize.value]'),[!original[0],1.2],'discard preserves display preferences');
  await js('document.querySelector("#open").click()');
  await until('!!document.querySelector(".modal-page input")','nested editor');
  await js('const input=document.querySelector(".modal-page input");input.value="Changed";input.dispatchEvent(new Event("input",{bubbles:true}))');
  await until('!!document.querySelector(".modal-page .draft-actions")','header actions appear');
  await js('document.querySelector(".modal-page .modal-head > button").click()');
  await until('!fixture.opened.value','back closes nested page');
  assert.equal(await js('fixture.guard.leave.value'),false,'nested return never prompts');
  assert.equal(await js('fixture.draft.value.name'),'Changed','nested return keeps draft');
  await js('fixture.go("/settings?section=search")');
  assert.equal(await js('fixture.guard.leave.value'),false,'category switch keeps draft without prompt');
  await js('fixture.go("/settings")');
  assert.equal(await js('fixture.guard.leave.value'),false,'settings categories share the draft');
  assert.equal(await js('fixture.guard.dirty.value'),true,'draft is still available at settings home');
  await js('document.querySelector("main header button[aria-label=保存修改]").click()');
  await until('!fixture.guard.dirty.value','explicit save clears dirty state');
  assert.equal(await js('fixture.saves'),1,'one save');
  await js('fixture.draft.value.name="Discard me"');
  await until('!!document.querySelector("main header button[aria-label=丢弃修改]")','discard action');
  await js('document.querySelector("main header button[aria-label=丢弃修改]").click()');
  assert.equal(await js('fixture.draft.value.name'),'Changed','discard restores saved draft');
  await js('fixture.draft.value.name="Save on return";void fixture.go("/chat")');
  await until('fixture.guard.leave.value','leaving settings asks once');
  await js('fixture.guard.saveAndReturn()');
  await until('!fixture.guard.leave.value && !fixture.guard.dirty.value','save and return');
  assert.equal(await js('fixture.saves'),2);
  await js('fixture.go("/settings?section=accounts")');
  await until('document.querySelector("#open")','settings reopened');
  await js('fixture.draft.value.name="Keep on failure";fixture.failSave();void fixture.go("/chat")');
  await until('fixture.guard.leave.value','leaving settings with changes prompts');
  await js('fixture.guard.saveAndReturn()');
  assert.equal(await js('fixture.guard.leave.value'),true,'failed save keeps prompt open');
  assert.equal(await js('fixture.draft.value.name'),'Keep on failure','failed save retains draft');
  assert.equal(await js('fixture.guard.dirty.value'),true);
  await js('fixture.guard.resolveLeave(false)');

  await js('fixture.draft.value.name="Save on return";void fixture.go("/settings?section=accounts")');
  await until('navigationFixture.router.currentRoute.value.query.section === "accounts"','account category');
  await js('document.querySelector("#open").click()');
  await until('!!document.querySelector(".modal-page input")','account detail before native Back');
  const armedPushes=await js('window.historyPushes');
  await js('history.back()');
  await until('!fixture.opened.value && !document.querySelector(".modal-page")','native Back closes detail');
  assert.equal(await js('navigationFixture.router.currentRoute.value.query.section'),'accounts');
  await js('history.back()');
  await until('navigationFixture.router.currentRoute.value.fullPath === "/settings"','native Back returns to settings categories');
  await js('history.back()');
  await until('navigationFixture.router.currentRoute.value.path === "/sessions"','native Back returns home');
  await js('history.back()');
  await until('!!document.querySelector("#cancel-exit")','home Back asks before leaving');
  await js('document.querySelector("#cancel-exit").click()');
  await until('!document.querySelector(".modal-overlay")','cancel exit removes overlay');
  assert.notEqual(await js('document.body.style.pointerEvents'),'none');
  await js('history.back()');
  await until('!!document.querySelector("#cancel-exit")','exit protection survives cancellation');
  await js('history.back()');
  await until('!document.querySelector(".modal-overlay")','native Back cancels exit prompt');

  assert.equal(await js('window.historyPushes'),armedPushes,'consecutive Back and parent replacements never push fresh history entries');
  assert.deepEqual(exceptions,[],'no runtime exceptions');
  await js('history.back()');
  await until('navigationFixture.exitRequested.value','confirm exit is available');
  await js('void navigationFixture.confirmExit()');
  let exited = false;
  for (let attempt=0; attempt<100; attempt++) {
    const history = await send('Page.getNavigationHistory');
    if (history.entries[history.currentIndex].url.endsWith('/__before_wish')) { exited = true; break; }
    await sleep(50);
  }
  assert.ok(exited,'confirmed exit skips internal Wish history and returns to the preceding browser page');
  console.log(JSON.stringify({ok:true,checks:['nested return keeps draft','category navigation does not prompt','settings home preserves draft','header save and discard','save and return','failed save preserves draft','native Back traverses detail/category/home','exit confirmation and cancellation release locks']}));
});

// A settings tree can leave multiple history entries behind the chat, even if the
// last one was replaced when the user closed it. Exercise Tauri Back and browser Back.
await browserFixture(`<script type="module">
import { effectScope, ref } from 'vue';
import { createRouter, createWebHashHistory } from 'vue-router';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import { chat } from '/src/core/state/chatSlice.ts';
import { createBackLayers, setBackLayers } from '/src/ui/backLayers.ts';
import { installSessionNavigation } from '/src/features/shell/sessionNavigation.ts';
import { useMobileBackNavigation } from '/src/features/shell/useMobileBackNavigation.ts';
window.wishPackageDownload = {};
let handler;
window.__TAURI_INTERNALS__ = {transformCallback:()=>1, invoke:async(cmd,args)=>{
  if(cmd==='plugin:app|register_listener' && args.event==='back-button') handler=args.handler;
}};
registerBrowserPlatform({namespace:'settings-chat-back',version:1});
const layers=createBackLayers(window,()=>location.hash==='#'+router.currentRoute.value.fullPath);
setBackLayers(layers);
const router=createRouter({history:createWebHashHistory(),routes:[
  ['/sessions','sessions'],['/sessions/all','all-sessions'],['/s/:id','chat'],
  ['/settings','settings'],['/s/:id/settings','chat-settings'],['/stats','stats'],['/data','data']
].map(([path,name])=>({path,name,component:{}}))});
const tickets=new WeakMap();
router.beforeEach(async(to,from)=>{if(to.fullPath!==from.fullPath)tickets.set(to,await layers.beforeNavigation());});
router.afterEach((to,from,err)=>{if(tickets.has(to))layers.afterNavigation(!err,tickets.get(to));});
installSessionNavigation(router);
let background='/sessions';
router.afterEach((to,from,err)=>{if(!err && to.name==='chat')background=to.fullPath;});
effectScope().run(()=>useMobileBackNavigation(router,ref(true),()=>background));
await router.push('/sessions');
const visits=[];
router.afterEach((to,from,err)=>{if(!err) visits.push(to.fullPath);});
window.fixture={router,chat,layers,visits,back:()=>handler.onmessage({canGoBack:true}),ready:()=>!!handler};
</script>`,async({js,until,send})=>{
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await until('window.fixture?.ready()', 'Android listener');
  const go = path => js(`fixture.router.push(${JSON.stringify(path)})`);
  const back = async (target, action='fixture.back()') => {
    await js(`fixture.visits.length=0;${action}`);
    await until('fixture.visits.length>0', 'Back navigated');
    assert.deepEqual(await js('fixture.visits'), [target]);
  };
  await go('/sessions/all');
  await go('/s/a');
  await go('/settings');
  await go('/settings?section=tools');
  await back('/settings');
  await back('/s/a');
  await back('/sessions/all');
  await go('/s/b');
  await go('/settings');
  await go('/s/b'); // A pre-upgrade history stack, with the settings page still behind the chat.
  await back('/sessions/all','history.back()');
  await go('/s/parent');
  await go('/s/child');
  await js(`fixture.chat.snapshot.value={id:'child',parent_id:'parent'}`);
  await back('/s/parent');
  await go('/s/child');
  await go('/s/child/settings');
  await go('/s/child');
  await back('/s/parent');
  await go('/sessions');
  await go('/s/a');
  await go('/stats');
  await go('/s/a');
  await back('/sessions','fixture.layers.keyboardBack()');
  await go('/s/a?panel=subagents');
  await go('/s/a');
  await back('/sessions');
  await go('/s/parent');
  await go('/s/child');
  await go('/data');
  await go('/s/child');
  await back('/s/parent');
  console.log('Chat Back skips stale overlays and preserves list and parent destinations');
});
