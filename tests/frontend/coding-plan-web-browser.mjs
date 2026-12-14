// Isolated Web settings and Activity presentation. No upstream or real credentials.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { writeScreenshot } from '../artifacts.mjs';
import { browserFixture } from './browserFixture.mjs';

const imagePreset = JSON.parse(await readFile(new URL('./fixtures/image-presets.json', import.meta.url), 'utf8'))[0];
const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref,provide} from 'vue';
import {TooltipProvider} from 'reka-ui';
import {createRouter,createMemoryHistory} from 'vue-router';
import SearchSettings from '/src/features/settings/SearchSettings.vue';
import FetchSettings from '/src/features/settings/FetchSettings.vue';
import ImageGenerationSettings from '/src/features/settings/ImageGenerationSettings.vue';
import ErrorDialogHost from '/src/ui/components/ErrorDialogHost.vue';
import ProcessDetailBody from '/src/features/sessions/entries/ProcessDetailBody.vue';
import {configDraftKey} from '/src/features/settings/useConfigDraft.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {createBackLayers,setBackLayers} from '/src/ui/backLayers.ts';
import {i18n} from '/src/core/i18n/index.ts';
import {useProviderSetup} from '/src/features/onboarding/useProviderSetup.ts';
import {manifests} from '/src/extensions/registry.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/domain/settings/settings.css';
registerBrowserPlatform({namespace:'coding-web-fixture',version:1});setBackLayers(createBackLayers(window));i18n.locale.value='en';
const tags=[['zhipu','Zhipu','cn','zhipu_coding_cn'],['zai','Z.AI','global','zai_coding_global']];
const calls=[]; let diagnostic;
const searchCatalog=ref([{id:'zai_search',name:'Z.AI',brand:'Z.AI',region:'global',key:'required'},...tags.map(([root,brand,region,account])=>({id:root+'_coding_search',name:brand,brand,region,key:'borrowed',borrows_from:[account]}))]);
const fetchCatalog=ref([{id:'zai_reader',name:'Z.AI',key:'required'},...tags.map(([root,brand,region,account])=>({id:root+'_coding_fetch',name:brand,brand,region,key:'required',account_preset:account}))]);
const modelTypes=['zhipu_coding_cn','zai_coding_global','zai_global'];
const variant=(preset)=>({preset,protocol:'openai_chat',base_url:'http://127.0.0.1:1',path:'/chat/completions',auth:'bearer',models:{glm:{}},credentials:{},credentials_env:{},headers:{}});
const setupFixture={revision:'1',config:{accounts:{},providers:{old:variant('zai_coding_global')},defaults:{provider:'old',model:'glm'},search:{order:[],providers:{}},fetch:{order:[],providers:{}},mcp:{servers:{}}}};
const nativeFetch=window.fetch;
window.fetch=async (url, opts)=>{
  const path=new URL(url,location.href).pathname;
  if(path==='/api/search-presets')return Response.json({presets:searchCatalog.value});
  if(path==='/api/fetch-presets')return Response.json({presets:fetchCatalog.value});
  if(path==='/api/provider-presets')return Response.json({presets:modelTypes.map(id=>({id,provider:id,protocols:['openai_chat'],variants:{openai_chat:variant(id)},required_credentials:[],optional_credentials:[]}))});
  if(path.endsWith('/check')) {
    calls.push(path);
    const code=path.includes('/fetch/')?'fetch.check_failed':'upstream.malformed';
    return Response.json({error:{code,message:'synthetic-secret /mock/raw-path',details:{mcp_read:diagnostic,raw:'synthetic-secret /mock/raw-path'}}},{status:400});
  }
  if(path==='/api/config'){
    if(opts?.method==='PUT')window.setupSaved=JSON.parse(opts.body);
    return Response.json(window.setupSaved??setupFixture);
  }
  return nativeFetch(url,opts);
};
const draft=ref({}),mode=ref('search');
const save=async()=>true;
function result(tool) {
  const fetch=tool.endsWith('fetch');
  const args=fetch?{url:'https://example.test/fixture'}:{query:'fixture'};
  const output=fetch?{provider:tool,title:'Fixture',content:'Normalized page '+tool,next_cursor:'fixture-cursor'}:{provider:tool,results:[{title:'Fixture '+tool,url:'https://example.test/fixture',snippet:'Normalized hit '+tool}]};
  return h(ProcessDetailBody,{session:'fixture',step:{kind:'block',block:{type:'tool_call',name:tool,arguments:args}},relatedResult:{kind:'entry',entry:{payload:{tool_name:tool,result:{status:'success',output}}}}});
}
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/',component:{render:()=>null}}]});
createApp({setup(){
  provide(configDraftKey,{draft,searchCatalog,fetchCatalog,catalog:ref({presets:[]}),imageCatalog:ref([${JSON.stringify(imagePreset)}])});
  window.fixture={draft,mode,calls,setDiagnostic:(stage,reason)=>diagnostic={stage,reason},language:(locale)=>i18n.locale.value=locale,setup:useProviderSetup(),owners:Object.fromEntries(manifests.flatMap(ext=>ext.tools.map(tool=>[tool.name,ext.id])))};
  return ()=>h(TooltipProvider,{},()=>h('main',{style:'padding:16px;width:min(760px,100vw);margin:auto'},[
    mode.value==='search'?h(SearchSettings,{config:draft.value,models:[],presets:searchCatalog.value,statuses:{},statusesKnown:true,save,busy:false,dirty:false}):mode.value==='fetch'?h(FetchSettings,{save}):mode.value==='image'?h(ImageGenerationSettings):result(mode.value),h(ErrorDialogHost),
  ]));
}}).use(router).mount('#app');
</script></html>`;

const cn = { name: 'China subscription', preset: 'zhipu_coding_cn', api_key: '<redacted>' };
const global = { name: 'Global subscription', preset: 'zai_coding_global', api_key_env: 'FIXTURE_KEY' };
const rest = { name: 'REST account', preset: 'zai_global', api_key: '<redacted>' };
const original = {
  defaults: { provider: 'unrelated', model: 'keep' },
  mcp: { servers: { other: { command: 'untouched' } } },
  providers: { zhipu_coding_cn: { api_key: 'not-an-account' } },
  search: { order: ['old-search'], providers: { 'old-search': { preset: 'zai_search', credential_id: 'rest', enabled: false } } },
  fetch: { order: ['old-fetch'], providers: { 'old-fetch': { preset: 'zai_reader', credential_id: 'rest', enabled: true } } },
};
const item = (key) => JSON.stringify(`[data-choice-key="${key}"]`);
const cardHeading = width => width < 900 ? '.settings-item-row' : '.settings-item-heading';
const capture = process.env.WISH_WEB_VISUAL_CAPTURE;

async function captureComparison({ js, send, until }) {
  const accounts = {
    cn: { ...cn, name: '智谱 · 我的工作账户' },
    global: { ...global, name: 'Z.AI · 我的国际账户' },
    rest: { ...rest, name: 'Z.AI · 按量账户' },
    image: { preset: 'openai', name: 'OpenAI · 图像账户', api_key: '<redacted>' },
    cn2: { ...cn, name: '智谱 · 我的个人账户' },
  };
  const config = { ...structuredClone(original), accounts, image_generation: {
    order: ['image'], providers: { image: { preset: imagePreset.id, model: imagePreset.model, credential_id: 'image', enabled: true, proxy_enabled: true, parameters: {} } },
  } };
  for (const kind of ['search', 'fetch']) {
    for (const [prefix, credential_id] of [['zhipu', 'cn'], ['zai', 'global']]) {
      const preset = `${prefix}_coding_${kind}`;
      config[kind].order.push(preset);
      config[kind].providers[preset] = { preset, credential_id, enabled: true, proxy_enabled: true };
    }
  }
  const snapshot = async (label, width) => {
    await new Promise(resolve => setTimeout(resolve, 330));
    await writeScreenshot(send, `${capture}-${label}-${width}.png`);
  };
  await js(`fixture.language('zh');fixture.draft.value=${JSON.stringify(config)}`);
  for (const width of [1100, 390]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 900 });
    await send('Emulation.setTouchEmulationEnabled', {enabled:width<900});
    for (const kind of ['search', 'fetch', ...(capture === 'after' ? ['image'] : [])]) {
      await js(`fixture.mode.value=${JSON.stringify(kind)}`);
      const list = kind === 'image' ? '.image-services' : `.${kind}-list`;
      await until(`!!document.querySelector('${list} .provider-add')`, `${kind} settings visible`);
      if (kind !== 'image') {
        await snapshot(`${kind}-list`, width);
        await js(`fixture.draft.value.accounts.global.api_key_env=null; document.querySelector('${list} .provider-add').click()`);
        await until('!!document.querySelector(".picker-dialog")', 'picker visible');
        await snapshot(`${kind}-add`, width);
        if (width < 900) await js(`document.querySelector('.picker-dialog .modal-head button').click()`);
        else await js(`document.querySelector('.picker-dialog-actions .ghost').click()`);
        await until('!document.querySelector(".picker-dialog")', 'picker closed');
        await js(`fixture.draft.value.accounts.global.api_key_env='FIXTURE_KEY'`);
      }
      const title = kind === 'image' ? accounts.image.name : accounts.cn.name;
      const row = `[...document.querySelectorAll('${list} ${cardHeading(width)}')].find(e=>e.textContent.includes(${JSON.stringify(title)}))`;
      await until(`!!(${row})`, 'configured account visible');
      await js(`(${row}).click()`);
      const form = kind === 'image' ? '.image-editor' : `.${kind}-form`;
      await until(`!!document.querySelector('${form} .account-picker')`, 'editor visible');
      await snapshot(`${kind}-editor`, width);
      if (capture === 'after' && kind !== 'image') {
        await js(`fixture.setDiagnostic(${kind === 'search' ? "'tools_list','tool_not_found'" : "'result_decode','nested_text_not_json'"});`);
        await js(`[...document.querySelectorAll('[role=dialog]:has(${form}) button')].find(e=>e.textContent.trim()==='测试').click()`);
        await until('!!document.querySelector(".error-dialog")', 'diagnostic visible');
        await snapshot(`${kind}-diagnostic`, width);
        await js('document.querySelector(".error-dialog .primary").click()');
        await until('!document.querySelector(".error-dialog")', 'diagnostic closed');
      }
      const done = `[role=dialog]:has(${form}) .btn.primary`;
      if (width < 900 && capture === 'before' && kind === 'search') {
        await js(`document.querySelector('[role=dialog]:has(${form}) .modal-head button').click()`);
      } else await js(`document.querySelector('${done}').click()`);
      await until(`!document.querySelector('${form}')`, 'editor closed');
    }
  }
  console.log(`Captured ${capture} search/fetch and reference editor where applicable at 1100 and 390 CSS pixels.`);
}

await browserFixture(html, async (browser) => {
  const { js, send, until, exceptions } = browser;
  if (capture) return captureComparison(browser);
  for (const [width, accounts] of [
    [1100, { cn, rest }],
    [1100, { global, rest, emptyChina: { preset: cn.preset } }],
    [390, { cn, global, rest, cn2: { ...cn, name: 'Second China subscription' } }],
    [1100, { rest }],
  ]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 840, deviceScaleFactor: 1, mobile: width < 900 });
    await js(`fixture.draft.value=${JSON.stringify({ ...original, accounts })}`);
    for (const kind of ['search', 'fetch']) {
      await js(`fixture.mode.value=${JSON.stringify(kind)}`);
      const open = async () => {
        await js('document.querySelector(".provider-add").click()');
        await until('!!document.querySelector(".picker-dialog")', 'service picker');
      };
      await until('!!document.querySelector(".provider-add")', `${kind} settings`);
      await open();
      const legacy = kind === 'search' ? 'zai_search' : 'zai_reader';
      assert.match(await js(`document.querySelector(${item(legacy)}).textContent`), /Global · Pay as you go/);
      assert.equal(await js('document.querySelector(".picker-dialog [role=heading], .picker-dialog h2").textContent'), 'Add provider');
      assert.equal(await js('document.querySelector(".picker-dialog input").placeholder'), 'Search providers, regions or plans…');
      for (const [query, expected] of [['global pay', [legacy]], ['Mainland Coding', accounts.cn ? ['zhipu_coding_'+kind+':cn', ...(accounts.cn2 ? ['zhipu_coding_'+kind+':cn2'] : [])] : ['zhipu_coding_'+kind]]]) {
        const search = async text => js(`(()=>{const input=document.querySelector('.picker-dialog input');input.value=${JSON.stringify(text)};input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
        await search(query);
        await until(`JSON.stringify([...document.querySelectorAll('.picker-dialog [data-choice-key]')].map(e=>e.dataset.choiceKey).sort())===${JSON.stringify(JSON.stringify(expected.sort()))}`, `filter ${query}`);
        await search('');
      }
      const selected = [];
      for (const [root, names, tag] of [['zhipu', ['cn', 'cn2'], 'China'], ['zai', ['global'], 'Global']]) {
        const preset = `${root}_coding_${kind}`;
        const keys = names.filter(id => accounts[id]).map(id => `${preset}:${id}`);
        assert.deepEqual(await js(`[...document.querySelectorAll('[data-choice-key^="${preset}:"]')].map(e=>e.dataset.choiceKey).sort()`), keys);
        if (!keys.length) {
          const unavailable = `document.querySelector(${item(preset)})`;
          assert.match(await js(`${unavailable}.textContent`), /Set up a plan account in Accounts first/);
          assert.ok(await js(`${unavailable}.hasAttribute("data-disabled")`));
          await js(`${unavailable}.click()`);
          assert.equal(await js(`Object.keys(fixture.draft.value.${kind}.providers).length`), 1);
          continue;
        }
        assert.match(await js(`document.querySelector(${item(keys.at(-1))}).textContent`), new RegExp(tag));
        selected.push(keys.at(-1));
      }
      if (!selected.length) {
        await js('document.querySelector(".picker-dialog-actions .ghost").click()');
        await until('!document.querySelector(".picker-dialog")', 'picker closes without selecting');
      }
      for (const [index, key] of selected.entries()) {
        if (index) await open();
        await js(`document.querySelector(${item(key)}).click()`);
        if (width >= 900) {
          await until(`document.querySelector(${item(key)}).getAttribute('data-state')==='checked'`, 'selected marker');
          assert.equal(await js(`Object.values(fixture.draft.value.${kind}.providers).some(p=>p.credential_id===${JSON.stringify(key.split(':')[1])})`), false, 'desktop selection alone does not add a service');
          await js('document.querySelector(".picker-dialog-actions .primary").click()');
        }
        await until('!document.querySelector(".picker-dialog")', 'picker closes after confirmation');
      }
      const section = await js(`JSON.parse(JSON.stringify(fixture.draft.value.${kind}))`);
      assert.deepEqual(section.order, [...original[kind].order, ...selected.map(key => key.split(':')[0])]);
      for (const key of selected) {
        const [preset, credential_id] = key.split(':');
        assert.deepEqual(section.providers[preset], { preset, credential_id, enabled: true, proxy_enabled: true });
      }
      if (selected.length) {
        const [preset, id] = selected[0].split(':');
        const selector = cardHeading(width);
        const edit = `Array.from(document.querySelectorAll('${selector}')).find(node=>node.textContent.includes(${JSON.stringify(accounts[id].name)}))`;
        await js(`(${edit}).click()`);
        const form = `.${kind}-form`;
        const account = `${form} .control-select`;
        await until(`!!document.querySelector('${account}')`, `${preset} editor`);
        assert.equal(await js(`!!document.querySelector('${form} .input')`), false, 'fixed endpoints are not editable');
        assert.equal(await js(`!!document.querySelector('${form} .account-picker .icon-only')`), false, 'a required account cannot be silently removed');
        assert.equal(await js(`document.querySelector('${account}').textContent.trim()`), accounts[id].name);
        assert.deepEqual(await js(`[...document.querySelectorAll('${form} .set-card > .set-row')].map(e=>e.querySelector('.set-label').textContent.trim())`), ['Enabled','Account','Use proxy']);
        assert.equal(await js('document.documentElement.scrollWidth <= innerWidth + 1'), true);
        await js(`document.querySelector('${account}').focus()`);
        const keyPress = async (key, code) => {
          for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', {type, key, code:key, windowsVirtualKeyCode:code});
        };
        await keyPress('Enter', 13);
        await until(`!!document.querySelector('.control-select-option')`, 'compatible account options');
        const expected = id.startsWith('cn') ? Object.keys(accounts).filter(a=>a.startsWith('cn')) : [id];
        assert.deepEqual(await js(`[...document.querySelectorAll('.control-select-option')].map(e=>e.dataset.value)`), expected);
        await keyPress('Escape', 27);
        await until(`!document.querySelector('.control-select-option')`, 'account menu closed');
        const buttons = `[role=dialog]:has(${form}) :is(.modal-actions,.modal-foot)`;
        assert.deepEqual(await js(`[...document.querySelectorAll('${buttons} button')].map(e=>e.textContent.trim())`), width < 900 ? ['Delete service','Test','Done'] : ['Test','Done']);
        const diagnostic = kind==='search' ? ['tools_list','tool_not_found','required tool was not found'] : ['result_decode','nested_text_not_json','content could not be read'];
        await js(`fixture.setDiagnostic(${JSON.stringify(diagnostic[0])},${JSON.stringify(diagnostic[1])})`);
        const prior = await js('fixture.calls.length');
        await js(`[...document.querySelectorAll('${buttons} button')].find(e=>e.textContent.trim()==='Test').click()`);
        await until(`document.querySelector('.error-dialog-message')?.textContent.includes(${JSON.stringify(diagnostic[2])})`, 'safe diagnostic is localized in error dialog');
        assert.equal(await js('!!document.querySelector(".error-dialog-original")'), false, 'Coding Plan diagnostics hide original server text');
        assert.doesNotMatch(await js('document.querySelector(".error-dialog").textContent'), /synthetic-secret|raw-path/);
        assert.equal(await js('fixture.calls.length'), prior + 1, 'a user check sends one request; no retry');
        await js('document.querySelector(".error-dialog .primary").click()');
        await until('!document.querySelector(".error-dialog")', 'error closes');
        await js(`document.querySelector('[role=dialog]:has(${form}) .btn.primary').click()`);
        await until(`!document.querySelector('${form}')`, 'editor closed without changes');
      }
      const old = original[kind].order[0];
      assert.deepEqual(section.providers[old], original[kind].providers[old]);
    }
    for (const key of ['defaults', 'mcp', 'providers']) assert.deepEqual(await js(`JSON.parse(JSON.stringify(fixture.draft.value.${key}))`), original[key]);
    assert.deepEqual(await js('JSON.parse(JSON.stringify(fixture.draft.value.accounts))'), accounts);
  }
  for (const tool of ['zhipu_coding_search','zhipu_coding_fetch','zai_coding_search','zai_coding_fetch','zai_search','zai_fetch']) {
    await js(`fixture.mode.value=${JSON.stringify(tool)}`);
    assert.equal(await js(`fixture.owners[${JSON.stringify(tool)}]`), tool.includes('_coding_') ? tool.split('_').slice(0, 2).join('_') : 'zai');
    const marker = `Normalized ${tool.endsWith('fetch') ? 'page' : 'hit'} ${tool}`;
    await until(`document.querySelector('.web-result')?.textContent.includes(${JSON.stringify(marker)})`, tool);
    if (tool.endsWith('search')) assert.equal(await js(`document.querySelector('.web-result a').href`), 'https://example.test/fixture');
    else assert.match(await js(`document.querySelector('.web-result').textContent`), /Partial page/);
  }
  await until('!fixture.setup.loading.value', 'onboarding loads its catalogs');
  for (const [choice, expected] of [
    ['preset:zhipu_coding_cn', {search:'zhipu_coding_search', fetch:'zhipu_coding_fetch'}],
    ['preset:zai_coding_global', {search:'zai_coding_search', fetch:'zai_coding_fetch'}],
    ['preset:zai_global', {search:'zai_search', fetch:'zai_reader'}],
    ['existing:old', undefined],
  ]) {
    await js(`fixture.setup.enableSearch.value=true;fixture.setup.enableFetch.value=true;fixture.setup.choose(${JSON.stringify(choice)})`);
    assert.deepEqual(await js('fixture.setup.networkServices.value'), expected);
    assert.equal(await js('fixture.setup.enableSearch.value || fixture.setup.enableFetch.value'), false);
  }
  await js(`fixture.setup.choose('preset:zai_coding_global');fixture.setup.setSecret('synthetic');fixture.setup.model.value='glm';fixture.setup.enableFetch.value=true`);
  assert.equal(await js('fixture.setup.save()'), true);
  const saved = await js('setupSaved.config');
  const model = saved.providers.zai_coding_global;
  assert.ok(model.credential_id);
  assert.equal(model.api_key, null);
  assert.equal(saved.accounts[model.credential_id].api_key, 'synthetic');
  assert.deepEqual(saved.search.order, []);
  assert.deepEqual(saved.fetch.order, ['zai_coding_fetch']);
  assert.deepEqual(saved.fetch.providers.zai_coding_fetch, {
    credential_id: model.credential_id, enabled: true, preset: 'zai_coding_fetch', proxy_enabled: true,
  });
  assert.deepEqual(saved.mcp.servers, {});
  assert.deepEqual(exceptions, []);
  console.log('Coding Plan: China-only, Global-only, both, REST-only, empty key, explicit choice, legacy preservation, onboarding opt-in, safe Check diagnostics and six Activity renderers.');
});
