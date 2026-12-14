import { browserSession } from './browserFixture.mjs';
// Information overview and embedded history search in a real browser.
// Run: node tests/run.mjs browser info-search-browser.mjs (CHROME may override the executable).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFixtureServer as createServer } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';
import vue from '@vitejs/plugin-vue';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';import {TooltipProvider} from 'reka-ui';
import {createRouter,createMemoryHistory} from 'vue-router';
import SessionSettingsPane from '/src/features/sessions/SessionSettingsPane.vue';
import InfoPane from '/src/features/sessions/InfoPane.vue';
import {chat} from '/src/core/state/chatSlice.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/layout.css';import '/src/styles/features.css';
registerBrowserPlatform({ namespace: 'wish-webui', version: 1 });
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:{render:()=>null}}]});await router.push('/s/fixture/info');
const rawFetch=window.fetch;
const toolWrites=[];
const sessionTools={shell:true,ask_user:true,mcp:true,skills:true,sessions:true,web_search:false,image_generate:true,web_fetch:false};
window.fetch=async(input,options)=>{
 const url=String(input);const response=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
 if(url.endsWith('/defaults'))return response({session_config:{},defaults:{tools:{...sessionTools,image_generate:false,web_fetch:true,web_fetch_delivery:'command'}}});
 if(url.endsWith('/sessions/fixture/tools') && options.method==='PUT') {
   const tools=JSON.parse(options.body);toolWrites.push(tools);
   return response({session:{id:'fixture',name:'Information test',revision:2,tools},status:{phase:'Idle',config:{model:'fixture'}}});
 }
 if(url.endsWith('/config'))return response({config:{shell:{program:'',args:null}}});
 if(url.endsWith('/shells'))return response({default:{program:'/bin/sh',args:[]},shells:[]});
 if(url.endsWith('/search/providers'))return response({available:false,providers:[]});
 if(url.endsWith('/groups'))return response([]);
 if(url.endsWith('/providers'))return response({providers:[]});
 if(url.endsWith('/usage'))return response({statistics:{totals:{tokens:{}},model_attempts:0}});
 if(url.includes('/usage/'))return new Response('unavailable',{status:503});
 return rawFetch(input,options);
};
chat.sessionId.value='fixture';chat.snapshot.value={id:'fixture',name:'Information test',revision:1,phase:'idle',config:{},descriptor:{tools:sessionTools}};
let located=null;chat.locate=async(sid,seq)=>{located={sid,seq};return true;};
const initial=ref('overview'),open=ref(true),settings=ref(false);
window.fixture={open,initial,settings,toolWrites,get located(){return located;}};
createApp({render:()=>h(TooltipProvider,null,{default:()=>open.value?h(settings.value?SessionSettingsPane:InfoPane,{...(!settings.value && {initialSection:initial.value}),onClose:()=>open.value=false}):null})}).use(router).mount('#app');
</script></body></html>`;
const server = await createServer({ configFile: false, define:{__BUILD_ID__:JSON.stringify('info-search-test')}, root: process.cwd(), plugins: [vue(), {name:'pwa-fixture',resolveId(id){if(id==='virtual:pwa-register')return id;},load(id){if(id==='virtual:pwa-register')return 'export const registerSW=()=>()=>{}';}}, {
  name: 'chat-regression', configureServer(server) { server.middlewares.use('/__info_search', async (_, res) => {
    res.setHeader('content-type', 'text/html'); res.end(await server.transformIndexHtml('/__info_search', html));
  }); },
}], server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { entries: ['src/domain/settings/ToolSwitchRows.vue'], include: ['echarts/charts', 'echarts/components', 'echarts/core', 'echarts/renderers', 'vue', '@mdit/plugin-tex', '@tanstack/vue-virtual', 'dompurify', 'markdown-it', 'motion-v', 'reka-ui', 'temml', 'vue-router'] } });
await browserSession(server, async ({ port, send, js, until, click, exceptions }) => {
  await send('Runtime.enable');await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1200,height:1000,deviceScaleFactor:1,mobile:false});
  await send('Emulation.setTouchEmulationEnabled',{enabled:false});
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/__info_search`});
  await until('!!window.fixture && !!document.querySelector(".info-hero")','information overview mounted');
  assert.equal(await js('document.querySelectorAll("[role=dialog]").length'),1);
  await js('fixture.initial.value="settings"');
  await until('!!document.querySelector(".session-panel-embedded .context-actions")','settings is inside information');
  assert.equal(await js('document.querySelectorAll("[role=dialog]").length'),1,'settings must not open a second modal');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await js('fixture.initial.value="overview"');
  await until('!!document.querySelector(".info-hero") && !document.querySelector(".context-actions")?.checkVisibility()','mobile can return to overview within information');
  await js('fixture.open.value=false');await sleep(300);
  for(const width of [1280,390]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<900});
    await js('fixture.settings.value=true;fixture.open.value=true');
    await until('!!document.querySelector(".session-settings-window")','session settings mounted');
    for (const cardWidth of width === 1280 ? ['', '270px'] : ['']) {
      const buttons = await js(`(() => {
        const card = document.querySelector('.context-actions');
        card.style.width = ${JSON.stringify(cardWidth)};
        const sizes = [...card.querySelectorAll('.set-row > button')].map(button => {
          const row = button.parentElement;
          const box = button.getBoundingClientRect();
          return { width: box.width, gap: row.getBoundingClientRect().right - box.right - parseFloat(getComputedStyle(row).paddingRight) };
        });
        card.style.width = '';
        return sizes;
      })()`);
      assert.equal(buttons.length, 2);
      for (const {width: size, gap} of buttons) {
        assert.ok(size > 0 && size <= 80 && Math.abs(gap) <= 1,
          `compact/clear at ${width}px, card ${cardWidth || 'auto'}: button ${size}px, right gap ${gap}px`);
      }
    }
    const delivery = width===1280 ? 'command' : 'tool';
    const beforeWrites = await js('fixture.toolWrites.length');
    const extensions = '.session-settings-window [data-setting=extensions]';
    await until(`!!document.querySelector("${extensions}")`, 'extension entry');
    await js(`document.querySelector("${extensions}").click()`);
    await until('!!document.querySelector(".tool-settings-dialog [data-tool=web_fetch]") && !!document.querySelector(".tool-settings-dialog [data-tool=web_search]") && !!document.querySelector(".tool-settings-dialog [data-tool=image_generate]")','single extension dialog shows all three settings');
    assert.equal(await js('!!document.querySelector(".tool-settings-dialog.modal-page")'),width < 900,'mobile uses a page, desktop a dialog');
    await sleep(280);
    await writeScreenshot(send,`session-extension-tools-${width}.png`);
    await click('.tool-settings-dialog [data-tool=web_fetch] .delivery-select');
    await until(`!!document.querySelector('[data-value=${delivery}]')`,'delivery mode menu opens');
    await click(`[data-value=${delivery}]`);
    await until('!document.querySelector("[role=listbox]")','delivery option is selected');
    await js('document.querySelector(".tool-settings-dialog .modal-foot button").click()');
    await until('!document.querySelector(".tool-settings-dialog")','return to session settings');
    assert.equal(await js('fixture.toolWrites.length'),beforeWrites,'delivery edits the session draft');
    await js('document.querySelector(".session-settings-window .modal-foot .btn.primary").click()');
    await until(`fixture.toolWrites.length===${beforeWrites+1}`,'saving applies the selected delivery mode');
    assert.deepEqual(
      await js('(({web_fetch,web_fetch_delivery,image_generate})=>({web_fetch,web_fetch_delivery,image_generate}))(fixture.toolWrites.at(-1))'),
      {web_fetch:true,web_fetch_delivery:delivery,image_generate:true},
    );
    await js('document.querySelector(".session-settings-window [data-setting=builtin]").click()');
    await until('!!document.querySelector(".tool-settings-dialog [data-tool=task]")','built-in tools use the same dialog');
    assert.equal(await js('!!document.querySelector(".tool-settings-dialog [data-tool=web_fetch]")'),false,'built-in tools keep their own group');
    await js('document.querySelector(".tool-settings-dialog .modal-foot button").click()');
    await until('!document.querySelector(".tool-settings-dialog")','built-in tools return to the same settings');
    await js(`Array.from(document.querySelectorAll('.session-settings-window button')).find(button=>button.textContent.trim()==='清空').click()`);
    await until('document.querySelectorAll("[role=dialog]").length===2','clear confirmation opens above settings');
    await sleep(350);
    const box=await js(`(()=>{const el=Array.from(document.querySelectorAll('[role=dialog]')).find(el=>el.textContent.includes('清空当前上下文？'));const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,anchored:el.classList.contains('anchored-modal'),overlay:document.querySelectorAll('.modal-overlay').length}})()`);
    assert.equal(box.anchored,false,'confirmation must not inherit panel positioning');
    assert.ok(Math.abs(box.x-width/2)<2 && Math.abs(box.y-422)<2,'confirmation centered in viewport');
    assert.ok(box.overlay>0,'confirmation has modal overlay');
    await js(`Array.from(document.querySelectorAll('[role=dialog]')).find(el=>el.textContent.includes('清空当前上下文？')).querySelector('.modal-actions button').click()`);
    await until('document.querySelectorAll("[role=dialog]").length===1','cancel closes only confirmation');
    await js('fixture.open.value=false');await sleep(350);
  }
  assert.deepEqual(exceptions,[]);
  console.log(JSON.stringify({ok:true,checks:['one information surface','inline settings and mobile overview','session extension delivery and persistence','desktop/mobile confirmation centering and cancellation']}));
});
