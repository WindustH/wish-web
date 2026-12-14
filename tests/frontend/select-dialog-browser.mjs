import { browserSession } from './browserFixture.mjs';
// Select portals must not dismiss the session settings that own them.
// Run: node tests/run.mjs browser select-dialog-browser.mjs (CHROME may override the executable).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFixtureServer as createServer } from './browserFixture.mjs';
import vue from '@vitejs/plugin-vue';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref,provide} from 'vue';
import {TooltipProvider} from 'reka-ui';
import ExtensionToolsSettings from '/src/features/settings/ExtensionToolsSettings.vue';
import {configDraftKey} from '/src/features/settings/useConfigDraft.ts';
import SessionPanelModal from '/src/domain/chat/SessionPanelModal.vue';
import ToolSwitchRows from '/src/domain/settings/ToolSwitchRows.vue';
import {extensionSwitchRows} from '/src/extensions/settings.ts';
import ToolSettingsDialog from '/src/domain/settings/ToolSettingsDialog.vue';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/domain/settings/settings.css';
const toolsOpen=ref(false),open=ref(true),closes=ref(0),tools=ref({shell:true});
const mode=ref('session'),initialSection=ref('image_generation'),busy=ref(false),draft=ref({defaults:{tools:{shell:true,image_generate:false}},credentials:{}});
window.fixture={toolsOpen,tools,open,closes,mode,initialSection,busy,draft};
createApp({setup(){
 provide(configDraftKey,{draft,busy,serverDirty:ref(false),providerOptions:ref([]),searchCatalog:ref([]),imageCatalog:ref([]),fetchCatalog:ref([])});
 return()=>h(TooltipProvider,{},()=>[
 h('button',{id:'anchor',style:'position:absolute;top:20px;right:20px','data-session-panel':'settings','aria-pressed':'true',onClick:()=>open.value=true},'Settings'),
 h('button',{id:'outside',style:'position:absolute;bottom:20px;left:20px'},'Outside'),
 h(SessionPanelModal,{open:open.value,title:'Session settings',onClose:()=>{closes.value++;open.value=false;}},()=>mode.value==='global'?h(ExtensionToolsSettings,{initialSection:initialSection.value,save:async()=>true,searchAvailable:true,statuses:{},statusesKnown:true,onSelected:value=>initialSection.value=value}):[
   h('button',{id:'open-tools',onClick:()=>toolsOpen.value=true},'Extension tools'),
   h(ToolSettingsDialog,{open:toolsOpen.value,title:'Extension tools',onClose:()=>toolsOpen.value=false},()=>h(ToolSwitchRows,{extensionRows:extensionSwitchRows.value,modelValue:tools.value,shortLabels:true,searchAvailable:true}))
 ])
])}}).mount('#app');
</script></body></html>`;
const server = await createServer({ configFile: false, root: process.cwd(), plugins: [vue(), {
  name: 'select-dialog-regression',
  resolveId(id){if(id==='virtual:pwa-register')return '\0review-pwa';},
  load(id){if(id==='\0review-pwa')return 'export const registerSW=()=>async()=>{};';},
  configureServer(server) { server.middlewares.use('/__select_dialog', async (_, res) => {
    res.setHeader('content-type', 'text/html'); res.end(await server.transformIndexHtml('/__select_dialog', html));
  }); },
}], server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { entries: ['src/domain/settings/ExtensionCategoryPicker.vue'], include: ['vue', '@mdit/plugin-tex', '@tanstack/vue-virtual', 'dompurify', 'markdown-it', 'motion-v', 'reka-ui', 'temml', 'vue-router'] } });
await browserSession(server, async ({ port, send, js, until, exceptions }) => {
  await send('Runtime.enable');await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1200,height:844,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/__select_dialog`});
  await until('!!document.querySelector("#open-tools")','settings mounted');
  await js('document.querySelector("#open-tools").click()');
  const trigger = '.tool-settings-dialog [data-tool=web_fetch] .control-select';
  await until(`!!document.querySelector(${JSON.stringify(trigger)})`,'extension tools dialog mounted');
  const click=async selector=>{
    const point=await js(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing '+${JSON.stringify(selector)});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
    await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
  };
  await js(`window.originalTrigger=document.querySelector(${JSON.stringify(trigger)})`);
  for (const value of ['command','tool','off']) {
    await click(trigger);
    await until('!!document.querySelector(".control-select-option")','options open');
    await sleep(300);
    assert.equal(await js('fixture.closes.value'),0,'opening the select keeps settings open');
    await click(`[data-value="${value}"]`);
    await until(value==='off'?'fixture.tools.value.web_fetch===false':`fixture.tools.value.web_fetch && fixture.tools.value.web_fetch_delivery==="${value}"`,'selection applied');
    await sleep(300);
    assert.equal(await js('fixture.closes.value'),0,'selecting an option keeps settings open');
    assert.ok(await js(`originalTrigger===document.querySelector(${JSON.stringify(trigger)})`),'picker trigger stays mounted');
    await until('document.activeElement===originalTrigger','focus returns to the picker');
  }
  const key=async (key,code)=>{
    await send('Input.dispatchKeyEvent',{type:'keyDown',key,code});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key,code});
  };
  await key('Enter','Enter');
  await until('!!document.querySelector(".control-select-option")','keyboard opens picker');
  await until('document.activeElement?.dataset.value==="off"','selected item focused');
  await key('ArrowDown','ArrowDown');
  await until('document.activeElement?.dataset.value==="command"','keyboard moves selection');
  await key('Enter','Enter');
  await until('fixture.tools.value.web_fetch_delivery==="command" && document.activeElement===originalTrigger','keyboard selection restores focus');
  assert.equal(await js('fixture.closes.value'),0,'keyboard selection keeps settings open');
  await click(trigger);
  await until('!!document.querySelector(".control-select-option")','reopen for Escape');
  await key('Escape','Escape');
  await until('!document.querySelector(".control-select-option")','Escape closes the picker');
  assert.equal(await js('fixture.closes.value'),0,'Escape in picker does not close settings');
  assert.equal(await js('fixture.toolsOpen.value'),true,'Escape in picker keeps the tool dialog open');
  await click('#outside');
  await until('!fixture.toolsOpen.value && !document.querySelector(".tool-settings-dialog")','outside click dismisses the tool dialog first');
  assert.equal(await js('fixture.closes.value'),0,'parent settings stay open');
  await click('#outside');
  await until('fixture.closes.value===1 && !fixture.open.value','outside click still dismisses settings');
  await sleep(350);
  await js('fixture.mode.value="global";fixture.open.value=true');
  await until('!!document.querySelector(".image-generation-settings")','global deep link opens category');
  for(const width of [1100,390]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<700});
    await js('fixture.initialSection.value=undefined');
    await until('document.querySelectorAll(".extension-categories .settings-link").length===3','consistent category navigation');
    await sleep(350);
    await js('document.querySelector(".extension-categories .settings-link:nth-child(3)").scrollIntoView({block:"center"})');
    await click('.extension-categories .settings-link:nth-child(3)');
    await until('fixture.initialSection.value==="search" && !!document.querySelector(".extension-tools-settings .settings-link")','category shows permission shortcut');
    assert.equal(await js('document.querySelectorAll(".extension-tools-settings .delivery-select").length'),0,'no duplicate delivery editor');
    assert.equal(await js('fixture.closes.value'),1,'global category switch keeps panel open');
  }
  assert.deepEqual(exceptions,[]);
  console.log(JSON.stringify({ok:true,checks:['shared extension dialog','stable picker and restored focus','keyboard selection','Escape closes only picker','outside click dismisses one layer at a time','global category and permission split','mobile category navigation']}));
});
