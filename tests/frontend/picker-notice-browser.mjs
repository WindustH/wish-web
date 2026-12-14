import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';
const html=String.raw`<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';import {TooltipProvider} from 'reka-ui';
import ReasoningSettings from '/src/features/sessions/ReasoningSettings.vue';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {applyTokens} from '/src/ui/applyTokens.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
registerBrowserPlatform({namespace:'picker-notice',version:1});applyTokens();
window.fetch=async()=>new Response(JSON.stringify({items:[{id:'fixture',preset:'custom',enabled:true,model_catalog_available:false,reasoning_efforts:{},models:{fixture:{supports_reasoning:false}}}]}),{headers:{'Content-Type':'application/json'}});
const selection=ref({provider:'fixture',model:'fixture',reasoning_effort:'none'});
createApp({render:()=>h(TooltipProvider,{},()=>h(ReasoningSettings,{selection:selection.value,onSelect:value=>selection.value=value}))}).mount('#app');window.fixture={selection};
</script></body></html>`;
await browserFixture(html,async({js,until,send})=>{
 await until('document.querySelector(".picker-after")?.textContent.includes("此模型声明不支持推理")','unsupported notice');
 for(const [width,height] of [[1200,800],[390,844],[320,480],[640,320]]){
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});
  await until(`(()=>{const panel=document.querySelector('.command-panel').getBoundingClientRect();const hint=document.querySelector('.picker-after .hint').getBoundingClientRect();return hint.top>=panel.top&&hint.bottom<=panel.bottom&&panel.bottom<=innerHeight})()`,'notice fits '+width);
  const metrics=await js(`(()=>{const list=document.querySelector('.picker-list');const notice=document.querySelector('.picker-after');return {nested:!!notice.closest('.picker-viewport'),overflow:list.scrollHeight-list.clientHeight}})()`);
  assert.equal(metrics.nested,false,'explanation does not compete with virtual row height');
  assert.ok(metrics.overflow<=1,'one row needs no scrollbar to read its notice');
  await writeScreenshot(send,'notice-'+width+'.png');
 }
 console.log('Picker notices: unsupported reasoning explanation visible at desktop, phone and short landscape sizes');
});
