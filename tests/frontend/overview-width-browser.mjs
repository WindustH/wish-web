import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';
const html=`<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app" style="width:280px;height:100vh;display:flex;flex-direction:column"></div><script type="module">
import {createApp,h} from 'vue';import {TooltipProvider} from 'reka-ui';
import {createRouter,createMemoryHistory} from 'vue-router';
import InfoPane from '/src/features/sessions/InfoPane.vue';
import {chat} from '/src/core/state/chatSlice.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {i18n} from '/src/core/i18n/index.ts';
import '/src/generated/fonts/montserrat.css';import '/src/generated/fonts/sarasa.css';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/layout.css';import '/src/styles/features.css';
window.__BUILD_ID__='5563660de3b7';registerBrowserPlatform({namespace:'overview',version:1});i18n.setLocale('zh');
const t=Date.now(),day=86400000;
window.fetch=async input=>{
 const url=new URL(String(input),location.href),p=url.pathname;
 if(p.endsWith('/usage')){
   const input_tokens=p.includes('/empty/')?0:1640000000;
   const cache=p.includes('/unknown/')?undefined:{read_input_tokens:p.includes('/fixture/')?1500000000:0,write_input_tokens:1000,request_hit_ratio:null};
   return Response.json({statistics:{totals:{cache,tokens:{input_tokens,output_tokens:5810000,total_tokens:input_tokens+5810000}},model_attempts:7484}});
 }
 if(p.endsWith('/usage/series'))return Response.json({query:{from_ms:t-day,to_ms:t,bucket_ms:day},sampling:{},coverage:{},groups:[{provider:'OpenAI',model:'GPT 6.3 ASTRA',samples:[{at_ms:t-1000,tps:25.78,duration_ms:1000}],window:{total_tokens:723000000,tps:25.78},buckets:[{start_ms:t-day,total_tokens:723000000}]}]});
 if(p.endsWith('/usage/daily'))return Response.json({days:[{date:'2026-12-13',total_tokens:723000000}],query:{bucket_ms:day/10,last_day_start_ms:t,tz_offset_minutes:480},buckets:Array.from({length:70},(_,i)=>({start_ms:t-i*day/10,total_tokens:i}))});
 return Response.json({providers:[],defaults:{}});
};
chat.sessionId.value='fixture';chat.snapshot.value={id:'fixture',name:'Wish',model:'GPT 6.3 ASTRA',provider:'OpenAI',created_at:t,updated_at:t,revision:1,phase:'idle',active_generation:85,context_tokens:157000,config:{compaction:{trigger_tokens:406000}},descriptor:{tools:{}}};
createApp({render:()=>h(TooltipProvider,null,{default:()=>h(InfoPane,{sidebar:true,embedded:true})})}).use(createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:{render:()=>null}}]})).mount('#app');
window.fixture={chat,i18n};
</script></body></html>`;
await browserFixture(html,async({js,until,send,exceptions})=>{
 await until('document.querySelector(".usage-heat-legend") && document.querySelectorAll("canvas").length>=2','charts');
 await until(`document.querySelector('.info-cache strong')?.textContent.endsWith('91.5%')`,'cached tokens divided by session input, not requests');
 assert.ok(await js(`document.querySelector('.cache-tokens').textContent.includes('1.5B')`));
 assert.ok(await js(`Math.abs(parseFloat(document.querySelector('.cache-meter i').style.width)-150/1.64)<0.001`));
 await js(`document.querySelector('#app').style.width='510px';document.fonts.ready.then(()=>new Promise(r=>setTimeout(r,300)))`);
 await writeScreenshot(send,'overview.png');
 await js(`document.fonts.ready.then(()=>{for(const style of document.querySelectorAll('style[data-vite-dev-id]'))style.textContent=style.textContent.replace(/(font(?:-size)?:[^;}]*?)([0-9]+)px/g,(_,before,n)=>before+(Number(n)*1.175)+'px')})`);
 for (const locale of ['zh','en']) for (const width of [280,300,320,360,260,480]) {
  await js(`fixture.i18n.setLocale('${locale}');document.querySelector('#app').style.width='${width}px'`);
  await js('new Promise(resolve=>setTimeout(resolve,200))');
  const overflow=await js(`(()=>{
    const root=document.querySelector('.usage-info-window');
    return [root,...root.querySelectorAll('.info-usage dd,.info-cache,.info-facts,.usage-chart-header,.usage-metrics,.choice-capsule,.usage-heat-legend')]
      .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>[el.className,el.clientWidth,el.scrollWidth]);
  })()`);
  assert.deepEqual(overflow,[],locale+' at '+width+'px');
  if(width===280){await js(`document.querySelector(".usage-info-window").scrollTop=9999`);await writeScreenshot(send,locale+'.png');}
 }
 for(const [id,read,rate] of [['zero','0','0%'],['empty','0','—'],['unknown','—','—']]) {
  await js(`fixture.chat.sessionId.value='${id}'`);
  await until(`document.querySelector('.info-cache strong')?.textContent.endsWith('${rate}') && document.querySelector('.cache-tokens')?.textContent.trim().startsWith('${read}')`,'cache usage for '+id);
  assert.equal(await js(`!!document.querySelector('.cache-meter')`),rate!=='—');
 }
 assert.deepEqual(exceptions,[]);
});
