import assert from 'node:assert/strict';
import {browserFixture} from './browserFixture.mjs';
import {writeScreenshot} from '../artifacts.mjs';
const html=String.raw`<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,provide,computed,KeepAlive} from 'vue';import {createRouter,createMemoryHistory,RouterView} from 'vue-router';import {TooltipProvider} from 'reka-ui';
import {i18n} from '/src/core/i18n/index.ts';
import SettingsView from '/src/features/settings/SettingsView.vue';import {closeOverlayKey} from '/src/ui/composables/overlay.ts';import {registerBrowserPlatform} from '/src/platform/browser/index.ts';import {applyTokens} from '/src/ui/applyTokens.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/domain/settings/settings.css';
registerBrowserPlatform({namespace:'preset-picker',version:1});applyTokens();window.saves=[];
const config={providers:{},accounts:{},defaults:{provider:'',model:'',tools:{shell:false,script_permissions:{blobs:7,shell:7,workspace:63,directories:[]},ask_user:true,history_search:true,blob:true,sessions:true,mcp:true,skills:true,web_search:true}},proxy:{mode:'direct',url:'',username:'',password:''},shell:{program:'',args:null,env:{},use_network_proxy:false},terminal:{shell:'',persistence:'none',per_session:false,session_name:'',font_size:13,colors:{}},search:{order:[],providers:{}}};
const presets=Array.from({length:48},(_,i)=>({id:"preset"+i,provider:["Google Gemini","Zhipu","DeepSeek","Qwen","MiMo","OpenAI"][i%6],region:i%2?"cn":"global",billing:["coding_plan","payg","subscription","payg_workspace","agent_plan"][i%5],required_credentials:[],optional_credentials:[],protocols:[],variants:{}}));
window.fetch=async(input,opts={})=>{const path=new URL(String(input),location.href).pathname;if(path.endsWith("/provider-presets"))return Response.json({presets});if(path==="/api/config"){if(opts.method==='PUT'){const body=JSON.parse(opts.body);saves.push(body);Object.assign(config,body.config);}return Response.json({config,revision:'1'});}if(path.endsWith('/shells'))return Response.json({default:{program:'/bin/zsh',args:[]},installed:[{program:'/bin/bash',args:[]}]});if(path.endsWith('/proxy-environment'))return Response.json({variables:[]});return Response.json({presets:[],providers:[],available:true});};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/settings',component:SettingsView},{path:'/home',component:{render:()=>h('p','Home')}}]});await router.push('/settings?section=accounts');await router.isReady();
createApp({setup(){provide(closeOverlayKey,()=>router.push('/home'));return()=>h(TooltipProvider,{},()=>h(RouterView,{},({Component})=>h(KeepAlive,{},()=>h(Component))));}}).use(router).mount('#app');window.fixture={router,i18n};
</script></body></html>`;
await browserFixture(html,async({js,until,send,click,exceptions})=>{
 for (const width of [1100,390]) {
   await send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:width<900});
   for(const section of ['accounts','providers']){
     await js(`fixture.router.push('/settings?section=${section}')`);
     const add=`[data-setting=${section}] .provider-add`;
     await until(`!!document.querySelector('${add}')`,section);
     await click(add);
     await until('document.querySelectorAll(".picker-dialog .picker-label small").length>=5','choices');
     await new Promise(r=>setTimeout(r,260));
     await writeScreenshot(send,section+'-'+width+'.png');
     assert.ok(await js(`(()=>{
       const list=document.querySelector('.picker-dialog .picker-list');
       const edge=list.closest('.picker-dialog').getBoundingClientRect().right;
       return Math.abs(list.getBoundingClientRect().right-edge)<=1 && list.scrollWidth<=list.clientWidth+1;
     })()`), `${section} ${width}: scrollport reaches the edge without horizontal overflow`);
     assert.equal(await js(`getComputedStyle(document.querySelector('.settings-nav-scroll')).scrollbarWidth`),'auto','use shared scrollbar instead of Chromium native thin controls');
     const gaps=await js(`(()=>{const rows=[...document.querySelectorAll('.picker-option .picker-label')].map(el=>el.getBoundingClientRect());return rows.slice(1).map((box,i)=>box.top-rows[i].bottom)})()`);
     assert.ok(gaps.length >= 4 && Math.min(...gaps) >= 12, `${section} ${width}: separate adjacent title/subtitle pairs`);
     assert.ok(await js(`Array.from(document.querySelectorAll('.picker-row')).every(el=>{
       const bounds=el.getBoundingClientRect(), text=el.querySelector('.picker-label').getBoundingClientRect();
       return text.top >= bounds.top && text.bottom <= bounds.bottom;
     })`), 'selection backgrounds enclose both lines');
     await js(`document.querySelector('.picker-list').scrollTop=99999`);
     await until(`document.querySelector('.picker-list').scrollTop>0`, 'virtual scroll');
     await js(`(()=>{const input=document.querySelector('.picker-search input');input.value='preset37';input.dispatchEvent(new Event('input',{bubbles:true}))})()`);
     await until(`document.querySelectorAll('.picker-option').length===1 && !!document.querySelector('[data-choice-key=preset37]')`, 'filtered list');
     assert.ok(await js(`(()=>{const box=document.querySelector('.picker-label').getBoundingClientRect(),list=document.querySelector('.picker-list').getBoundingClientRect();return box.top>=list.top && box.bottom<=list.bottom;})()`),'search resets the scroll position');
     console.log(section,width,Math.min(...gaps));
     await js(`document.querySelector('.picker-dialog .settings-subpage-heading button,.picker-dialog .modal-head button,.picker-dialog-actions .ghost:nth-last-child(2)').click()`);
     await until('!document.querySelector(".picker-dialog")','picker closed');
   }
 }
 assert.deepEqual(exceptions,[]);
});
