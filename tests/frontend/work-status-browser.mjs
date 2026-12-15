import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeArtifact, writeScreenshot } from '../artifacts.mjs';

const html = String.raw`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>
main{max-width:780px;padding:24px;margin:auto} h1{font-size:24px;margin:0 0 16px} h2{font-size:14px;color:var(--fg-muted);margin:0 0 12px}.samples{display:grid;grid-template-columns:1fr 1fr;gap:28px}.sample{min-width:0;background:var(--bg);border:1px solid var(--line);border-radius:16px;padding:16px}.sl-item+.sl-item{margin-top:5px}@media(max-width:600px){main{padding:18px}.samples{grid-template-columns:1fr;gap:12px}}
</style><div id="app"></div><script type="module">
import { createApp, h, ref } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { TooltipProvider } from 'reka-ui';
import SessionListRow from '/src/features/sessions/SessionListRow.vue';
import WorkStatus from '/src/features/sessions/WorkStatus.vue';
import { workStatusExamples } from '/src/features/debug/workStatusExamples.ts';
import { runAttention } from '/src/core/state/runAttention.ts';
import { i18n } from '/src/core/i18n/index.ts';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import '/src/styles/tokens.css'; import '/src/styles/base.css'; import '/src/styles/components.css'; import '/src/styles/features.css'; import '/src/styles/layout.css';
registerBrowserPlatform({ namespace:'work-motion-fixture', version:1 });
i18n.setLocale('en');
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:{render:()=>null}}]});
const examples=workStatusExamples();
const now=Date.now();
const rows=[ ['working','Writing plan','running'],['unread','Lunar maps','idle','completed'], ['read','Review notes','idle','completed'],['stopped','Earlier draft','suspended','interrupted'],['failed','Image revision','idle','failed'],['paused','Queued follow-up','suspended'],['idle','Blank conversation','idle'] ].map(([id,name,phase,outcome])=>{
 if(outcome)runAttention.merge(id,{last_run:{sequence:42,outcome},unseen_completion:id==='unread'?{sequence:42,token:'a'}:null});
 return {id,name,phase,kind:'session',parent:null,pinned:false,updated_at:now};
});
const mount=ref(0);
createApp({render:()=>h(TooltipProvider,{delayDuration:40},()=>h('main',[
 h('h1','Session status'),h('div',{class:'samples'},[
 h('section',{class:'sample'},[h('h2','Conversation footer'),...['prepare','thinking','writing','compact','stopped','completed'].map(key=>h(WorkStatus,{key,activity:{...examples[key],...(key==='completed'?{label:'Completed',unread:false}:{})}}))]),
 h('section',{class:'sample',key:mount.value},[h('h2','Sessions'),...rows.map((row,index)=>h(SessionListRow,{key:row.id,row,index,active:false}))]),
 ])
]))}).use(router).mount('#app');
window.fixture={remount:()=>mount.value++,seen:()=>runAttention.acknowledged('unread',{sequence:42,token:'a'})};
</script>`;

await browserFixture(html, async ({ send, js, until }) => {
  const idleAnimations = `['unread','read','stopped','failed','paused','idle'].every(id=>!document.querySelector('[data-session-id='+id+'] .sl-status').getAnimations({subtree:true}).length)`;
  const frame = `new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`;
  await until(`document.querySelectorAll('.sl-row').length===7`, 'all states render');
  assert.equal(await js(idleAnimations), true);
  assert.equal(await js(`document.querySelector('[data-session-id=unread] .sl-status').ariaLabel`), 'Completed, not viewed');
  assert.equal(await js(`document.querySelector('[data-session-id=stopped] rect').getAttribute('fill')`), 'currentColor');
  assert.equal(await js(`document.querySelector('[data-session-id=paused] [data-glyph]').dataset.glyph`), 'paused');
  const motion = () => js(`(()=>{const glyph=document.querySelector('[data-glyph=prepare]'), lines=[...glyph.querySelectorAll('.glyph-parameter')];return {braces:glyph.querySelector('.glyph-braces').getAnimations().length, delays:lines.map(e=>e.getAnimations()[0]?.effect.getTiming().delay), lengths:lines.map(e=>e.getTotalLength()), target:glyph.getAnimations({subtree:true}).length};})()`);
  assert.deepEqual(await motion(), { braces: 0, delays: [0,150,300], lengths: [3.5,5,2.5], target: 3 });
  const sample = async (ms) => {
    await js(`document.querySelector('[data-glyph=prepare]').getAnimations({subtree:true}).forEach(a=>{a.pause();a.currentTime=${ms}})`);
    await js(frame);
    return js(`[...document.querySelectorAll('.glyph-parameter')].map(e=>[Number(getComputedStyle(e).opacity),getComputedStyle(e).transform])`);
  };
  const early = await sample(220), settled = await sample(800);
  assert.ok(early[0][0] > early[2][0]);
  assert.ok(new Set(early.map((entry) => entry[1])).size >= 2);
  assert.ok(settled.every(([opacity, transform]) => opacity === 1 && transform === 'matrix(1, 0, 0, 1, 0, 0)'));
  await js(`document.querySelector('[data-session-id=working] .sl-menu-trigger').focus()`);
  await send('Input.dispatchKeyEvent', {type:'keyDown', key:'Tab', code:'Tab', windowsVirtualKeyCode:9});
  await send('Input.dispatchKeyEvent', {type:'keyUp', key:'Tab', code:'Tab', windowsVirtualKeyCode:9});
  assert.equal(await js(`document.activeElement.closest('[data-session-id]')?.dataset.sessionId`), 'unread');
  assert.equal(await js(`document.activeElement.querySelector('.sl-status')?.ariaLabel`), 'Completed, not viewed');
  await new Promise(resolve=>setTimeout(resolve,550));
  assert.equal(await js(`!!document.querySelector('[role=tooltip]')`), false, 'keyboard navigation keeps adjacent rows clear');
  await js(`document.activeElement.blur()`);
  await until(`!document.querySelector('[role=tooltip]')`, 'tooltip dismissed');
  for (const width of [1100, 390]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: width === 390 });
    for (const theme of ['light','dark']) {
      await js(`document.documentElement.dataset.theme='${theme}';` + frame);
      assert.equal(await js('document.documentElement.scrollWidth===innerWidth'), true);
      assert.equal(await js(`new Set([...document.querySelectorAll('.sl-status')].map(el=>el.getBoundingClientRect().width)).size`), 1);
      await writeScreenshot(send, `${width}-${theme}.png`);
    }
  }
  if (process.env.ARTIFACTS_DIR) {
    const clip = await js(`(() => {const r=document.querySelector('[data-activity=prepare]').getBoundingClientRect();return {x:Math.floor(r.x-8),y:Math.floor(r.y-4),width:Math.ceil(r.width+16),height:Math.ceil(r.height+8),scale:1}})()`);
    for (let index = 0; index < 47; index++) {
      await sample(index * 50);
      const shot = await send('Page.captureScreenshot', { format:'png', clip });
      await writeArtifact('prepare-' + String(index).padStart(2, '0') + '.png',Buffer.from(shot.data,'base64'));
    }
  }
  assert.equal(await js(`document.querySelector('[data-session-id=unread] [data-glyph=completed] svg').children.length`), 1, 'a single check with no dot');
  await js(`fixture.seen();` + frame);
  assert.equal(await js(`!!document.querySelector('[data-session-id=unread] [data-glyph=idle] circle')`), true);
  assert.equal(await js(`document.querySelector('[data-session-id=unread] .sl-status').ariaLabel`), 'Idle');
  await js(`fixture.remount();` + frame);
  assert.equal(await js(idleAnimations), true);
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await js(frame);
  assert.equal(await js(`document.querySelectorAll('.work-glyph').length > 8 && [...document.querySelectorAll('.work-glyph')].every(e=>e.getAnimations({subtree:true}).length===0)`), true);
  console.log('Work glyph motion, fixed geometry, readable labels, light/dark, 1100/390 and reduced motion passed');
});
