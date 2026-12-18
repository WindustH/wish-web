// Shared isolated component pages: CDP regressions and the optional cross-engine suite use the same DOM.

export const keyboard = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';import {createRouter,createMemoryHistory} from 'vue-router';
import {TooltipProvider} from 'reka-ui';
import {installViewport} from '/src/ui/viewport.ts';
import {useAutoGrow} from '/src/domain/chat/useAutoGrow.ts';
import {cfg} from '/src/core/config.ts';
import Modal from '/src/ui/components/Modal.vue';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/layout.css';import '/src/styles/components.css';
const viewport=new EventTarget();Object.assign(viewport,{height:innerHeight,offsetTop:0,scale:1});
Object.defineProperty(window,'visualViewport',{configurable:true,value:viewport});
const nativeScroll=window.scrollTo.bind(window);let residual=0,scrollCalls=0;
Object.defineProperty(window,'scrollY',{configurable:true,get:()=>residual});
window.scrollTo=(...args)=>{scrollCalls++;residual=0;nativeScroll(...args)};
// installViewport samples scale; unrelated auto-grow layout also reads height.
let vvScale=viewport.scale,reads=0;
Object.defineProperty(viewport,'scale',{get:()=>{reads++;return vvScale},set:v=>{vvScale=v}});
const stop=installViewport(),text=ref('Write a message'),modal=ref(false),editor=ref(null);
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:{render:()=>null}}]});
createApp({setup(){useAutoGrow(()=>editor.value,[text],{mobile:()=>true,fixed:()=>false});return()=>h(TooltipProvider,{},()=>[
 h('div',{class:'shell mobile'},[h('div',{class:'main'},[
   h('header',{style:'height:48px;flex:none'},'Conversation'),
   h('article',{id:'messages',style:'flex:1;min-height:0;overflow:auto'},[h('div',{style:'height:1800px'},'Message history')]),
   h('footer',{style:'flex:none;padding:12px'},[h('textarea',{id:'editor',ref:editor,value:text.value,onInput:e=>text.value=e.target.value,style:'display:block;width:100%;font:17px/24px sans-serif'})])])]),
 h(Modal,{open:modal.value,title:'Edit message',onClose:()=>modal.value=false},()=>h('div',[
   h('input',{id:'modal-field',value:'Another input'}),h('div',{style:'height:900px'},'Scrollable form')]))]);}}).use(router).mount('#app');
window.fixture={text,modal,stop,reads:()=>reads,ratio:cfg.composer.maxHeightVh,
 viewport:(height,top=0,notify=true,scale=1)=>{Object.assign(viewport,{height,offsetTop:top,scale});if(notify)viewport.dispatchEvent(new Event('resize'))},
 residual:value=>{residual=value},scrollCalls:()=>scrollCalls};
</script></body></html>`;

export const rail = `<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';
import {TooltipProvider} from 'reka-ui';
import {createRouter,createMemoryHistory} from 'vue-router';
import ChatLog from '/src/features/sessions/ChatLog.vue';
import {chat} from '/src/core/state/chatSlice.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {applyTokens} from '/src/ui/applyTokens.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/layout.css';
import '/src/styles/components.css';import '/src/styles/features.css';
registerBrowserPlatform({namespace:'rail-responsive',version:1});applyTokens();
chat.sessionId.value='fixture';chat.loadingInitial.value=false;
chat.entries.value=Array.from({length:120},(_,index)=>[
 {seq:index*3+1,kind:'user_message',payload:{content:[{type:'text',text:'Prompt '+index}]}},
 {seq:index*3+2,kind:'assistant_message',payload:{content:[{type:'tool_call',id:'call-'+index,name:'shell',arguments:{command:'echo '+index}}]}},
 {seq:index*3+3,kind:'assistant_message',payload:{content:[{type:'text',text:'Answer '+index+' — '+'Keep the conversation readable while its sidebar is resized. '.repeat(8)}]}},
].map(entry=>({...entry,id:entry.seq,created_at:0}))).flat();
const width=ref(0), session=ref('fixture'), split=ref(false);const entries=chat.entries.value;
function history(mode){chat.entries.value=mode==='code'?[{...entries[2],payload:{content:[{type:'text',text:'~~~~text\\n'+ 'wide-code '.repeat(80)+'\\n~~~~'}]}}]:mode==='all'?entries:entries.filter(({seq})=>seq%3!==2 || (mode==='sparse' && seq===2));}
createApp({setup(){return()=>h(TooltipProvider,{},()=>h('main',{style:{height:'100dvh',width:split.value?'calc(100% - 320px)':width.value?width.value+'px':'100%',marginLeft:split.value?'160px':0,display:'flex',flexDirection:'column'}},[h('header',{class:'chatbar'},'Conversation'),h(ChatLog,{sessionId:session.value})]));}})
 .use(createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:{render:()=>null}}]})).mount('#app');
window.fixture={width,history,session,split};
</script></body></html>`;

export const statistics = `<!DOCTYPE html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1">
<body><div id="app"></div><script type="module">
import { createApp,h,KeepAlive } from 'vue';
import { TooltipProvider } from 'reka-ui';
import StatsView from '/src/features/stats/StatsView.vue';
import {closeOverlayKey} from '/src/ui/composables/overlay.ts';
import {i18n} from '/src/core/i18n/index.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
i18n.setLocale('en');
const values=[9,3,17,4,13,11,5];
const from=1790000000000;
const seriesQuery={from_ms:from,to_ms:from+7*86400000,window:'7d',bucket:'6h',bucket_ms:21600000};
const totals=n=>({tokens:{total_tokens:n,input_tokens:n,output_tokens:0},cache:{read_input_tokens:0}});
const week={provider:'fixture',account:'a',account_name:'Work',kind:'percent',meter:'primary',unit:'%',label:{protocol:'demo',name:null,unit:'unknown',duration:10080,period:'minutes'},count:3,points:[[from,23],[from+10000,0],[from+50000,96]]};
const usage={account_quota:[week,{...week,meter:'secondary',label:{...week.label,protocol:'OpenAiCodexQuotaHeaders',duration:300},count:1,points:[[from,100]]},
  {...week,account:'c',meter:'secondary',label:{...week.label,protocol:'OpenAiCodexQuotaHeaders',duration:0},count:1,points:[[from,100]]},
  {...week,account:'b',account_name:'Personal',kind:'balance',unit:'CNY',meter:'total',points:[[from,-3.51]],count:1}],statistics:{by_provider_model:values.map(n=>({model:'model-'+n,provider:'fixture',totals:totals(n)})),totals:totals(62)}};
window.requests=[];const original=window.fetch;window.fetch=(input,init)=>{
const url=new URL(input,location.href);
if(!url.pathname.startsWith('/api/'))return original(input,init);window.requests.push(url.pathname+url.search);
const body=url.pathname==='/api/usage'?usage:url.pathname.endsWith('/series')?{query:seriesQuery,coverage:{},sampling:{},groups:values.map(n=>({model:'model-'+n,provider:'fixture',window:{total_tokens:n,tps:80-n},samples:[],buckets:[{start_ms:from,total_tokens:n}]}))}:
url.pathname.endsWith('/daily')?{days:[{date:'2026-11-20',total_tokens:1000000000}],query:{bucket_ms:1000,tz_offset_minutes:0,last_day_start_ms:0},buckets:Array.from({length:84},(_,i)=>({start_ms:1000*i,total_tokens:i*4}))}:{providers:[]};
return Promise.resolve(new Response(JSON.stringify(body),{headers:{'content-type':'application/json'}}));};
const app=createApp({render:()=>h(TooltipProvider,{},()=>h(KeepAlive,{},()=>h(StatsView)))});app.provide(closeOverlayKey,()=>{});app.mount('#app');window.fixture=true;
</script></body></html>`;

export const settings = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref,provide,KeepAlive,computed} from 'vue';
import {createRouter,createMemoryHistory,RouterView} from 'vue-router';
import {TooltipProvider} from 'reka-ui';
import {pageActivityKey} from '/src/ui/composables/usePageActivity.ts';
import SettingsView from '/src/features/settings/SettingsView.vue';
import {closeOverlayKey} from '/src/ui/composables/overlay.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import '/src/styles/layout.css';import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/domain/settings/settings.css';
registerBrowserPlatform({namespace:'wish-nested-regression',version:1});
const config={providers:{},accounts:{illustrator:{name:"Existing account",preset:"fixture-image",api_key:"fixture"}},defaults:{tools:{shell:true}},image_generation:{order:[],providers:{}},search:{order:[],providers:{}}};
const replies={'/config':{config,revision:'1'},'/provider-presets':{presets:[]},'/image-presets':{presets:[{id:'fixture-image',name:'Fixture Images',brand:'OpenAI',model:'fixture-model',protocol:'openai_image',account_presets:['fixture-image'],parameters:{}}]},'/proxy-environment':{variables:[]},'/search/providers':{providers:[],available:true}};
const nativeFetch=window.fetch;
window.fetch=(input,init)=>{const url=new URL(input instanceof Request?input.url:String(input),location.href);return url.pathname.startsWith('/api/')?Promise.resolve(new Response(JSON.stringify(replies[url.pathname.slice(4)]??{presets:[],providers:[]}),{headers:{'Content-Type':'application/json'}})):nativeFetch(input,init);};
const closes=ref(0);
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/settings',component:SettingsView},{path:'/home',component:{render:()=>h('p','Home')}}]});
window.fixture={closes,router};
await router.push('/settings?section=extensions&tool=image_generation');await router.isReady();
createApp({setup(){provide(pageActivityKey,computed(()=>router.currentRoute.value.path==='/settings'));provide(closeOverlayKey,async()=>{closes.value++;await router.push('/home');});return()=>h(TooltipProvider,{},()=>h(RouterView,{},({Component})=>h(KeepAlive,{},()=>h(Component))));}}).use(router).mount('#app');
</script></body></html>`;

// No spinner or unrelated animated decoration: count every animation in the document.
export const sheet = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div><script type="module">
import {createApp,h,nextTick,ref} from 'vue';import Sidebar from '/src/ui/components/IslandSidebar.vue';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
const open=ref(false);createApp({render:()=>h(Sidebar,{open:open.value,overlay:true,title:'Session',onClose:()=>open.value=false},()=>h('p','Activity'))}).mount('#app');
window.fixture={async set(value){open.value=value;await nextTick();for(let attempt=0;attempt<30;attempt++){
  await new Promise(requestAnimationFrame);const effects=document.getAnimations().filter(a=>a.playState!=='finished');
  if(effects.some(a=>a.effect.target?.matches('.island-sidebar[data-state="'+(value?'open':'closed')+'"]')))return effects.map(a=>({
    name:a.animationName||a.transitionProperty||'WAAPI',target:a.effect.target?.className,duration:a.effect.getComputedTiming().duration,
    properties:[...new Set(a.effect.getKeyframes().flatMap(k=>Object.keys(k).filter(key=>!['offset','computedOffset','easing','composite'].includes(key))))].sort()
  }));}throw Error('Sidebar did not animate')}};
</script>`;
