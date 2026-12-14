import { writeScreenshot } from '../artifacts.mjs';
import { browserSession } from './browserFixture.mjs';
// Isolated account and fetch settings regression; uses synthetic credentials, never a live backend.
// Run: node tests/run.mjs browser accounts-browser-regression.mjs (CHROME may override the executable).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFixtureServer as createServer } from './browserFixture.mjs';
import vue from '@vitejs/plugin-vue';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref,provide} from 'vue';
import {TooltipProvider} from 'reka-ui';
import {createRouter,createMemoryHistory} from 'vue-router';
import ExtensionToolsSettings from '/src/features/settings/ExtensionToolsSettings.vue';
import ToolSettings from '/src/features/settings/ToolSettings.vue';
import AccountSettings from '/src/features/settings/AccountSettings.vue';
import ProcessDetailBody from '/src/features/sessions/entries/ProcessDetailBody.vue';
import ImageGenerationSettings from '/src/features/settings/ImageGenerationSettings.vue';
import SearchSettings from '/src/features/settings/SearchSettings.vue';
import FetchSettings from '/src/features/settings/FetchSettings.vue';
import {configDraftKey} from '/src/features/settings/useConfigDraft.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {createBackLayers,setBackLayers} from '/src/ui/backLayers.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/domain/settings/settings.css';
registerBrowserPlatform({ namespace: 'wish-webui', version: 1 });setBackLayers(createBackLayers(window));
const draft=ref({accounts:{shared:{name:'Shared account',preset:'deepseek',api_key:'<redacted>',credentials:{refresh_token:'<redacted>'},credentials_env:{},proxy_enabled:true}},providers:{model:{credential_id:'shared'}},search:{providers:{}},fetch:{order:[],providers:{}}});
const catalog=ref({presets:[{id:'deepseek',provider:'DeepSeek',protocols:['deepseek_chat'],variants:{deepseek_chat:{protocol:'deepseek_chat',base_url:'https://api.deepseek.com'}},required_credentials:[],optional_credentials:[]}]});
const searchCatalog=ref([{id:'tavily',name:'Tavily',brand:'Tavily',key:'required'},{id:'jina',name:'Jina',brand:'Jina',key:'required'},{id:'tavily_keyless',name:'Tavily Free',key:'none'}]);
const imageCatalog=ref(${JSON.stringify(JSON.parse(await readFile(new URL('./fixtures/image-presets.json', import.meta.url),'utf8')))});
const mode=ref('accounts'),extensionSection=ref('');const saveConfig=async()=>true;
const fetchCatalog=ref([{id:'deepseek_fetch',name:'DeepSeek',key:'required',base_url:'https://api.deepseek.com'},{id:'zai_reader',name:'Z.AI',key:'required'},{id:'jina_reader',name:'Jina Reader',key:'optional'},{id:'codex_fetch',name:'ChatGPT / Codex',key:'required'}]);
function generatorHistoryPreview(){
  const artifact={id:'a'.repeat(64),mime_type:'image/png',path:'/history/output.png',byte_count:100};
  const video={job_id:'history-video',kind:'video',provider:'fixture',model:'history-video-model',status:'running',artifacts:[]};
  const entry=(tool_name,output)=>{
    const result={status:'success',output};
    const payload={tool_name,result,content:[{type:'text',text:JSON.stringify(result,null,2)}]};
    return h(ProcessDetailBody,{session:'fixture',step:{kind:'entry',entry:{payload}}});
  };
  return h('div',{class:'generator-history'},[
    entry('image_generate',{model:'history-image-model',images:[artifact,{...artifact,id:'invalid'}]}),
    h('div',{class:'legacy-media-history'},[
      entry('audio_transcribe',{model:'history-asr-model',text:'Saved transcript',transcript:{...artifact,id:'e'.repeat(64)}}),
      entry('video_generate',video),
      entry('xai_speech',{jobs:[{...video,job_id:'history-audio',kind:'speech'}]}),
    ]),
  ]);
}
function novelaiPreview(){return h(ProcessDetailBody,{session:'fixture',step:{kind:'block',block:{type:'tool_call',name:'novelai_generate',arguments:{prompt:'A referenced character in a snowy forest',service:'novelai-main',source_image:'b'.repeat(64),references:[{image:'c'.repeat(64),kind:'character',strength:0.8,fidelity:1},{image:'d'.repeat(64),kind:'style',strength:0.4,fidelity:0.7}],parameters:{width:1024,negative_prompt:'blur, low quality',sampler:'k_euler_ancestral',noise_schedule:'karras',cfg_rescale:0,dynamic_thresholding:false,character_prompts:[{prompt:'girl, red coat',negative_prompt:'blue coat',centers:[{x:0.25,y:0.5}]},{prompt:'girl, blue coat',centers:[{x:0.75,y:0.5}]}]}}}},relatedResult:{kind:'entry',entry:{payload:{tool_name:'novelai_generate',result:{status:'success',output:{model:'nai-diffusion-4-5-full',images:[{id:'a'.repeat(64),mime_type:'image/png',path:'/fixture/result.png'}]}}}}}});}
function bflPreview(fill){const name=fill?'bfl_fill':'bfl_generate';return h(ProcessDetailBody,{session:'fixture',step:{kind:'block',block:{type:'tool_call',name,arguments:{prompt:fill?'Replace the masked jacket with a red coat':'Reference-guided product photograph',...(fill?{}:{service:'bfl-main'}),...(fill?{source_image:'b'.repeat(64),mask:'c'.repeat(64)}:{reference_images:['b'.repeat(64),'https://example.com/reference.png']}),parameters:fill?{steps:30,guidance:40}:{seed:42,output_format:'png'}}}},relatedResult:{kind:'entry',entry:{payload:{tool_name:name,result:{status:'success',output:{model:fill?'flux-pro-1.0-fill':'flux-2-pro',images:[{id:'a'.repeat(64),mime_type:'image/png',path:'/fixture/flux.png'}]}}}}}});}
createApp({setup(){provide(configDraftKey,{draft,busy:ref(false),serverDirty:ref(false),providerOptions:ref([]),catalog,searchCatalog,fetchCatalog,imageCatalog,saveConfig,load:async()=>true});return()=>h(TooltipProvider,{},()=>h('main',{style:'padding:16px;width:min(800px,100vw);margin:auto'},[h('h1','Settings fixture'),mode.value==='extensions'?h(ExtensionToolsSettings,{initialSection:extensionSection.value,onSelected:value=>extensionSection.value=value,save:saveConfig,searchAvailable:true,statuses:{},statusesKnown:true}):mode.value==='builtin-tools'?h(ToolSettings,{config:draft.value,shells:null,busy:false,searchAvailable:true}):mode.value.startsWith('bfl:')?bflPreview(mode.value==='bfl:fill'):mode.value==='novelai'?novelaiPreview():mode.value==='generator-history'?generatorHistoryPreview():mode.value==='images'?h(ImageGenerationSettings):mode.value==='accounts'?h(AccountSettings):mode.value==='search'?h(SearchSettings,{config:draft.value,models:[],presets:[{id:'chatgpt',name:'ChatGPT',brand:'OpenAI'}],statuses:{chatgpt:{available:true}},statusesKnown:true,save:saveConfig,busy:false,dirty:false}):h(FetchSettings,{save:saveConfig})]));}}).use(createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:{render:()=>null}}]})).mount('#app');
window.fixture={draft,mode,extensionSection};
</script></body></html>`;
let retiredRequests = 0;
const server = await createServer({ configFile: false, root: process.cwd(), plugins: [vue(), {
  name: 'chat-regression',
  resolveId(id) { if(id==='virtual:pwa-register') return '\0fixture-pwa-register'; },
  load(id) { if(id==='\0fixture-pwa-register') return 'export const registerSW = () => async () => {};'; },
  configureServer(server) {
    server.middlewares.use('/api', (req,res,next)=>{
      if (/^\/sessions\/fixture\/media\//.test(req.url ?? '')) { retiredRequests++; res.statusCode=404; res.end(); return; }
      if(/^\/sessions\/fixture\/blobs\/[a-f0-9]{64}(?:\/image\?width=(?:384|768|1536))?$/.test(req.url ?? '')) {res.setHeader('Content-Type','image/png');res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a9sAAAAASUVORK5CYII=','base64'));return;}
      next();
    });
    server.middlewares.use('/__accounts_regression', async (_, res) => {
    res.setHeader('content-type', 'text/html'); res.end(await server.transformIndexHtml('/__accounts_regression', html));
  }); },
}], server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { entries: ['src/features/settings/AccountSettings.vue'], include: ['vue', '@mdit/plugin-tex', '@tanstack/vue-virtual', 'dompurify', 'highlight.js/lib/common', 'highlight.js/lib/languages/dockerfile', 'highlight.js/lib/languages/powershell', 'markdown-it', 'motion-v', 'reka-ui', 'temml', 'vue-router'] } });
await browserSession(server, async ({ port, send, js, until, exceptions }) => {
  async function decodeImages(selector, count) {
    const figures=`document.querySelectorAll(${JSON.stringify(selector)})`;
    await until(`${figures}.length===${count}`,'expected image previews mount');
    for(let i=0;i<count;i++) {
      await js(`${figures}[${i}].scrollIntoView({block:'center'})`);
      await until(`${figures}[${i}].querySelector('img')?.naturalWidth>0`,'nearby preview decodes');
    }
  }
  await send('Runtime.enable');await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/__accounts_regression`});
  await until('!!window.fixture && !!document.querySelector(".provider-add")','accounts mount');
  await js(`fixture.draft.value.accounts.shared.name='Deepseek';document.documentElement.style.setProperty('--text-size','1.25')`);
  const rowFits=await js(`(()=>{const label=document.querySelector('.settings-item-phone-identity'),tags=label.querySelector('.account-service-tags');const r=document.createRange();r.selectNodeContents(label.firstChild);return r.getClientRects().length===1 && tags.getBoundingClientRect().top>=r.getBoundingClientRect().bottom-1})()`);
  assert.ok(rowFits,'account service tags sit below the unbroken name at enlarged text size');
  await js("fixture.draft.value.accounts.shared.name='Shared account';document.documentElement.style.removeProperty('--text-size')");
  await js('document.querySelector(".provider-add").click()');
  await until('!!document.querySelector("[data-choice-key=tavily]")','search account offered');
  assert.ok(await js('!!document.querySelector("[data-choice-key=jina_reader]")'),'reader account offered');
  assert.equal(await js('!!document.querySelector("[data-choice-key=tavily_keyless]")'),false,'keyless service is not an account');
  await js('document.querySelector("[data-choice-key=tavily]").click()');
  await until('!!document.querySelector(".account-form")','search account editor');
  assert.equal(await js('fixture.draft.value.accounts.tavily.preset'),'tavily','search account retains platform');
  assert.ok(await js('document.querySelector(".account-form .control-select").textContent.includes("Tavily")'),'editor recognizes search platform');
  await js('history.back()');
  await until('!document.querySelector(".account-form")','close search account editor');
  async function pickerOnly() {
    assert.equal(await js(`Array.from(document.querySelectorAll('.account-picker button')).every(b=>b.matches('.control-select')||/解除关联|Unlink account/.test(b.getAttribute('aria-label')||''))`),true,'service account controls only select and unlink');
    assert.equal(await js('!!document.querySelector(".account-editor")'),false);
  }
  async function createOnAccountsPage(preset, width) {
    await js('fixture.mode.value="accounts"');
    await until('!!document.querySelector(".account-list .provider-add")','account management');
    await js('document.querySelector(".account-list .provider-add").click()');
    await until('!!document.querySelector(".picker-search input")','search account platforms');
    await js(`(()=>{const e=document.querySelector('.picker-search input');e.value=${JSON.stringify(preset)};e.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await until(`!!document.querySelector('[data-choice-key=${preset}]')`,'create account of requested type');
    await js(`document.querySelector('[data-choice-key=${preset}]').click()`);
    if(width>=900)await js('document.querySelector(".picker-dialog-actions .primary").click()');
    await until('!!document.querySelector(".account-form")','account editor on Accounts page');
  }
  for(const width of [390,1100]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<700});
    await js('fixture.mode.value="accounts"');
    await until('!!document.querySelector(".provider-add")','accounts page');
    assert.ok(await js('!!document.querySelector(".settings-item-mark .provider-icon")'),'account has a brand icon');
    if(width>=900) assert.equal(await js('document.querySelector(".settings-item-actions button[aria-label^=编辑], .settings-item-actions button[aria-label^=Edit]").textContent.trim()'),'','edit action is an icon');
    await sleep(400);
    await writeScreenshot(send, '/tmp/wish-accounts-list-'+width+'.png');
    await js('document.querySelector(".settings-item-row, .settings-item-actions button[aria-label^=编辑], .settings-item-actions button[aria-label^=Edit]").click()');
    await until('!!document.querySelector(".account-form")','account editor');
    assert.equal(await js('document.querySelector(".account-form input[type=password]").value'),'', 'stored secrets stay hidden');
    assert.match(await js('document.querySelector(".account-form input[aria-describedby]").placeholder'), /已保存，留空保持不变|Saved; leave empty to keep/, 'saved key explains the empty field');
    await js('document.querySelector(".account-form .setting-help-icon").click()');
    await until('document.querySelector(".setting-help-popup")?.textContent.match(/留空|empty/)','saved key explains retention on demand');
    await js('document.querySelector(".account-form .setting-help-icon").click()');
    await js('for(const input of document.querySelectorAll(".account-form input[type=password]")){input.value="replacement";input.dispatchEvent(new Event("input",{bubbles:true}));input.value="";input.dispatchEvent(new Event("input",{bubbles:true}));}');
    assert.equal(await js('fixture.draft.value.accounts.shared.api_key'),'<redacted>','erased key replacement retains saved key');
    assert.equal(await js('fixture.draft.value.accounts.shared.credentials.refresh_token'),'<redacted>','erased credential replacement retains saved token');
    assert.ok(await js('document.documentElement.scrollWidth<=innerWidth+1'),'account editor fits width');
    await js('history.back()');
    await until('!document.querySelector(".account-form")','back closes account editor');
    await createOnAccountsPage('novelai',width);
    assert.ok(await js('document.querySelector(".account-form").textContent.includes("Persistent API Token")'),'NovelAI token label on account management page');
    await js('history.back()');
    await until('!document.querySelector(".account-form")','back closes account editor');
    await js('fixture.mode.value="images"');
    await until('!!document.querySelector(".image-generation-settings .provider-add")','image generation settings');
    await js('document.querySelector(".image-generation-settings .provider-add").click()');
    await until('!!document.querySelector(".picker-search input")','image search');
    await js('(()=>{const input=document.querySelector(".picker-search input");input.value="NovelAI";input.dispatchEvent(new Event("input",{bubbles:true}));})()');
    await until('!!document.querySelector("[data-choice-key=novelai_images]")','image preset picker');
    await js('document.querySelector("[data-choice-key=novelai_images]").click()');
    if(width>=900) await js('document.querySelector(".picker-dialog-actions .primary").click()');
    await until('!!document.querySelector(".image-editor")','image service editor');
    assert.ok(await js('document.documentElement.scrollWidth<=innerWidth+1'),'image editor fits viewport');
    await pickerOnly();
    await js('document.querySelector(".image-editor .account-picker .control-select").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowDown",bubbles:true}))');
    await until('!!document.querySelector(".control-select-option[data-value=novelai]")','existing NovelAI account available');
    await js('document.querySelector(".control-select-option[data-value=novelai]").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}))');
    assert.ok(await js('Object.values(fixture.draft.value.image_generation.providers).every(p=>p.credential_id && p.model==="nai-diffusion-4-5-full")'),'image service links account and model');
    await js('history.back()');
    await until('!document.querySelector(".image-editor")','close image editor');
    await createOnAccountsPage('volcengine_visual',width);
    assert.ok(await js('(()=>{const text=document.querySelector(".account-form").textContent;return text.includes("Access Key ID (AK)")&&text.includes("Secret Access Key (SK)")&&(text.includes("临时安全令牌")||text.includes("Session token"))&&!text.includes("API Key / Access token")})()'),'visual AK/SK fields without bearer token');
    assert.ok(await js('document.documentElement.scrollWidth<=innerWidth+1'),'visual credentials fit viewport');
    await sleep(450);
    await writeScreenshot(send, '/tmp/wish-visual-account-'+width+'.png');
    await js('history.back()');await until('!document.querySelector(".account-form")','close visual account');
    await js('fixture.mode.value="fetch"');
    await until('!!document.querySelector(".fetch-list .provider-add")','fetch page');
    await js('document.querySelector(".fetch-list .provider-add").click()');
    await until('!!document.querySelector("[data-choice-key=deepseek_fetch]")','branded fetch picker');
    assert.ok(await js('!!document.querySelector("[data-choice-key=deepseek_fetch] .provider-icon")'),'preset has a brand icon');
    await sleep(400);
    await writeScreenshot(send, '/tmp/wish-fetch-picker-'+width+'.png');
    await js('document.querySelector("[data-choice-key=deepseek_fetch]").click()');
    if(width>=900) await js('document.querySelector(".picker-dialog-actions .primary").click()');
    await until('!!document.querySelector(".fetch-form")','fetch editor');
    assert.ok(await js('document.documentElement.scrollWidth<=innerWidth+1'),'fetch editor fits width');
    await js('document.querySelector(".account-picker .control-select").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowDown",bubbles:true}))');
    await until('!!document.querySelector(".control-select-option[data-value=shared]")','real account options');
    assert.equal(await js('!!document.querySelector(".control-select-option[data-value=none]")'),false,'placeholder is not an account option');
    await js('document.querySelector(".control-select-option[data-value=shared]").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}))');
    await until('!!document.querySelector(".account-picker button[aria-label=解除关联]")','linked account');
    await js('document.querySelector(".account-picker button[aria-label=解除关联]").click()');
    await until('document.querySelector(".account-picker .control-select").textContent.includes("选择账户")','unlink restores placeholder');
    await pickerOnly();
    await js('history.back()');
    await until('!document.querySelector(".fetch-form")','back closes fetch editor');
    await js('fixture.draft.value.fetch={order:["first","second"],providers:{first:{preset:"deepseek_fetch",enabled:true,proxy_enabled:true},second:{preset:"codex_fetch",enabled:true,proxy_enabled:true}}}');
    await until('document.querySelectorAll(".fetch-list .ordered-settings-list .settings-item").length===2','sortable readers');
    await sleep(400);
    await send('Emulation.setTouchEmulationEnabled',{enabled:width<900});
    await until(`matchMedia('(pointer: coarse)').matches === ${width<900}`,'drag pointer mode');
    const selector=width<900?'.settings-item-grip':'.settings-item-heading';
    const points=await js(`Array.from(document.querySelectorAll('.fetch-list .ordered-settings-list ${selector}')).map(el=>{const r=el.getBoundingClientRect();return {x:widthPlaceholder<900?r.x+r.width/2:r.x+90,y:r.y+r.height/2};})`.replace('widthPlaceholder',String(width)));
    const [from,to]=points;
    if(width<900) await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[from]});
    else { await send('Input.dispatchMouseEvent',{type:'mouseMoved',...from}); await send('Input.dispatchMouseEvent',{type:'mousePressed',...from,button:'left',clickCount:1}); }
    for(let step=1;step<=12;step++) {
      const point={x:from.x,y:from.y+(to.y-from.y)*step/12};
      await send(width<900?'Input.dispatchTouchEvent':'Input.dispatchMouseEvent',width<900?{type:'touchMove',touchPoints:[point]}:{type:'mouseMoved',...point,buttons:1});
      await sleep(25);
    }
    if(width<900) await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    else await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:from.x,y:to.y,button:'left',clickCount:1});
    await until('fixture.draft.value.fetch.order.join(",")==="second,first"','drag updates provider priority');
    assert.equal(await js('!!document.querySelector(".fetch-form")'),false,'drag does not open editor');

  }
  for(const width of [320,390,844]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
    await js('fixture.draft.value.search={order:["chatgpt"],providers:{chatgpt:{preset:"chatgpt",enabled:true,proxy_enabled:true,credential_id:"model-openai_codex"}}};fixture.mode.value="search"');
    await until('!!document.querySelector(".search-list")','search page');
    await sleep(200);
    assert.equal(await js('document.querySelector(".search-list .row-preview").textContent.trim()'),'openai_codex','account label excludes internal prefixes');
    assert.ok(await js('document.documentElement.scrollWidth<=innerWidth+1'),'search list fits '+width+'px');
    assert.ok(await js('document.querySelector(".search-list").scrollWidth<=document.querySelector(".search-list").clientWidth+1'),'search contents fit their scroll area');
    assert.ok(await js('document.querySelector(".search-list .settings-item-grip").getBoundingClientRect().right<=innerWidth'),'drag grip stays visible');
    if(width===390){
      await js('document.querySelector(".search-list .settings-item-row").click()');
      await until('!!document.querySelector(".search-form .account-picker .control-select")','search editor offers account selection');
      await pickerOnly();
      await js('history.back()');await until('!document.querySelector(".search-form")','close search editor');
    }
  }
  await send('Emulation.setDeviceMetricsOverride',{width:1100,height:844,deviceScaleFactor:1,mobile:false});
  await js('fixture.draft.value.accounts={shared:{name:"Shared",preset:"deepseek"},keep:{name:"Keep",preset:"deepseek"}};fixture.draft.value.providers={model:{credential_id:"shared"},keep:{credential_id:"keep"}};fixture.draft.value.search={order:["search"],providers:{search:{credential_id:"shared"}}};fixture.draft.value.fetch={order:["reader"],providers:{reader:{credential_id:"shared"}}};fixture.draft.value.defaults={provider:"model",model:"model"};fixture.mode.value="accounts"');
  await until('!!document.querySelector(".settings-item-remove")','account delete action');
  await js('document.querySelector(".settings-item-remove").click()');
  await until('!!document.querySelector(".modal-card .btn.danger")','first delete confirmation');
  assert.ok(await js('!!fixture.draft.value.accounts.shared'),'opening confirmation does not delete');
  await js('document.querySelector(".modal-card .btn.danger").click()');
  await until('!!document.querySelector(".account-removal-list")','second delete confirmation');
  assert.equal(await js('document.querySelectorAll(".account-removal-list li").length'),3,'all linked services listed');
  assert.ok(await js('!!fixture.draft.value.accounts.shared'),'first confirmation does not delete');
  await js('document.querySelector(".modal-card .btn.ghost").click()');
  await until('!document.querySelector(".account-removal-list")','cancel cascade');
  assert.ok(await js('!!fixture.draft.value.accounts.shared'),'cancel keeps account');
  await js('document.querySelector(".settings-item-remove").click()');
  await until('!!document.querySelector(".modal-card .btn.danger")','confirm again');
  await js('document.querySelector(".modal-card .btn.danger").click()');
  await until('!!document.querySelector(".account-removal-list")','second confirmation again');
  await js('document.querySelector(".modal-card .btn.danger").click()');
  await until('!fixture.draft.value.accounts.shared','confirmed cascade');
  assert.ok(await js('!!fixture.draft.value.accounts.keep && !!fixture.draft.value.providers.keep'),'unrelated configuration retained');
  assert.equal(await js('fixture.draft.value.defaults.provider'),'','deleted default cleared');
  await js('fixture.mode.value="generator-history"');
  await decodeImages('.generator-history .generated-images figure',1);
  assert.equal(await js('getComputedStyle(document.querySelector(".generator-history .generated-images")).display'),'contents','legacy images use the host layout');
  const history = await js('[...document.querySelectorAll(".legacy-media-history pre.terminal-output")].map(e=>JSON.parse(e.textContent).output)');
  assert.equal(history[0].text,'Saved transcript','old transcripts remain readable');
  assert.equal(history[1].job_id,'history-video','old video jobs use static output');
  assert.equal(history[2].jobs[0].job_id,'history-audio','old speech jobs use static output');
  assert.equal(await js('document.querySelectorAll(".legacy-media-history button,.legacy-media-history video,.legacy-media-history audio").length'),0,'historical media is not invoked or polled from tool details');
  for(const width of [390,1100]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<700});
    await js('fixture.mode.value="novelai"');
    await until('!!document.querySelector(".novelai-invocation") && !!document.querySelector(".generated-images")','extension invocation and result mounting');
    // ToolImage fetches only near the viewport. The long invocation puts the
    // result below the fold on a phone; exercise scrolling rather than waiting
    // for an offscreen image to load without user interaction.
    await js('document.querySelector(".generated-images").scrollIntoView({block:"center"})');
    await until('!!document.querySelector(".generated-images img")','visible extension result image');
    assert.equal(await js('document.querySelector(".generated-images header").textContent.trim()'),'NovelAI · nai-diffusion-4-5-full');
    assert.equal(await js('document.querySelector(".novelai-invocation .prompt").textContent'),'A referenced character in a snowy forest');
    assert.equal(await js('document.querySelectorAll(".novelai-invocation li").length'),2);
    assert.equal(await js('document.querySelectorAll(".novelai-invocation .character").length'),2);
    assert.ok(await js('document.querySelector(".novelai-invocation .character .negative").textContent.includes("blue coat")'),'individual negative caption shown');
    assert.ok(await js('document.querySelector(".novelai-invocation .character .position").textContent.includes("0.25, 0.5")'),'character coordinates readable');
    assert.ok(await js('document.querySelector(".novelai-invocation .parameters").textContent.includes("k_euler_ancestral")'),'native sampler visible');
    assert.ok(await js('[...document.querySelectorAll(".novelai-invocation .parameters > div")].some(row=>/去锐化|Decrisper/.test(row.querySelector("dt").textContent)&&/关闭|Off/.test(row.querySelector("dd").textContent))'),'explicit false shown as off');
    assert.ok(await js('[...document.querySelectorAll(".novelai-invocation .parameters > div")].some(row=>/引导重缩放|Guidance rescale/.test(row.querySelector("dt").textContent)&&row.querySelector("dd").textContent.trim()==="0")'),'zero rescale remains visible');
    assert.equal(await js('document.querySelector(".novelai-invocation .previews")'),null,'input images are not mounted before expansion');
    await js('document.querySelector(".novelai-invocation .inputs button").click()');
    await decodeImages('.novelai-invocation .previews figure',3);
    await until('[...document.querySelectorAll(".novelai-invocation .previews img"),document.querySelector(".generated-images img")].every(img=>img.complete && img.naturalWidth>0)','extension image bytes decoded');
    assert.equal(await js('document.querySelector(".novelai-invocation .inputs button").getAttribute("aria-expanded")'),'true');
    assert.ok(await js('document.documentElement.scrollWidth<=innerWidth+1'),'extension details fit viewport');
    await writeScreenshot(send, '/tmp/wish-novelai-details-'+width+'.png');
    await js('document.querySelector(".novelai-invocation .inputs button").click()');
    await until('!document.querySelector(".novelai-invocation .previews")','closing removes input images');
  }
  for(const width of [390,1100]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<700});
    for(const mode of ['bfl:generate','bfl:fill']) {
      await js('fixture.mode.value='+JSON.stringify(mode));
      await until('!!document.querySelector(".bfl-invocation") && !!document.querySelector(".generated-images img")','BFL extension details');
      assert.equal(await js('document.querySelector(".generated-images header").textContent.trim()'),mode==='bfl:fill'?'Black Forest Labs · flux-pro-1.0-fill':'Black Forest Labs · flux-2-pro');
      assert.equal(await js('document.querySelectorAll(".bfl-invocation li").length'),2);
      assert.ok(await js('document.querySelector(".bfl-invocation .prompt").textContent.length>0'));
      assert.equal(await js('document.querySelector(".bfl-invocation .previews")'),null);
      await js('document.querySelector(".bfl-invocation .inputs button").click()');
      const count=mode==='bfl:fill'?2:1;
      await decodeImages('.bfl-invocation .previews figure',count);
      assert.ok(await js('[...document.querySelectorAll(".bfl-invocation img")].every(img=>!img.src.includes("example.com"))'),'remote references are never fetched by browser');
      assert.ok(await js('document.documentElement.scrollWidth<=innerWidth+1'),'BFL details fit viewport');
      if(mode==='bfl:fill') {
        assert.ok(await js('document.querySelector(".bfl-invocation header").textContent.includes("优先级") || document.querySelector(".bfl-invocation header").textContent.includes("priority")'),'omitted service shows priority routing');
        assert.ok(await js('document.querySelector(".bfl-invocation .inputs").textContent.includes("白色") || document.querySelector(".bfl-invocation .inputs").textContent.includes("white")'),'Fill mask semantics visible');
        await writeScreenshot(send, '/tmp/wish-bfl-details-'+width+'.png');
      }
      await js('document.querySelector(".bfl-invocation .inputs button").click()');
      await until('!document.querySelector(".bfl-invocation .previews")','BFL input cleanup');
    }
  }
  assert.deepEqual(exceptions,[],'no runtime exceptions');
  for(const width of [390,1100]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<700});
    await js('fixture.draft.value.defaults={tools:{shell:true}};fixture.mode.value="extensions"');
    const keys=['image_generate','web_fetch','web_search'];
    for(let i=0;i<keys.length;i++) {
      await js('fixture.extensionSection.value=""');
      await until('document.querySelectorAll(".extension-categories button").length===3','three extension categories');
      assert.equal(await js('document.querySelectorAll(".extension-categories .settings-link").length'),3);
      await js(`document.querySelectorAll('.extension-categories button')[${i}].click()`);
      await until(`!!document.querySelector('.extension-tools-settings .settings-link') && fixture.extensionSection.value===${JSON.stringify(['image_generation','fetch','search'][i])}`,'selected extension');
      assert.equal(await js('document.querySelectorAll(".extension-tools-settings .delivery-select").length'),0,'management links to one delivery editor');
      await js('fixture.mode.value="builtin-tools"');
      await until('!!document.querySelector("[data-setting=extensions]")','shared tool settings');
      await js('document.querySelector("[data-setting=extensions]").click()');
      await until(`!!document.querySelector('[data-tool=${keys[i]}] .delivery-select')`,'extension delivery page');
      await new Promise(resolve=>setTimeout(resolve,300));
      const point=await js('(()=>{const el=document.querySelector("[data-tool='+keys[i]+'] .delivery-select");el.scrollIntoView({block:"center"});const b=el.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()');
      if(width<700){
        await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
        await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      }else{
        await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
        await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
      }
      await until(`!!document.querySelector('.control-select-option[data-value="tool"]')`,'text delivery options');
      await js(`document.querySelector('.control-select-option[data-value="tool"]').dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}))`);
      assert.equal(await js(`fixture.draft.value.defaults.tools.${keys[i]}`),true);
      assert.equal(await js(`fixture.draft.value.defaults.tools.${keys[i]}_delivery`),'tool');
      assert.ok(await js('document.documentElement.scrollWidth<=innerWidth+1'),'extension tools fit viewport');
      await js('fixture.mode.value="extensions"');
      await until('!document.querySelector(".tool-settings-dialog")','close shared tool settings');
    }
    await writeScreenshot(send, '/tmp/wish-extension-tools-'+width+'.png');
    await js('fixture.mode.value="builtin-tools"');
    await until('!document.querySelector(".extension-tools-settings")','built-in tools');
    assert.ok(await js('![...document.querySelectorAll(".set-label > span")].some(e=>/^(Image Generate|Video Generate|Audio Generate|Audio Transcribe|Web Fetch|Web Search)$/.test(e.textContent))'));
    assert.equal(await js('fixture.draft.value.defaults.tools.image_generate'),true,'moving pages preserves extension defaults');
  }
  assert.equal(retiredRequests,0,'opening old media history never polls a removed endpoint');
  assert.deepEqual(exceptions,[],'no runtime exceptions');
  console.log(JSON.stringify({ok:true,widths:[390,1100],checks:['historical media uses static output','image previews and provider-specific results','account credentials and removal','fetch priority','extension controls on desktop and mobile']}));
});
