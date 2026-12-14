import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
const html = String.raw`<!doctype html><html><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,KeepAlive} from 'vue';
import {createRouter,createWebHashHistory,RouterView} from 'vue-router';
import {TooltipProvider} from 'reka-ui';
import SessionsView from '/src/features/sessions/SessionsView.vue';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {useIsMobile} from '/src/ui/composables/useMedia.ts';
import {prefs} from '/src/core/state/prefsSlice.ts';
import {sessionSearchCommands} from '/src/features/sessions/searchCommands.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/layout.css';import '/src/styles/features.css';
registerBrowserPlatform({namespace:'list-state',version:1});prefs.load();
window.fetch=async input=>new Response(JSON.stringify(String(input).includes('/folders')?[]:{items:['a','b','c',...Array.from({length:90},(_,i)=>'more-'+i)].map(id=>({kind:'session',session:{id,name:id,updated_at:Date.now(),metadata:{}},status:{phase:'Idle',running:false,config:{}}})),next:null}),{headers:{'content-type':'application/json'}});
const Blank={render:()=>h('p','Session content')};
const router=createRouter({history:createWebHashHistory(),routes:[
 {path:'/',component:SessionsView,meta:{section:'sessions'},children:[
  {path:'sessions',name:'sessions',component:Blank},{path:'sessions/all',name:'all-sessions',component:Blank},
  {path:'s/:id',name:'chat',component:Blank},{path:'s/:id/search',name:'chat-search',component:Blank}]},
 {path:'/settings',component:Blank}
]});
await router.push('/s/a');await router.isReady();
createApp({setup(){const mobile=useIsMobile();return ()=>h(TooltipProvider,{},()=>h('div',{class:mobile.value?'shell mobile':'shell desktop',style:'height:100dvh'},h(RouterView,{},({Component})=>h(KeepAlive,{},()=>h(Component)))));}}).use(router).mount('#app');
window.fixture={router,prefs,search:sessionSearchCommands(router).focusSessionSearch};
</script></body></html>`;
await browserFixture(html,async({js,until,send})=>{
 const collapsed=()=>js('document.querySelector(".sessions-split").classList.contains("sidebar-collapsed")');
 const toggle=()=>js('document.querySelector(".session-list-toggle").click()');
 const go=path=>js(`fixture.router.push(${JSON.stringify(path)})`);
 await until('!!document.querySelector(".session-list-toggle")','toggle mounted');
 assert.equal(await collapsed(),false);
 await toggle();assert.equal(await collapsed(),true);
 await go('/s/b');assert.equal(await collapsed(),false,'B defaults open');
 await toggle();await toggle();
 await go('/s/a');assert.equal(await collapsed(),true,'A restores closed');
 await go('/s/a/search');assert.equal(await collapsed(),true,'child routes retain state');
 await js('fixture.search()');assert.equal(await collapsed(),false,'search opens current session list');
 await toggle();
 await go('/settings');await go('/s/b');assert.equal(await collapsed(),false,'KeepAlive return restores B');
 await go('/s/a');assert.equal(await collapsed(),true,'KeepAlive does not overwrite A');
 await go('/sessions');assert.equal(await collapsed(),false,'home independent');
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await until('!document.querySelector(".session-list-edge")','phone layout is ready');
 // Record the actual first painted frames on Back, not just the eventual route.
 await go('/sessions/all');
 await until("document.querySelector('.content-pane').inert && document.querySelector('.sl-scroll').scrollHeight>1500",'expanded mobile list');
 await js("document.querySelector('.sl-scroll').scrollTop=560");
 await until("document.querySelector('.sl-scroll').scrollTop>=550",'list scrolled');
 const offset=await js("document.querySelector('.sl-scroll').scrollTop");
 const row = `[...document.querySelectorAll('.sl-row')].find(el=>{const b=el.getBoundingClientRect();return b.top>100&&b.bottom<innerHeight-100&&el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))})`;
 await until(`!!(${row})`,'a scrolled session row is hittable');
 await js(`(${row}).click()`);
 await until("fixture.router.currentRoute.value.name==='chat' && !document.querySelector('#session-list')",'chat opened from scrolled list');
 const frames=await js(`(async()=>{const frames=[];history.back();for(let i=0;i<80&&frames.length<12;i++){
   await new Promise(requestAnimationFrame);if(fixture.router.currentRoute.value.name!=='all-sessions')continue;
   const pane=document.querySelector('.content-pane'),list=document.querySelector('#session-list');
   frames.push({home:getComputedStyle(pane).visibility,listOpacity:+getComputedStyle(list).opacity,y:list.querySelector('.sl-scroll').scrollTop});
 }return frames})()`);
 assert.equal(frames.length,12,'Back directly reaches the list');
 assert.ok(frames.every(f=>f.home==='hidden' && f.listOpacity===1),'no home flash or sheet reopening: '+JSON.stringify(frames));
 assert.ok(frames.every(f=>Math.abs(f.y-offset)<12),'scrolled list position restored: '+JSON.stringify({offset,frames}));
 await go('/sessions');
 await go('/s/a');assert.equal(await js('fixture.prefs.sessionListCollapsed.value'),true,'mobile navigation preserves desktop choice');
 const workspaceEvent=name=>js(`document.querySelector(".sessions-split").dispatchEvent(new Event(${JSON.stringify(name)}))`);
 await workspaceEvent('workspace-open-list');
 await until('location.hash==="#/sessions/all"','mobile list opens');
 await workspaceEvent('workspace-return-chat');
 await until('location.hash==="#/s/a"','return to original chat');
 await js('history.back()');
 await until('location.hash==="#/sessions"','system Back reaches the preceding page');
 await go('/s/a');
 await workspaceEvent('workspace-open-list');
 await until('location.hash==="#/sessions/all"','reopen list');
 await go('/s/b');await go('/sessions/all');
 assert.equal(await js('document.querySelector(".sessions-split").hasAttribute("data-chat-navigation")'),false,'another session clears the previous return target');
 await go('/s/a');
 await send('Emulation.setDeviceMetricsOverride',{width:1200,height:900,deviceScaleFactor:1,mobile:false});
 await until('document.querySelector(".sessions-split").classList.contains("sidebar-collapsed")','desktop restores choice');
 // Actual sidebar navigation overrides the destination's saved collapsed state.
 await go('/s/b');
 await until(`!!document.querySelector('[data-session-id="a"] .sl-row')`,'sidebar rows');
 await js(`document.querySelector('[data-session-id="a"] .sl-row').click()`);
 await until('fixture.router.currentRoute.value.params.id==="a"&&!fixture.prefs.sessionListCollapsed.value','sidebar remains open');
 await go('/s/b');await go('/s/a');assert.equal(await collapsed(),false,'sidebar browsing persists expanded destination');
 // A rejected navigation leaves the destination's saved state untouched.
 await go('/s/c');await toggle();await go('/s/b');
 await js(`fixture.rejected=false;fixture.removeGuard=fixture.router.beforeEach(to=>to.params.id==='c'?false:undefined);fixture.removeAfter=fixture.router.afterEach((to,from,failure)=>{if(to.params.id==='c'&&failure)fixture.rejected=true});document.querySelector('[data-session-id="c"] .sl-row').click();`);
 await until('fixture.rejected','navigation rejected');
 assert.equal(await js('fixture.router.currentRoute.value.params.id'),'b');
 await js('fixture.removeGuard();fixture.removeAfter()');
 await go('/s/c');assert.equal(await collapsed(),true,'cancelled navigation does not overwrite saved state');await go('/s/b');
 // Shift selection must not navigate or change another session's saved state.
 await js(`document.querySelector('[data-session-id="c"] .sl-row').dispatchEvent(new MouseEvent("click",{bubbles:true,cancelable:true,shiftKey:true}))`);
 assert.equal(await js('fixture.router.currentRoute.value.params.id'),'b','shift click selects only');
 await go('/s/c');assert.equal(await collapsed(),true,'selection does not overwrite collapsed state');
 console.log('Left sidebar: per-session persistence, child routes, search, home, KeepAlive and mobile transition passed');
});
