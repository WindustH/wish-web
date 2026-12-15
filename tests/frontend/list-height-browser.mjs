import { writeScreenshot } from '../artifacts.mjs';
import { browserSession } from './browserFixture.mjs';
// Session list width and fade stability when height toggles vertical overflow.
// Run: node tests/run.mjs browser list-height-browser.mjs (CHROME may override the executable).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFixtureServer as createServer } from './browserFixture.mjs';
import vue from '@vitejs/plugin-vue';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const html = `<!doctype html><html data-theme="light"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h} from 'vue';import {TooltipProvider} from 'reka-ui';
import {createRouter,createMemoryHistory} from 'vue-router';
import SessionList from '/src/features/sessions/SessionList.vue';
import HoverHintHost from '/src/ui/components/HoverHintHost.vue';
import {sessions} from '/src/core/state/sessionsSlice.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/layout.css';import '/src/styles/features.css';
registerBrowserPlatform({ namespace: 'wish-webui', version: 1 });
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:{render:()=>null}}]});await router.push('/s/s1');
const rawFetch=window.fetch;
window.fetch=async(input,options)=>{
 const url=String(input);
 if(url.includes('/conversations'))return new Response(JSON.stringify({items:Array.from({length:9},(_,i)=>({kind:'session',session:{id:'s'+i,name:'Session '+i+' — a long conversation title that needs a fixed fade',updated_at:Date.now(),metadata:{}},status:{phase:'Idle',running:false,config:{}}})),next:null}),{headers:{'content-type':'application/json'}});
 if(url.endsWith('/folders'))return new Response('[]',{headers:{'content-type':'application/json'}});
 return rawFetch(input,options);
};
await sessions.loadFirst();
createApp({render:()=>h(TooltipProvider,null,{default:()=>h('div',{style:'width:350px;height:100dvh;display:flex;position:fixed;top:0;left:0;'},[h(SessionList),h(HoverHintHost)])})}).use(router).mount('#app');
</script></body></html>`;
const server = await createServer({ configFile: false, root: process.cwd(), plugins: [vue(), {name:'pwa-fixture',resolveId(id){if(id==='virtual:pwa-register')return id;},load(id){if(id==='virtual:pwa-register')return 'export const registerSW=()=>()=>{}';}}, {
  name: 'chat-regression', configureServer(server) { server.middlewares.use('/__list_height', async (_, res) => {
    res.setHeader('content-type', 'text/html'); res.end(await server.transformIndexHtml('/__list_height', html));
  }); },
}], server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { entries: ['src/domain/settings/ToolSwitchRows.vue'], include: ['vue', '@mdit/plugin-tex', '@tanstack/vue-virtual', 'dompurify', 'markdown-it', 'motion-v', 'reka-ui', 'temml', 'vue-router'] } });
await browserSession(server, async ({ port, send, js, until, exceptions }) => {
  await send('Runtime.enable');await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1200,height:1000,deviceScaleFactor:1,mobile:false});
  await send('Emulation.setTouchEmulationEnabled',{enabled:false});
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/__list_height`});
  await until('!!document.querySelector(".sl-name.fade-text-overflow")','overflowing session title rendered');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
  await js('document.querySelector(".sl-item:not(.active) .sl-row").focus()');
  await until(`(()=>{const row=document.activeElement;return row.matches('.sl-row:focus-visible') &&
    getComputedStyle(row).outlineStyle==='none' &&
    getComputedStyle(row.closest('.sl-item')).backgroundColor!=='rgba(0, 0, 0, 0)'})()`, 'keyboard navigation highlights the row with its background alone');
  const hint = `document.querySelector('.control-tooltip,[role=tooltip]')`;
  await sleep(550);
  assert.equal(await js(`!!${hint}`), false, 'keyboard focus never obscures adjacent sessions');
  const point = await js(`(()=>{const rect=document.activeElement.getBoundingClientRect();
    return {x:rect.left+55,y:rect.top+rect.height/2}})()`);
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
  await until(`${hint}?.textContent.includes('a long conversation title')`, 'hover still reveals the full title');
  await js(`document.querySelectorAll('.sl-row')[2].focus()`);
  await sleep(550);
  assert.equal(await js(`!!${hint}`),false,'moving to another row clears a mouse hint');
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:600,y:100});
  await js('document.activeElement.blur()');
  assert.deepEqual(await js(`(()=>{
    const el = document.querySelector('.sl-scroll');
    el.classList.add('scrolling');
    const css = getComputedStyle(el);
    const result = [css.scrollbarWidth, css.scrollbarColor, getComputedStyle(el,'::-webkit-scrollbar-button').display];
    el.classList.remove('scrolling');
    return result;
  })()`), ['auto', 'auto', 'none'], 'scrolling must not restore Chromium native arrow buttons');
  const measurements=[];
  for(const height of [1050,480,1050]) {
    await send('Emulation.setDeviceMetricsOverride',{width:1200,height,deviceScaleFactor:1,mobile:false});
    await sleep(200);
    measurements.push(await js(`(()=>{const scroll=document.querySelector('.sl-scroll'),row=document.querySelector('.sl-item'),title=row.querySelector('.sl-name');return {row:row.getBoundingClientRect().width,title:title.getBoundingClientRect().width,scrolling:scroll.scrollHeight>scroll.clientHeight,gutter:scroll.offsetWidth-scroll.clientWidth,mask:getComputedStyle(title).maskImage}})()`));
  }
  console.log(JSON.stringify({measurements}));
  assert.equal(measurements[0].scrolling,false,'tall window fits the list');
  assert.equal(measurements[1].scrolling,true,'short window needs a scrollbar');
  assert.equal(measurements[0].row,measurements[1].row,'height-only resize must not change row width');
  assert.equal(measurements[0].title,measurements[1].title,'title fade keeps the same endpoint');
  assert.deepEqual(measurements[0],measurements[2],'restoring height preserves layout');
  await send('Emulation.setDeviceMetricsOverride',{width:1200,height:420,deviceScaleFactor:1,mobile:false});
  const scrollTo = async (offset,fade) => {
    await js(`document.querySelector('.sl-scroll').scrollTop=${offset}`);
    await until(`getComputedStyle(document.querySelector('.sl-scroll')).getPropertyValue('--sl-top-fade')==='${fade}px'`, 'fade tracks actual scroll offset');
  };
  await scrollTo(5,5);
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
  await js(`document.querySelectorAll('.sl-row')[3].focus({preventScroll:true})`);
  await scrollTo(63,20);
  await sleep(650);
  assert.equal(await js(`!!${hint}`),false,'scrolling the list under a stationary pointer keeps keyboard focus unobstructed');
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:600,y:100});
  assert.deepEqual(await js(`(()=>{
    const list=document.querySelector('.sl-scroll'), menu=document.querySelector('.app-menu-row');
    const rect=menu.getBoundingClientRect();
    const ctx=document.createElement('canvas').getContext('2d');
    ctx.fillStyle=getComputedStyle(menu).backgroundColor;ctx.fillRect(0,0,1,1);
    const alpha=ctx.getImageData(0,0,1,1).data[3];
    return [getComputedStyle(list).maskImage.includes('linear-gradient'),
      list.getBoundingClientRect().bottom > rect.bottom,alpha>200 && alpha<255,
      menu.contains(document.elementFromPoint(rect.x+20,rect.y+20))];
  })()`), [true,true,true,true], 'rows slide under a translucent, clickable menu');
  for(const theme of ['dark','light']) {
    await js(`document.documentElement.dataset.theme='${theme}'`);
    await sleep(200);
    await writeScreenshot(send,`list-${theme}.png`);
  }
  await scrollTo(10000,20);
  assert.ok(await js(`Array.from(document.querySelectorAll('.sl-item')).at(-1).getBoundingClientRect().bottom <= document.querySelector('.app-menu-row').getBoundingClientRect().top`), 'last row clears the floating menu');
  await scrollTo(0,0);
  assert.deepEqual(exceptions,[]);
  console.log(JSON.stringify({ok:true,checks:['stable list width across overflow threshold','stable title fade','round trip resize']}));
});
