import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const html = String.raw`<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,provide,KeepAlive} from 'vue';import {createRouter,createMemoryHistory} from 'vue-router';import {TooltipProvider} from 'reka-ui';
import DataView from '/src/features/data/DataView.vue';
import {closeOverlayKey} from '/src/ui/composables/overlay.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';import {i18n} from '/src/core/i18n/index.ts';
import {applyTokens} from '/src/ui/applyTokens.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';import '/src/generated/fonts/montserrat.css';
applyTokens();registerBrowserPlatform({namespace:'storage-scales',version:1});i18n.setLocale('zh');
const mib=1024**2;
const sessions=[['工作台',128,32,36,64],['旅行照片',8,160,0,0],['课程笔记',4,80,0,0],['排版实验',8,0,0,128],['图表导出',20,48,8,0],['构建日志',12,0,44,0],['阅读清单',32,0,0,0],['网络调试',12,4,0,0],['参考资料',8,0,0,0],['空会话',0,0,0,0]].map(([name,h,a,s,w],i)=>({id:'s'+i,name,provider:'test',model:'gpt-6.3-astra',updated_at:Date.now()-i*5000000,created_at:0,tags:[],running:i===0,bytes:{history:h*mib,attachments:a*mib,shell:s*mib,workspace:w*mib,total:(h+a+s+w)*mib}}));
Object.assign(sessions[6],{parent_id:'s0',tags:['资料','稍后读'],name:'阅读清单 · 近期收集的设计与工程参考文档'});
const bytes=Object.fromEntries(['total','attachments','history','shell','workspace'].map(k=>[k,sessions.reduce((a,s)=>a+s.bytes[k],0)]));
const original=window.fetch;window.fetch=async (input,opts)=>{
 const path=new URL(String(input),location.href).pathname;
 if(!path.startsWith('/api/'))return original(input,opts);
 if(path.endsWith('/storage/sessions'))return Response.json({sessions,bytes});
 if(path.endsWith('/storage'))return Response.json({bytes:{total:bytes.total+144*mib,session_data:bytes.history+32*mib,service_data:48*mib,archives:64*mib,blobs:bytes.attachments,executions:bytes.shell,workspaces:bytes.workspace},stream_samples:{count:4795,limit:5000},leftover_usage:{calls:18645,stream_samples:1528}});
 if(path.endsWith('/storage/prune'))return Response.json({bytes:{total:124*mib},skipped:[{id:'s0'}],sessions:[]});
 return Response.json({items:[],total:0});
};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/data',component:DataView}]});await router.push('/data');
createApp({setup(){provide(closeOverlayKey,()=>{});return()=>h(TooltipProvider,{},()=>h(KeepAlive,{},()=>h(DataView)))}}).use(router).mount('#app');window.fixture={i18n};
</script></body></html>`;

await browserFixture(html, async ({ js, until, send, click }) => {
  const size = (width) =>
    send('Emulation.setDeviceMetricsOverride', { width, height: 860, deviceScaleFactor: 1, mobile: width < 900 });
  const row = async (title) =>
    js(`(()=>{
    const el=Array.from(document.querySelectorAll('.data-row')).find(row=>row.querySelector('.data-title button').textContent.trim()===${JSON.stringify(title)});
    const meter=el.querySelector('.data-meter'),fill=meter.firstElementChild;
    return {ratio:fill.getBoundingClientRect().width/meter.getBoundingClientRect().width,amount:el.querySelector('.data-figure').textContent,segments:fill.children.length};
  })()`);
  const part = (n) => `.storage-parts > li:nth-child(${n}) > button`;
  const category = async (n) => {
    await click(part(n));
    await until(`document.querySelector('${part(n)}').getAttribute('aria-pressed')==='true'`, 'active category');
  };
  await size(1200);
  await until(`document.querySelectorAll('.data-row').length===10`, 'session rows');
  await js(`document.fonts.ready.then(()=>new Promise(r=>setTimeout(r,250)))`);
  assert.deepEqual(await row('工作台'), { ratio: 1, amount: '260.0 MiB', segments: 4 });
  assert.ok(Math.abs((await row('排版实验')).ratio - 136 / 260) < 0.001);
  const first = `document.querySelector('.data-title button').textContent.trim()`;
  const flip = async (name) => {
    await click('.data-direction');
    await until(`${first}===${JSON.stringify(name)}`, `reversed: ${name}`);
  };
  assert.ok(
    await js(`Array.from(document.querySelectorAll('.data-row')).every(el=>{
    const center=key=>{const box=el.querySelector(key).getBoundingClientRect();return box.top+box.height/2};
    return el.clientHeight<=44 && ['.data-about','time','.data-figure','.data-meter'].every(key=>Math.abs(center(key)-center('.data-title button'))<2);
  })`),
    'single-line desktop rows including tagged children',
  );
  await writeScreenshot(send, 'total.png');
  await click('.data-row-select');
  await flip('空会话');
  assert.equal(await js(`document.querySelector('.data-row.chosen .data-title button').textContent.trim()`), '工作台');
  assert.ok(Math.abs((await row('排版实验')).ratio - 136 / 260) < 0.001);
  await flip('工作台');
  await click('.data-row-select');
  await click('.data-order');
  await until(`document.querySelectorAll('[role=menuitem]').length===6`, 'one time option');
  await js(
    `Array.from(document.querySelectorAll('[role=menuitem]')).find(el=>el.textContent.includes('活跃时间')).click()`,
  );
  await until(
    `document.querySelector('.data-order').textContent.includes('活跃时间') && !document.querySelector('[role=menu]')`,
    'time order',
  );
  await flip('空会话');
  await flip('工作台');
  await category(2);
  assert.deepEqual(await row('旅行照片'), { ratio: 1, amount: '160.0 MiB', segments: 1 });
  assert.ok(Math.abs((await row('课程笔记')).ratio - 0.5) < 0.001);
  assert.equal((await row('排版实验')).ratio, 0);
  await writeScreenshot(send, 'attachments.png');
  await category(6);
  await until(`document.querySelector('.archives')`, 'only Archives opens archives');
  await category(4);
  await until(
    `!document.querySelector('.archives') && document.querySelector('.data-title button')?.textContent.trim()==='排版实验'`,
    'workspace goes to active sessions',
  );
  assert.deepEqual(await row('排版实验'), { ratio: 1, amount: '128.0 MiB', segments: 1 });
  assert.ok(Math.abs((await row('工作台')).ratio - 0.5) < 0.001);
  await writeScreenshot(send, 'workspaces.png');
  await flip('空会话');
  assert.ok(Math.abs((await row('工作台')).ratio - 0.5) < 0.001);
  await flip('排版实验');
  await size(390);
  await until(`!document.querySelector('.overlay-window-scrim')`, 'mobile layout');
  assert.ok(Math.abs((await row('工作台')).ratio - 0.5) < 0.001);
  await writeScreenshot(send, 'mobile.png');
  await js(`document.documentElement.dataset.theme='light';document.querySelector('${part(2)}').click()`);
  await writeScreenshot(send, 'mobile-light.png');
  await js(
    `const search=document.querySelector('.data-search input');search.value='空会话';search.dispatchEvent(new Event('input',{bubbles:true}))`,
  );
  await until(`document.querySelectorAll('.data-row').length===1`, 'only zeroes');
  assert.deepEqual(await row('空会话'), { ratio: 0, amount: '0 B', segments: 0 });
  for (const width of [320, 390, 900, 1100]) {
    await size(width);
    await js(
      `fixture.i18n.setLocale('en');document.documentElement.style.setProperty('--text-size','1.2');new Promise(r=>setTimeout(r,100))`,
    );
    assert.ok(
      await js(
        `document.querySelector('.overlay-window-page').scrollWidth<=document.querySelector('.overlay-window-page').clientWidth+1`,
      ),
      'no page overflow ' + width,
    );
  }
});
