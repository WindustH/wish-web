import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const images = JSON.parse(await readFile(new URL('./fixtures/image-presets.json', import.meta.url), 'utf8'));
const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref,provide} from 'vue';import {TooltipProvider} from 'reka-ui';import {createRouter,createMemoryHistory} from 'vue-router';
import ImageSettings from '/src/features/settings/ImageGenerationSettings.vue';
import {configDraftKey} from '/src/features/settings/useConfigDraft.ts';import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {createBackLayers,setBackLayers} from '/src/ui/backLayers.ts';import {useToasts} from '/src/ui/toast.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/domain/settings/settings.css';
registerBrowserPlatform({namespace:'generation-service-fixture',version:1});setBackLayers(createBackLayers(window));
const accounts=Object.fromEntries(['bfl','google_gemini'].map(p=>[p,{name:p,preset:p,api_key:'fixture',credentials:{},credentials_env:{}}]));
const draft=ref({accounts,providers:{},image_generation:{order:[],providers:{}}});
const version=ref(0),imageCatalog=ref(${JSON.stringify(images)});
createApp({setup(){provide(configDraftKey,{draft,catalog:ref({presets:[]}),imageCatalog,searchCatalog:ref([]),fetchCatalog:ref([])});
window.fixture={draft,version,toasts:useToasts(),reset(){draft.value.image_generation={order:[],providers:{}};version.value++;},service(){return Object.values(draft.value.image_generation.providers).at(-1)}};
return()=>h(TooltipProvider,{},()=>h('main',{style:'padding:20px;max-width:850px;margin:auto'},[h(ImageSettings,{key:version.value})]));}}).use(createRouter({history:createMemoryHistory(),routes:[{path:'/',component:{render:()=>null}}]})).mount('#app');
</script></body></html>`;

await browserFixture(html, async ({js,send,until}) => {
  async function click(selector) {
    await until(`!!document.querySelector(${JSON.stringify(selector)})`, selector);
    const point=await js(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});el.scrollIntoView({block:'nearest'});const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
    await send('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
  }
  async function model(id, width) {
    await click('.generation-model-field .control-select');
    const label=id==='custom'?'自定义模型 ID':images.find(p=>p.id===id).model;
    if(width<900) {
      await until('!!document.querySelector(".mobile-choice-page")','mobile model page');
      await js(`Array.from(document.querySelectorAll('.mobile-choice')).find(el=>el.textContent.trim()===${JSON.stringify(label)}).click()`);
      await until('!document.querySelector(".mobile-choice-page")','model page closes');
    } else {
      await click(`[role=option][data-value="${id}"]`);
      await until('!document.querySelector("[role=listbox]")','model menu closes');
    }
    assert.ok(await js('!!document.querySelector(".settings-editor")'),'service stays open');
  }
  for(const width of [1200,390]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<900});
    for(const [group,variant] of [
      ['bfl_images','bfl_fill_images'],
      ['gemini_images','gemini_interactions_images'],
    ]) {
      await js(`fixture.reset()`);
      await until('!document.querySelector(".settings-editor") && !!document.querySelector(".provider-add")','fresh services');
      await click('.provider-add');
      await until('!!document.querySelector(".picker-search input")','service picker');
      if(group==='bfl_images') {
        const hidden=['bfl_fill_images','gemini_interactions_images'];
        for(const id of hidden)assert.equal(await js(`!!document.querySelector('[data-choice-key="${id}"]')`),false,id+' is not a separate service');
        await sleep(350);
        await writeScreenshot(send,`image_generation-${width}.png`);
      }
      const selected=images.find(p=>p.id===variant);
      await js(`(()=>{const el=document.querySelector('.picker-search input');el.value=${JSON.stringify(selected.model)};el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
      await until(`!!document.querySelector('[data-choice-key="${group}"]')`,'model search finds its service');
      await click(`[data-choice-key="${group}"]`);
      if(width>=900)await click('.picker-dialog .btn.primary');
      await until('!!document.querySelector(".generation-model-field")','model editor');
      await js(`fixture.service().base_url='https://proxy.example.test';fixture.service().proxy_enabled=false;fixture.service().parameters={size:'2K'}`);
      const account=await js('fixture.service().credential_id');
      await model(variant,width);
      const saved=await js('JSON.parse(JSON.stringify(fixture.service()))');
      assert.equal(saved.preset,variant);assert.equal(saved.model,selected.model);
      assert.equal(saved.credential_id,account);assert.equal(saved.base_url,'https://proxy.example.test');assert.equal(saved.proxy_enabled,false);
      assert.deepEqual(saved.parameters,{},'incompatible wire parameters reset');
      assert.ok(await js('fixture.toasts.value.length>0'),'reset is explained');
      assert.ok(await js('document.documentElement.scrollWidth<=innerWidth+1'),'editor fits viewport');
      await writeScreenshot(send,`${variant}-${width}.png`);
      await model('custom',width);
      await js(`(()=>{const el=document.querySelector('.generation-model-field input');el.value='custom-future-model';el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
      assert.equal(await js('fixture.service().model'),'custom-future-model');
      assert.equal(await js('Object.keys(fixture.draft.value.image_generation.providers).length'),1,'changing model does not duplicate services');
    }
    await js('document.documentElement.dataset.theme="light"');
    await writeScreenshot(send,`custom-model-light-${width}.png`);
    await js('document.documentElement.dataset.theme="dark"');
  }
  console.log(JSON.stringify({ok:true,checks:['grouped image choices','search by every model','desktop/mobile model picker','wire and capabilities update','incompatible defaults cleared','custom IDs','accounts and overrides retained']}));
});
