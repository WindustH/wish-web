import { writeScreenshot } from '../artifacts.mjs';
import { browserSession } from './browserFixture.mjs';
// Isolated tool delivery settings and queue regression; never connects to a live backend.
// Run: node tests/run.mjs browser delivery-browser-regression.mjs (CHROME may override the executable).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFixtureServer as createServer } from './browserFixture.mjs';
import vue from '@vitejs/plugin-vue';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';import {TooltipProvider} from 'reka-ui';
import {deliveriesList} from '/src/core/api/endpoints.ts';
import ToolSwitchRows from '/src/domain/settings/ToolSwitchRows.vue';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {createBackLayers,setBackLayers} from '/src/ui/backLayers.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/domain/settings/settings.css';
registerBrowserPlatform({ namespace: 'wish-webui', version: 1 });setBackLayers(createBackLayers(window));
const tools=ref({shell:true,ask_user:true,web_fetch:true,web_search:true,mcp:true,skills:true,sessions:true});
const binding=()=>({modelValue:tools.value,'onUpdate:modelValue':v=>tools.value=v});
createApp({setup(){return()=>h(TooltipProvider,{},()=>h('main',{style:'padding:16px;width:min(800px,100%);margin:auto'},[
  h('div',{class:'set-card'},[h(ToolSwitchRows,binding())]),
  h('div',{class:'set-card'},[h(ToolSwitchRows,{...binding(),searchAvailable:true,extensionRows:[{key:'web_fetch',name:'Web Fetch',hint:'Read a web page'},{key:'web_search',name:'Web Search',hint:'Search the web'}]})])
]))}}).mount('#app');
window.fixture={tools};
window.readQueue=async()=>{
 const original=window.fetch,calls=[];
 window.fetch=async(input)=>{
  const url=new URL(String(input),location.href);
  let body;
  if(url.pathname.endsWith('/queue'))body={items:[12,10,11,95,98],next:5};
  else if(url.pathname.endsWith('/entries')){
   const start=Number(url.searchParams.get('start')),limit=Number(url.searchParams.get('limit'));calls.push([start,limit]);
   body={items:Array.from({length:limit},(_,i)=>({message:{User:{content:[{Text:{text:'Entry '+(start+i)}}],metadata:start+i===98?{source:'internal'}:{}}}}))};
  } else body={session:{id:'batch',name:'Batch'},status:{phase:'Idle',running:false,queue_head:0,config:{}}};
  return new Response(JSON.stringify(body),{headers:{'content-type':'application/json'}});
 };
 try{return {result:await deliveriesList('batch'),calls}}finally{window.fetch=original}
};
</script></body></html>`;
const server = await createServer({ configFile: false, root: process.cwd(), plugins: [vue(), {
  name: 'chat-regression', configureServer(server) { server.middlewares.use('/__delivery_regression', async (_, res) => {
    res.setHeader('content-type', 'text/html'); res.end(await server.transformIndexHtml('/__delivery_regression', html));
  }); },
}], server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { entries: ['src/domain/settings/ToolSwitchRows.vue'], include: ['vue', '@mdit/plugin-tex', '@tanstack/vue-virtual', 'dompurify', 'markdown-it', 'motion-v', 'reka-ui', 'temml', 'vue-router'] } });
await browserSession(server, async ({ port, send, js, until, click, exceptions }) => {
  await send('Runtime.enable');await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/__delivery_regression`});
  await until('!!window.fixture && document.querySelectorAll(".delivery-select").length===8','built-in and extension delivery settings mount');
  for(const width of [320,390,844,1100]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<900});
    await sleep(150);
    assert.ok(await js('document.documentElement.scrollWidth<=innerWidth+1'),'no horizontal overflow at '+width);
    assert.ok(await js('Array.from(document.querySelectorAll(".delivery-select")).every(el=>{const r=el.getBoundingClientRect();return r.width>=100&&r.right<=innerWidth})'),'controls fit at '+width);
    await writeScreenshot(send, '/tmp/wish-tool-delivery-'+width+'.png');
  }
  for (const [name,key] of [['Web Fetch','web_fetch'],['Blob','blob']]) {
    for (const mode of ['off','command','tool']) {
      await click(`[data-tool="${key}"] .delivery-select`);
      await until(`!!document.querySelector('[data-value="${mode}"]')`,'menu opens');
      await click(`[data-value="${mode}"]`);
      await until(mode==='off'?`fixture.tools.value.${key}===false`:`fixture.tools.value.${key} && fixture.tools.value.${key}_delivery==="${mode}"`,name+' delivery');
    }
  }
  await js('fixture.tools.value.shell=false');
  await click('[data-tool=web_fetch] .delivery-select');
  await until('document.querySelector("[data-value=command]")?.hasAttribute("data-disabled")','shell mode unavailable without shell');
  const queued=await js('window.readQueue()');
  assert.deepEqual(queued.result.items.map(item=>item.id),['12','10','11','95'],'queue order survives batched reads; internal instructions remain hidden');
  assert.deepEqual(queued.calls,[[10,3],[95,1],[98,1]],'read adjacent entries together without reading history gaps');
  assert.equal(queued.result.has_more,true);
  assert.deepEqual(exceptions,[]);
  console.log(JSON.stringify({ok:true,widths:[320,390,844,1100],checks:['delivery selectors','no horizontal overflow','shared settings styling','batched queue order and sparse ranges']}));
});
