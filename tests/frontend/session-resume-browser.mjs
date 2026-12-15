import { browserFixture } from './browserFixture.mjs';
import assert from 'node:assert/strict';
const html=`<div id="app"></div><script type="module">
import {effectScope} from 'vue';import {createRouter,createMemoryHistory} from 'vue-router';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';import {platform} from '/src/platform/index.ts';
import {chat} from '/src/core/state/chatSlice.ts';import {beginPairing,approvePairing} from '/src/core/api/pairing.ts';
import {setConnectionScope} from '/src/core/connectionScope.ts';import {useLastConversation} from '/src/features/shell/lastConversation.ts';
registerBrowserPlatform({namespace:'restore-test',version:1});const store=platform('storage');let scope;
window.fixture={async boot(account,path){scope?.stop();const signal=beginPairing();chat.snapshot.value=null;chat.missingSessionId.value=null;
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/',redirect:'/sessions'},{path:'/sessions',name:'sessions',component:{}},{path:'/new',name:'new-chat',component:{}},{path:'/settings',name:'settings',component:{}},{path:'/s/:id',name:'chat',component:{}}]});
this.router=router;scope=effectScope();this.state=scope.run(()=>useLastConversation(router));await router.push(path);setConnectionScope(account);approvePairing(signal);},
chat,store};</script>`;
await browserFixture(html,async({js,until})=>{
  await js('fixture.boot("A","/s/alpha");');await js('fixture.chat.snapshot.value={id:"alpha"}');
  await js('fixture.boot("A","/")');await until('fixture.router.currentRoute.value.path==="/s/alpha" && !fixture.state.resuming.value','login restores last verified session');
  await js('fixture.boot("B","/")');assert.equal(await js('fixture.router.currentRoute.value.path'),'/sessions');
  await js('fixture.boot("A","/s/explicit")');assert.equal(await js('fixture.router.currentRoute.value.path'),'/s/explicit');
  await js('fixture.boot("A","/")');await until('fixture.router.currentRoute.value.path==="/s/alpha" && !fixture.state.resuming.value','unloaded links do not replace saved session');
  // Leaving to Home, New chat, or Settings clears the saved session so next launch stays at Home.
  await js('fixture.router.back()');
  await until('fixture.router.currentRoute.value.path==="/sessions"','Back from automatic resume returns to Home without opening the chat again');
  await js('fixture.boot("A","/")');assert.equal(await js('fixture.router.currentRoute.value.path'),'/sessions','closing on Home reopens at Home');
  await js('fixture.boot("A","/s/alpha");');await js('fixture.chat.snapshot.value={id:"alpha"}');
  await js('fixture.router.push("/new")');await until('fixture.router.currentRoute.value.path==="/new"','navigated to New chat');
  await js('fixture.boot("A","/")');assert.equal(await js('fixture.router.currentRoute.value.path'),'/sessions','closing on New chat reopens at Home');
  await js('fixture.boot("A","/s/alpha");');await js('fixture.chat.snapshot.value={id:"alpha"}');
  await js('fixture.router.push("/settings")');await until('fixture.router.currentRoute.value.path==="/settings"','navigated to Settings');
  await js('fixture.boot("A","/")');assert.equal(await js('fixture.router.currentRoute.value.path'),'/sessions','closing on Settings reopens at Home');
  await js('fixture.boot("A","/s/alpha");');await js('fixture.chat.snapshot.value={id:"alpha"}');
  await js('fixture.chat.missingSessionId.value="alpha";fixture.boot("A","/")');assert.equal(await js('fixture.router.currentRoute.value.path'),'/sessions');
  console.log('Login, non-session clear, account isolation, deep link priority and missing history verified');
});

// Exercise the actual Tauri listener and hash-router/sentinel choreography. Only the
// native channel and stored account are fixtures; no browser click gives user activation.
await browserFixture(`<div id="app"></div><script type="module">
import {effectScope,ref} from 'vue';import {createRouter,createWebHashHistory} from 'vue-router';
import {createBackLayers,setBackLayers} from '/src/ui/backLayers.ts';
import {useMobileBackNavigation} from '/src/features/shell/useMobileBackNavigation.ts';
import {useLastConversation} from '/src/features/shell/lastConversation.ts';
import {installSessionNavigation} from '/src/features/shell/sessionNavigation.ts';
import {beginPairing,approvePairing} from '/src/core/api/pairing.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';import {platform} from '/src/platform/index.ts';
import {setConnectionScope} from '/src/core/connectionScope.ts';
window.wishPackageDownload={};let handler,exited=0;
window.__TAURI_INTERNALS__={transformCallback:()=>1,invoke:async(cmd,args)=>{if(cmd==='plugin:app|register_listener'&&args.event==='back-button') handler=args.handler; else if(cmd==='plugin:app|exit') exited++;}};
registerBrowserPlatform({namespace:'restore-native-test',version:1});setConnectionScope('fixture');platform('storage').set('sessions.last-open.fixture','remembered');
const layers=createBackLayers(window,()=>location.hash==='#'+router.currentRoute.value.fullPath);setBackLayers(layers);
const router=createRouter({history:createWebHashHistory(),routes:[{path:'/',redirect:'/sessions'},{path:'/sessions',name:'sessions',component:{}},{path:'/sessions/all',name:'all-sessions',component:{}},{path:'/new',name:'new-chat',component:{}},{path:'/s/:id',name:'chat',component:{}}]});
const tickets=new WeakMap();router.beforeEach(async(to,from)=>{if(to.fullPath!==from.fullPath)tickets.set(to,await layers.beforeNavigation());});router.afterEach((to,from,err)=>{if(tickets.has(to))layers.afterNavigation(!err,tickets.get(to));});installSessionNavigation(router);
const grant=beginPairing(); const scope=effectScope(); const nav=scope.run(()=>{useLastConversation(router);return useMobileBackNavigation(router,ref(true),()=>'/sessions');});
await router.push('/');approvePairing(grant);
window.fixture={router,nav,back:()=>handler.onmessage({canGoBack:false}),ready:()=>!!handler,exited:()=>exited};
</script>`,async({js,until})=>{
  await until('fixture.ready() && location.hash==="#/s/remembered"','native listener is registered on restored chat');
  await js('fixture.back()');
  await until('location.hash==="#/sessions" && !fixture.nav.exitRequested.value','system Back from auto-resumed chat returns home');
  await js('fixture.back()');
  await until('fixture.nav.exitRequested.value','system Back at home asks for confirmation');
  await js('fixture.back()');
  assert.equal(await js('fixture.nav.exitRequested.value || fixture.exited()!==0'),false,'Back cancels the prompt without leaving Wish');
  await js(`(async()=>{await fixture.router.push('/sessions/all');await fixture.router.push('/s/selected');
    window.visits=[];fixture.router.afterEach((to,from,failure)=>{if(!failure)visits.push(to.path)});fixture.back()})()`);
  await until('location.hash==="#/sessions/all" && visits.length>0','native Back from selected chat returns directly to All sessions');
  assert.deepEqual(await js('visits'),['/sessions/all']);
  assert.equal(await js('fixture.nav.exitRequested.value || fixture.exited()!==0'),false,'list return does not request exit');
  await js(`(async()=>{await fixture.router.push('/new?folder=work');await fixture.router.replace('/new');fixture.back()})()`);
  await until(`location.hash==='#/sessions/all'`,'native Back from new after removing the folder returns to All sessions');
  await js(`(async()=>{await fixture.router.push('/new');await fixture.router.replace('/s/created');fixture.back()})()`);
  await until(`location.hash==='#/sessions/all'`,'native Back after creating a session returns to All sessions');
  await js(`(async()=>{await fixture.router.push('/sessions');await fixture.router.push('/new');fixture.back()})()`);
  await until(`location.hash==='#/sessions'`,'new from Home does not inherit a previous list origin');


});
