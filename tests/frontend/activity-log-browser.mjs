import { browserSession } from './browserFixture.mjs';
// Opt-in activity recorder: privacy, request metadata and persistence.
// Run: node tests/run.mjs browser activity-log-browser.mjs (CHROME may override the executable).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFixtureServer as createServer } from './browserFixture.mjs';
import vue from '@vitejs/plugin-vue';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const html = `<!doctype html><html><meta name="viewport" content="width=device-width, initial-scale=1"><body><button id="action">Action</button><input id="input"><img id="image"><script type="module">
import {createRouter,createMemoryHistory} from 'vue-router';
import {installActivityRecorder} from '/src/domain/diagnostics/activityRecorder.ts';
import * as log from '/src/domain/diagnostics/activityStore.ts';
import {installScrollStallLog,stalls,clearStalls} from '/src/domain/diagnostics/scrollStalls.ts';
installScrollStallLog();
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:{}}]});await router.push('/sessions');
const fetchBase=window.fetch;
window.fetch=(input,init)=>String(input).includes('/diagnostic-test')?Promise.resolve(new Response('ok')):fetchBase(input,init);
window.originalFetch=window.fetch;
installActivityRecorder(router);
window.fixture={...log,router,stalls,clearStalls};
</script></body></html>`;
const server = await createServer({ configFile: false, root: process.cwd(), plugins: [vue(), {name:'pwa-stub',resolveId(id){if(id==='virtual:pwa-register')return '\0pwa-stub';},load(id){if(id==='\0pwa-stub')return 'export const registerSW=()=>()=>{}';}}, {
  name: 'chat-regression', configureServer(server) { server.middlewares.use('/__activity_regression', async (_, res) => {
    res.setHeader('content-type', 'text/html'); res.end(await server.transformIndexHtml('/__activity_regression', html));
  }); },
}], server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { entries: ['src/domain/diagnostics/activityRecorder.ts'], include: ['vue', '@mdit/plugin-tex', '@tanstack/vue-virtual', 'dompurify', 'markdown-it', 'motion-v', 'reka-ui', 'temml', 'vue-router'] } });
await browserSession(server, async ({ port, send, js, until, exceptions }) => {
  await send('Runtime.enable');await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/__activity_regression`});
  await until('!!window.fixture','recorder ready');
  assert.equal(await js('fixture.activityEnabled.value'),false,'disabled by default');
  await js('document.querySelector("#action").click()');
  assert.equal(await js('fixture.activityCount.value'),0,'disabled recorder does not observe');
  assert.equal(await js('window.fetch===window.originalFetch'),true,'disabled fetch is untouched');
  await js('fixture.setActivityEnabled(true)');
  await js(`document.querySelector('#input').value='PRIVATE_MESSAGE';document.querySelector('#input').dispatchEvent(new InputEvent('input',{bubbles:true,data:'PRIVATE_MESSAGE',inputType:'insertText'}));document.querySelector('#action').click();`);
  await js(`fetch('/diagnostic-test?token=PRIVATE_TOKEN',{method:'POST',body:'PRIVATE_BODY',headers:{authorization:'PRIVATE_AUTH'}})`);
  await js(`fixture.router.push('/sessions/all?secret=PRIVATE_ROUTE')`);
  await js(`document.querySelector('#image').src='/missing-image?token=PRIVATE_IMAGE'`);
  await until('JSON.parse(fixture.exportActivity()).records.some(r=>r.kind==="resource.error")','resource failures captured');
  const recording=await js('fixture.exportActivity()');
  assert.ok(!recording.includes('PRIVATE_'),'contents, query strings and credentials are excluded');
  const records=JSON.parse(recording).records;
  for(const kind of ['click','input','request.start','request.headers','navigation.start','navigation.finish','resource.error']) assert.ok(records.some(r=>r.kind===kind),kind);
  assert.ok(records.every(r=>r.build && r.at && r.tab),'records identify build and timing');
  await js('fixture.setActivityEnabled(false)');
  // The pane is still rendered, but hit testing bypasses it. Streaming moves
  // down while the user's upward wheel never reaches the scrolling container.
  await js(`fixture.setActivityEnabled(true);fixture.clearStalls();
    const pane=document.createElement('div');pane.className='content-pane';
    pane.style.cssText='position:fixed;left:0;top:250px;width:300px;height:200px;pointer-events:none';
    pane.innerHTML='<div class="chatlog" style="height:200px;overflow:auto"><div style="height:2000px">scroll fixture</div></div>';
    document.body.append(pane);pane.firstChild.scrollTop=500;
    window.addEventListener('wheel',()=>setTimeout(()=>pane.firstChild.scrollTop+=40,30),{once:true});`);
  await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:100,y:300,deltaY:-100,deltaX:0});
  await sleep(400);
  const evidence=await js(`JSON.parse(fixture.exportActivity()).records.filter(r=>r.kind==='wheel'||r.kind==='scroll.stall'||r.kind==='wheel.finished')`);
  assert.ok(evidence.some(r=>r.kind==='wheel'&&r.detail.deltaY===-100&&r.detail.targetInsideRegion===false));
  assert.ok(evidence.some(r=>r.kind==='scroll.stall'&&r.detail.region.ancestors.some(a=>a.pointerEvents==='none')),'auto-follow must not hide blocked upward wheel');
  assert.ok(evidence.some(r=>r.kind==='wheel.finished'&&r.detail.region.top===540));
  await js(`document.querySelector('.content-pane').remove();fixture.setActivityEnabled(false)`);
  const count=await js('fixture.activityCount.value');
  await js('document.querySelector("#action").click();fetch("/diagnostic-test")');
  assert.equal(await js('fixture.activityCount.value'),count,'disabling detaches listeners');
  assert.equal(await js('window.fetch===window.originalFetch'),true,'disabling restores fetch');
  await js('window.beforeReload = true');
  await send('Page.reload');await until('!window.beforeReload && !!window.fixture','reload');
  assert.equal(await js('fixture.activityEnabled.value'),false);
  assert.equal(await js('fixture.activityCount.value'),count,'records survive reload');
  await js('fixture.setActivityEnabled(true);for(let i=0;i<2100;i++)fixture.recordActivity("bounded",{i});fixture.flushActivity()');
  assert.equal(await js('fixture.activityCount.value'),2000,'bounded log');
  await js('fixture.setActivityEnabled(false);fixture.clearActivity()');
  assert.equal(await js('fixture.activityCount.value'),0,'clear saved logs');
  assert.deepEqual(exceptions,[]);
  console.log(JSON.stringify({ok:true,checks:['off by default','input privacy','request metadata','navigation','image failure','disable cleanup','reload persistence','bounded storage','clear','blocked wheel during auto-follow']}));
});
