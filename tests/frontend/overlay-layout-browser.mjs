// The real App shell, with isolated route bodies: cross-breakpoint and close/reopen races.
import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
const html = String.raw`<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';
import {createRouter,createMemoryHistory} from 'vue-router';
import App from '/src/App.vue';
import {beginPairing,approvePairing} from '/src/core/api/pairing.ts';
import OverlayWindow from '/src/ui/components/OverlayWindow.vue';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {applyTokens} from '/src/ui/applyTokens.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/layout.css';import '/src/styles/components.css';
registerBrowserPlatform({namespace:'wish-overlay-review',version:1});applyTokens();approvePairing(beginPairing());
const fetchOriginal=window.fetch;
window.fetch=(url,options)=>String(url).includes('/api/')?Promise.resolve(new Response(JSON.stringify({config:{providers:{fixture:{enabled:true,base_url:'http://fixture',path:'/call',auth:'none',models:{fixture:{}}}},defaults:{provider:'fixture',model:'fixture'}},revision:'fixture'}),{headers:{'content-type':'application/json'}})):fetchOriginal(url,options);
const mounts={home:0,settings:0,stats:0},draft=ref('retained draft');
const Home={setup(){mounts.home++;return()=>h('div',{id:'home-surface'},'Home');}};
const Settings={setup(){mounts.settings++;return()=>h(OverlayWindow,{title:'Settings'},()=>h('input',{id:'settings-surface',value:draft.value,onInput:event=>draft.value=event.target.value}));}};
const Stats={setup(){mounts.stats++;return()=>h(OverlayWindow,{title:'Stats'},()=>h('p',{id:'stats-surface'},'Statistics'));}};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/sessions',name:'sessions',meta:{section:'sessions'},component:Home},{path:'/settings',meta:{section:'settings'},component:Settings},{path:'/stats',meta:{section:'stats'},component:Stats}]});
await router.push('/sessions');await router.isReady();createApp(App).use(router).mount('#app');
window.fixture={router,mounts,draft};
</script></body></html>`;
await browserFixture(html, async ({ send, js, until }) => {
  await until('!!document.querySelector("#home-surface")', 'home renders');
  await js('fixture.router.push("/settings")');
  await until('!!document.querySelector("#settings-surface")', 'settings renders');
  for (const width of [899, 900, 390, 1200]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 900 });
    await until(
      `(()=>{const nodes=document.querySelectorAll('#settings-surface');return nodes.length===1&&nodes[0].getBoundingClientRect().width>0;})()`,
      'settings remains usable across breakpoint',
    );
    assert.equal(await js('fixture.mounts.settings'), 1, 'resize does not remount the settings page');
    assert.equal(await js('document.querySelector("#settings-surface").value'), 'retained draft');
  }
  await js('fixture.router.push("/sessions")');
  await js('fixture.router.push("/settings")');
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(
    await js('document.querySelectorAll("#settings-surface").length'),
    1,
    'stale close completion cannot hide a reopened route',
  );
  await js('fixture.router.push("/stats")');
  await until('!!document.querySelector("#stats-surface")', 'other overlay route renders');
  await js('fixture.router.push("/sessions")');
  await until('!document.querySelector("#stats-surface")', 'overlay finishes closing');
  assert.deepEqual(await js('fixture.mounts'), { home: 1, settings: 1, stats: 1 }, 'one instance of each route');
  assert.ok(await js('document.querySelector("#home-surface").getBoundingClientRect().width>0'));
  console.log(
    JSON.stringify({
      ok: true,
      checks: [
        'real App responsive overlay',
        'single page instances',
        'draft retention',
        'rapid close/reopen',
        'overlay switching',
        'background retention',
      ],
    }),
  );
});

// Android's padded WebView posts status and navigation surfaces separately.
await browserFixture(`<!doctype html><html data-theme="dark"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body><div id="app"></div><script>window.colors=[];window.wishSystemBars={postMessage:pair=>colors.push(pair)}</script>
<script type="module">
import {createApp,h,ref} from 'vue';
import {TooltipProvider} from 'reka-ui';
import Modal from '/src/ui/components/Modal.vue';
import IslandSidebar from '/src/ui/components/IslandSidebar.vue';
import {setAndroidSurfaceColor} from '/src/ui/androidScrim.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
const mode=ref(''),nested=ref(false);
function theme(name){
  document.documentElement.dataset.theme=name;
  setAndroidSurfaceColor(getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
}
theme('dark');
createApp({render:()=>h(TooltipProvider,{},()=>[
  h(Modal,{title:'Outer',open:!!mode.value && mode.value!=='sidebar',page:mode.value==='page',sheet:mode.value==='sheet'},()=>[
    h(Modal,{title:'Inner',open:nested.value},()=> 'Nested')]),
  h(IslandSidebar,{title:'Sidebar',open:mode.value==='sidebar',overlay:true},()=> 'Panel'),
])}).mount('#app');
window.fixture={mode,nested,theme};
</script></body></html>`, async ({send,js,until})=>{
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  const check = async (action) => {
    await js(action);
    await js(`new Promise(resolve=>setTimeout(resolve,420))`);
    return js('colors.at(-1)');
  };
  const base = '#1c1c1c,#1c1c1c';
  await until(`colors.at(-1)==='${base}'`,'initial dark surface');
  const modal = await check(`fixture.mode.value='center'`);
  const [top,bottom] = modal.split(',');
  assert.equal(top,bottom,'centered prompt dims both edges equally');
  assert.ok(Math.abs(parseInt(top.slice(1,3),16)-11)<=1,modal);
  const nested = await check(`fixture.nested.value=true`);
  assert.ok(parseInt(nested.slice(1,3),16)<parseInt(top.slice(1,3),16),'nested scrim is darker');
  assert.equal(await check('fixture.nested.value=false'),modal,'closing child restores parent');
  assert.equal(await check(`fixture.mode.value=''`),base,'last dismissal restores theme');
  assert.equal(await check(`fixture.mode.value='sheet'`),`${top},#1c1c1c`,'bottom edge continues sheet');
  const light = await check(`fixture.theme('light')`);
  assert.ok(light.endsWith(',#f6f5f2') && !light.startsWith('#f6f5f2'),light);
  assert.equal(await check(`fixture.mode.value='page'`),'#f6f5f2,#f6f5f2','opaque page covers its scrim');
  assert.equal(await check(`fixture.mode.value='sidebar'`),light,'sidebar sheet matches modal sheet');
  assert.equal(await check(`fixture.mode.value=''`),'#f6f5f2,#f6f5f2','hidden retained sidebar leaves no scrim');
  console.log('Android bar colors: centered, nested, sheet, theme, page and retained sidebar passed.');
});
