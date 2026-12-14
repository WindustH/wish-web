import { writeScreenshot } from '../artifacts.mjs';
import { browserSession } from './browserFixture.mjs';
// Debug settings layout and dedicated detail windows.
// Run: node tests/run.mjs browser debug-windows-browser.mjs (CHROME may override the executable).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFixtureServer as createServer } from './browserFixture.mjs';
import vue from '@vitejs/plugin-vue';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h} from 'vue';import {TooltipProvider} from 'reka-ui';
import {createRouter,createMemoryHistory} from 'vue-router';
import {workStatusExamples} from '/src/features/debug/workStatusExamples.ts';
import {stylePreviewFixtures} from '/src/features/debug/stylePreviewFixtures.ts';
window.expectedStates=Object.keys(workStatusExamples());window.sampleIds=stylePreviewFixtures().map(s=>s.id);
import DebugSettings from '/src/features/debug/DebugSettings.vue';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {stalls} from '/src/domain/diagnostics/scrollStalls.ts';
registerBrowserPlatform({ namespace: 'wish-webui', version: 1 });
stalls.value=[{at:'2026-10-26T00:00:00Z',kind:'wheel',route:'#/s/test',target:'button.'+'selector'.repeat(90),layers:[],build:'fixture'}];
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';import '/src/domain/settings/settings.css';
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/',component:{render:()=>null}}]});
createApp({render:()=>h(TooltipProvider,{},()=>h('main',{style:'width:100%;max-width:736px;margin:24px auto;padding:16px'},h(DebugSettings)))}).use(router).mount('#app');
</script></body></html>`;
const server = await createServer({ configFile: false, define:{__BUILD_ID__:JSON.stringify('fixture')}, root: process.cwd(), plugins: [vue(), {name:'pwa-fixture',resolveId(id){if(id==='virtual:pwa-register')return id;},load(id){if(id==='virtual:pwa-register')return 'export const registerSW=()=>()=>{}';}}, {
  name: 'chat-regression', configureServer(server) { server.middlewares.use('/__debug_windows', async (_, res) => {
    res.setHeader('content-type', 'text/html'); res.end(await server.transformIndexHtml('/__debug_windows', html));
  }); },
}], server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { entries: ['src/features/debug/StylePreview.vue'], include: ['vue', '@mdit/plugin-tex', '@tanstack/vue-virtual', 'dompurify', 'markdown-it', 'motion-v', 'reka-ui', 'temml', 'vue-router'] } });
await browserSession(server, async ({ port, send, js, until, exceptions }) => {
  await send('Runtime.enable');await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/__debug_windows`});
  await until('!!document.querySelector("#settings-debug-styles")','debug settings mounted');
  assert.equal(await js('!!document.querySelector(".style-preview, .stall-list, [role=dialog]")'),false,'details are initially closed');

  for (const width of [390, 1200]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width===390});
    for (const theme of ['dark','light']) {
      await js(`document.documentElement.dataset.theme='${theme}'`);
      await sleep(100);
      assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'),true,'page fits viewport');
      assert.equal(await js('document.querySelectorAll(".debug-preview-links .set-card .settings-page-link").length'),3,'three keymap-style preview entries');

      await writeScreenshot(send, `.cache/debug-settings/${width}-${theme}.png`);
    }
  }
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  for (const entry of ['icons','diagnostics']) {
    await js(`document.querySelector('#settings-debug-${entry} button').click()`);
    await until('!!document.querySelector("[role=dialog]")','detail opens');
    assert.equal(await js('!!document.querySelector(".debug-detail-window.modal-page .modal-head > button")'),true,'mobile details have a page header with back button');
    assert.equal(await js('Math.round(document.querySelector(".debug-detail-window").getBoundingClientRect().width)===innerWidth'),true,'mobile detail fills viewport');
    if (entry==='icons') {
      await until('document.querySelectorAll(".state-gallery figure svg").length===expectedStates.length && expectedStates.every(id=>document.querySelector(".state-gallery [data-state="+id+"] svg"))','all session glyphs in icon library');
      assert.ok(await js('document.querySelector(".state-gallery .glyph-beads").getAnimations({subtree:true}).length===3'));
      assert.ok(await js('document.querySelector(".state-gallery [data-state=prepare]").getAnimations({subtree:true}).length>=3'));
    }
    await js('document.querySelector(".debug-detail-window .modal-head > button, .debug-detail-window .dialog-toolbar button").click()');
    await until('!document.querySelector("[role=dialog]")','detail closes');
  }

  assert.equal(await js('document.querySelector("#activity-debug-enabled").getAttribute("aria-checked")'), 'false', 'debug mode defaults off');
  await js('document.querySelector("#activity-debug-enabled").click()');
  await until('document.querySelector("#activity-debug-enabled").getAttribute("aria-checked")==="true"','enable debug mode');
  await js('document.querySelector("#settings-debug-activity button[aria-haspopup=dialog]").click()');
  await until('!!document.querySelector(".activity-preview")','activity export panel');
  await js('document.querySelector(".debug-detail-window .modal-head > button, .debug-detail-window .dialog-toolbar button").click()');
  await until('!document.querySelector("[role=dialog]")','close log panel');
  await js('document.querySelector("#activity-debug-enabled").click()');
  await js(`document.querySelector('#settings-debug-scroll button').click()`);
  await until('!!document.querySelector("[role=dialog] .stall-list")','stalls open in dedicated dialog');
  assert.equal(await js('document.querySelectorAll(".stall-list li").length'),1);
  await js("document.querySelector('.stall-list button').click()");
  await until("!!document.querySelector('.stall-detail.modal-page .stall-fields')","mobile stall detail page");
  assert.equal(await js("document.querySelector('.stall-detail .modal-body').scrollWidth<=innerWidth"),true,"long technical fields wrap");
  await writeScreenshot(send, '.cache/debug-settings/stall-detail-mobile.png');
  await js("document.querySelector('.stall-detail .modal-head button').click()");
  await until("!document.querySelector('.stall-detail') && !!document.querySelector('.stall-list')","back to stall list");
  await writeScreenshot(send, '.cache/debug-settings/stall-list-mobile.png');
  await js(`document.querySelector('.debug-detail-window .modal-head > button, .debug-detail-window .dialog-toolbar button').click()`);
  await until('!document.querySelector("[role=dialog]")','close stalls');
  await js(`document.querySelector('#settings-debug-styles button').click()`);
  await until('document.querySelectorAll("[role=dialog] [data-preview-open]").length===17+sampleIds.length && sampleIds.every(id=>document.querySelector("[role=dialog] [data-preview-open="+id+"]"))','style preview opens in dedicated dialog');
  await js(`document.querySelector('[data-preview-open=stacked-files]').click()`);
  await until('!!document.querySelector("[data-preview=stacked-files] button")','sample mounted in compact dialog');
  await js(`document.querySelector('[data-preview=stacked-files] button').click()`);
  await until('document.querySelectorAll("[role=dialog]").length===3','file detail opens over style preview');
  await js(`document.querySelector('.file-changes-heading button').click()`);
  await until('document.querySelectorAll("[role=dialog]").length===2','closing detail preserves preview');
  await js('document.querySelector(".style-sample-window .sample-close").click()');
  await until('document.querySelectorAll("[role=dialog]").length===1','return to gallery');
  await js(`document.querySelector('.debug-detail-window .modal-head > button, .debug-detail-window .dialog-toolbar button').click()`);
  await until('!document.querySelector("[role=dialog]")','closing preview returns to settings');
  await send('Emulation.setDeviceMetricsOverride',{width:1200,height:844,deviceScaleFactor:1,mobile:false});
  await js(`window.previewRequests=[];const original=window.fetch;window.fetch=(url,options)=>{if(new URL(url,location.href).pathname.startsWith('/api/')){window.previewRequests.push([String(url),options?.method]);return Promise.resolve(new Response(JSON.stringify({presets:[]}),{headers:{"Content-Type":"application/json"}}));}return original(url,options);};document.querySelector('#settings-debug-onboarding button').click()`);
  await until('!!document.querySelector(".setup-preview-window .setup-row")','walkthrough modal loads');
  assert.ok(await js('document.querySelector(".setup-preview-window").getBoundingClientRect().width < innerWidth*.8'));
  await js('document.querySelector(".setup-preview-window .setup-row").click()');
  await until('!!document.querySelector(".setup-auth, .setup-form button[type=submit]")','auth page');
  await js('document.querySelector(".setup-form button[type=submit]").click()');
  await until('!!document.querySelector(".setup-models [role=radio]")','model page without credentials');
  await js('document.querySelector(".setup-models [role=radio]").click()');
  await js('document.querySelector(".setup-footer .btn.primary").click()');
  await until('!document.querySelector(".setup-preview-window")','walkthrough finishes back in settings');
  assert.ok(await js('previewRequests.length===3 && previewRequests.every(([url,method])=>(method??"GET")==="GET" && ["/api/provider-presets","/api/search-presets","/api/fetch-presets"].includes(new URL(url,location.href).pathname))'),'preview only reads the model, search and fetch catalogs');
  await js(`document.querySelector('#settings-debug-scroll button').click()`);
  await until('!!document.querySelector("[role=dialog] .stall-list")','desktop stalls dialog');
  assert.equal(await js('!!document.querySelector(".debug-detail-window.modal-page")'),false,'desktop retains compact dialog');
  assert.deepEqual(exceptions,[]);
  console.log(JSON.stringify({ok:true,checks:['default collapsed','dedicated stalls window','dedicated preview window','nested file detail closes independently','mobile and desktop']}));
});
