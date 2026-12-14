// Real CSS/effects on shared components, with no live backend. Chrome is the default runner;
// set WISH_PLAYWRIGHT_MODULE to the entry file of a Playwright install for Chromium + WebKit.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { browserSession, createFixtureServer } from './browserFixture.mjs';
import { writeArtifact } from '../artifacts.mjs';

const html = String.raw`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
<body><div id="app"></div><script type="module">
import { createApp, h, nextTick, ref } from 'vue';
import { TooltipProvider } from 'reka-ui';
import { createMemoryHistory, createRouter } from 'vue-router';
import Modal from '/src/ui/components/Modal.vue';
import IslandSidebar from '/src/ui/components/IslandSidebar.vue';
import OrderedSettingsList from '/src/features/settings/OrderedSettingsList.vue';
import CommandPanel from '/src/ui/components/CommandPanel.vue';
import Menu from '/src/ui/components/Menu.vue';
import ToastStack from '/src/ui/components/ToastStack.vue';
import ToastCard from '/src/ui/components/ToastCard.vue';
import LoadingState from '/src/ui/components/LoadingState.vue';
import WorkGlyph from '/src/features/sessions/WorkGlyph.vue';
import ChatLog from '/src/features/sessions/ChatLog.vue';
import { chat } from '/src/core/state/chatSlice.ts';
import { installTouchGestures } from '/src/features/shell/touchGestures.ts';
import { gestureReveal } from '/src/ui/gestureReveal.ts';
import { useRecentsSheet } from '/src/features/sessions/useRecentsSheet.ts';
import { applyTokens } from '/src/ui/applyTokens.ts';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import '/src/styles/tokens.css';
import '/src/styles/base.css';
import '/src/styles/layout.css';
import '/src/styles/components.css';
import '/src/styles/features.css';
registerBrowserPlatform({ namespace:'motion-policy', version:1 });
applyTokens();
const router = createRouter({ history:createMemoryHistory(), routes:[
  { path:'/sessions', name:'sessions', component:{render:()=>null} },
  { path:'/sessions/all', name:'all-sessions', component:{render:()=>null} },
] });
chat.sessionId.value = 'motion';
chat.loadingInitial.value = false;
const row = (seq) => ({ id:seq, seq, created_at:0, kind:'user_message', payload:{content:[{type:'text', text:'Local message ' + seq}]} });
chat.entries.value = [row(1)];
const kind=ref('center'), open=ref(false), command=ref(false), toast=ref(false), recents=ref(false), island=ref(false);
const order=ref(null);
const modal=ref();
let closes = 0;
const stopGestures = installTouchGestures({
  preview: () => { kind.value='gesture'; open.value=true; },
  cancel: () => { open.value=false; },
  trigger: () => {},
});
const Recents = {setup() {
  const split = ref(null);
  useRecentsSheet(split);
  return () => h('div', {ref:split, style:'position:relative;height:400px'}, [
    h('div', {id:'session-list',style:'position:absolute;inset:0'}, [h('div',{class:'sl-scroll'},'Full list')]),
    h('div', {class:'content-pane',style:'position:absolute;inset:0'}, [h('div',{class:'recent-sessions'},'Recent list')]),
  ]);
}};
createApp({
  setup() {
    return () => h(TooltipProvider,{},()=>h('main',{style:'display:flex;flex-direction:column;height:100dvh'},[
      h('button',{id:'opener',class:'btn'},'Open'),
      h('div',{id:'gesture-surface',style:'min-height:40px'},'Gesture surface'),
      h(LoadingState,{label:'Loading'}), h(WorkGlyph,{kind:'working'}), h(WorkGlyph,{kind:'writing'}),
      h('div',{class:'chat-skeleton',style:'height:12px;width:80px'}),
      h(Menu,{label:'Actions',items:[{key:'copy',label:'Copy'}]}),
      recents.value ? h(Recents) : h(ChatLog,{sessionId:'motion',mobile:innerWidth<900}),
      h(IslandSidebar,{title:'Policy sidebar',open:island.value,overlay:true,
        onClose:()=>island.value=false},()=>h('div',{id:'island-content'},'Local files')),
      order.value ? h(OrderedSettingsList,{modelValue:order.value,'onUpdate:modelValue':v=>order.value=v},
        {default:({id,move})=>h('button',{id:'order-'+id,class:'btn',onClick:()=>move(1)},id)}) : null,
      h(Modal,{ref:modal,open:open.value,title:'Policy dialog',page:kind.value==='page',sheet:kind.value==='sheet',
        gestureTarget:kind.value==='gesture'?'commandPalette':undefined,
        contentClass:kind.value==='session'?'session-window motion-modal':'motion-modal',
        anchor:kind.value==='anchored'?()=>document.querySelector('#opener'):undefined,
        onClose:()=>{closes++;open.value=false;}},()=>h('div',{id:'sheet-body',style:'height:112px'},[
          h('input',{id:'focus-in-modal','data-initial-focus':'','aria-label':'Test input'}),
        ])),
      command.value ? h(CommandPanel,{title:'Policy command',onClose:()=>command.value=false},()=>h('input',{'aria-label':'Command'})) : null,
      h(ToastStack,{},()=>toast.value?[h(ToastCard,{key:'test',text:'Local result',persistent:true,onDismiss:()=>toast.value=false})]:[]),
    ]));
  },
}).use(router).mount('#app');
await router.push('/sessions');
window.addEventListener('pagehide',stopGestures,{once:true});
const $ = (selector) => document.querySelector(selector);
const frame = () => new Promise(requestAnimationFrame);
async function until(ready, description) {
  for(let n=0;n<60;n++) { if(ready()) return; await frame(); }
  throw Error('Timed out: '+description);
}
function snapshot(el) {
  const css=getComputedStyle(el);
  const opacity=Number(css.opacity);
  const animationName=css.animationName;
  const rect=el.getBoundingClientRect();
  return { opacity, animationName, rect:[rect.x,rect.y,rect.width,rect.height],
    effects:el.getAnimations().filter(a=>a.playState!=='finished').map(a=>({
      name:a.animationName||a.transitionProperty||'WAAPI',
      ms:a.effect.getComputedTiming().duration,
      loops:a.effect.getComputedTiming().iterations===Infinity?'infinite':a.effect.getComputedTiming().iterations,
      props:[...new Set(a.effect.getKeyframes().flatMap(k=>Object.keys(k)))].filter(k=>!['offset','computedOffset','easing','composite'].includes(k)).sort(),
    })) };
}
async function sample(selector) {
  await until(() => $(selector) && snapshot($(selector)).effects.length, selector+' is animating');
  return snapshot($(selector));
}
async function settle(selector) {
  await until(() => $(selector) && !snapshot($(selector)).effects.length, selector+' finishes');
}
// Feed touch recognizers on both engines; the measured layout and clocks are browser-native.
function touch(type, target, points) {
  const event=new Event(type,{bubbles:true,cancelable:true,composed:true});
  Object.defineProperty(event,'touches',{value:points.map(([x,y],id)=>({identifier:id,target,clientX:x,clientY:y}))});
  target.dispatchEvent(event);
  return event.defaultPrevented;
}
window.fixture = {
  async load() {
    await until(()=>$('.chat-virtual-row'), 'first transcript row');
    const el=$('.loading-state .spin');
    const first=getComputedStyle(el).transform;
    await frame(); await frame();
    return { reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,
      loader:snapshot(el),
      turns:first!==getComputedStyle(el).transform,
      busy:$('.loading-state').getAttribute('aria-busy'),

      skeleton:snapshot($('.chat-skeleton')).effects };
  },
  async colors() {
    const el=$('#opener');
    const before=getComputedStyle(el).backgroundColor;
    el.classList.add('primary');
    const changed=await sample('#opener');
    await settle('#opener');
    const after=getComputedStyle(el).backgroundColor;
    el.classList.remove('primary');
    await settle('#opener');
    return { before, after, changed };
  },
  async row() {
    chat.entries.value=[...chat.entries.value,row(2)];
    const enter=await sample('.chat-virtual-row.row-enter > *');
    await settle('.chat-virtual-row.row-enter > *');
    return enter;
  },
  async dialog(variant, stall=false) {
    const opener=$('#opener'); opener.focus();
    const lockBefore=document.body.style.overflow;
    const before=closes;
    kind.value=variant; open.value=true;
    const enter=await sample('.motion-modal');
    await settle('.motion-modal');
    const resting=snapshot($('.motion-modal'));
    const focused=document.activeElement=== $('#focus-in-modal');
    const start=performance.now();
    void modal.value.close();
    const leave=await sample('.motion-modal[data-state=closed]');
    const overlay=$('.modal-overlay[data-state=closed]');
    const scrim=overlay?snapshot(overlay):null;
    if(stall) for(const node of [$('.motion-modal'),overlay]) node?.getAnimations().forEach(a=>a.pause());
    await until(()=>!$('.motion-modal')&&!$('.modal-overlay')&&closes===before+1, variant+' releases owned layer');
    await until(()=>document.body.style.overflow===lockBefore, variant+' releases scroll lock');
    // Anchored popovers intentionally skip opening autofocus.
    if(variant!=='anchored') await until(()=>document.activeElement===opener, variant+' restores focus');
    return { enter, resting, leave, scrim, focused, elapsed:performance.now()-start, closes:closes-before };
  },
  async command() {
    command.value=true;
    const enter=await sample('.command-panel');
    await settle('.command-panel');
    $('.command-close').click();
    const leave=await sample('.command-panel[data-state=closed]');
    await until(()=>!$('.command-panel')&&!$('.modal-overlay'), 'command exits');
    return {enter,leave};
  },
  async toast() {
    toast.value=true;
    const enter=await sample('.toast');
    await settle('.toast');
    $('.toast-close').click();
    const leave=await sample('.toast');
    await until(()=>!$('.toast'), 'toast exits');
    return {enter,leave};
  },
  async menu() {
    const trigger=$('[aria-haspopup=menu][aria-label=Actions]');
    trigger.click();
    const enter=await sample('.menu-pop');
    await settle('.menu-pop');
    trigger.click();
    const leave=await sample('.menu-pop[data-state=closed]');
    await until(()=>!$('.menu-pop'), 'menu exits');
    return {enter,leave};
  },
  async pullSheet() {
    kind.value='sheet'; open.value=true;
    await settle('.motion-modal');
    const sheet=$('.motion-modal');
    const body=$('#sheet-body');
    const top=sheet.getBoundingClientRect().top;
    touch('touchstart',body,[[100,top+80]]);
    const consumed=touch('touchmove',body,[[100,top+160]]);
    await frame();
    const delta=sheet.getBoundingClientRect().top-top;
    touch('touchend',body,[]);
    const exit=await sample('.motion-modal[data-state=closed]');
    await until(()=>!$('.motion-modal'), 'sheet pull commits');
    return { delta, consumed, exit };
  },
  async sidebar() {
    island.value=true;
    const enter=await sample('.island-sidebar[data-state=open]');
    const scrimIn=snapshot($('.island-sheet-scrim[data-state=open]'));
    await settle('.island-sidebar[data-state=open]');
    const sheet=$('#session-sidebar');
    const resting=snapshot(sheet);
    // Pull from the content (not from the independent expansion handle).
    const body=$('#island-content');
    touch('touchstart',body,[[100,resting.rect[1]+70]]);
    const consumed=touch('touchmove',body,[[100,resting.rect[1]+420]]);
    const delta=sheet.getBoundingClientRect().top-resting.rect[1];
    touch('touchend',body,[]);
    const leave=await sample('.island-sidebar[data-state=closed]');
    const scrimOut=await sample('.island-sheet-scrim[data-state=closed]');
    await until(()=>!sheet.getClientRects().length&&!$('.island-sheet-scrim')?.getClientRects().length, 'sidebar and scrim stop covering the page');
    return {enter,scrimIn,resting,consumed,delta,leave,scrimOut};
  },
  async reorder() {
    order.value=['a','b','c'];
    await until(()=>$('#order-b'), 'settings reorder mounts');
    await frame(); await frame();
    const a=$('#order-a'), b=$('#order-b');
    const originalGap=b.getBoundingClientRect().y-a.getBoundingClientRect().y;
    a.click();
    await nextTick();
    const poses=[];
    for(let n=0;n<6;n++) {
      await frame();
      poses.push({ transform:a.parentElement.style.transform, gap:a.getBoundingClientRect().y-b.getBoundingClientRect().y });
    }
    return {originalGap,poses,order:[...order.value]};
  },
  async twoFingers() {
    const el=$('#gesture-surface');
    touch('touchstart',el,[[80,100],[150,100]]);
    touch('touchmove',el,[[80,122],[150,122]]);
    await nextTick();
    touch('touchmove',el,[[80,222],[150,222]]);
    await frame();
    const preview=gestureReveal.value?.progress??null;
    const mounted=!!$('.gesture-driven');
    touch('touchend',el,[]);
    await until(()=>!!$('.motion-modal')&&!gestureReveal.value, 'two-finger gesture opens');
    const card=$('.motion-modal');
    const after=snapshot(card);
    await until(()=>document.activeElement===$('#focus-in-modal'), 'gesture focuses on commit');
    const focused=document.activeElement===$('#focus-in-modal');
    void modal.value.close();
    await until(()=>!$('.motion-modal'), 'gesture dialog closes');
    return {preview,mounted,after,focused};
  },
  async recents() {
    recents.value=true;
    await until(()=>$('.recent-sessions')&&$('#session-list').inert, 'recents start at rest');
    const el=$('.recent-sessions');
    touch('touchstart',el,[[80,310]]);
    touch('touchmove',el,[[80,285]]);
    touch('touchmove',el,[[80,180]]);
    await frame();
    const mid={pane:$('#session-list').style.transform, page:$('.content-pane').style.opacity,
      route:router.currentRoute.value.name};
    touch('touchend',el,[]);
    await until(()=>router.currentRoute.value.name==='all-sessions'&&!$('#session-list').inert, 'recents swipe opens list');
    const committed=snapshot($('#session-list'));
    recents.value=false;
    await router.push('/sessions');
    return {mid,committed};
  },
};
</script></body></html>`;

const server = await createFixtureServer({
  configFile: false, root: process.cwd(),
  plugins: [vue(), {
    name: 'motion-policy',
    configureServer(server) {
      server.middlewares.use('/__motion', async (_, response) => {
        response.setHeader('content-type', 'text/html');
        response.end(await server.transformIndexHtml('/__motion', html));
      });
    },
  }],
  server: { host: '127.0.0.1', port: 0 },
});
const report = {};
const spatial = /^(transform|translate|scale|rotate|width|height|padding|margin|inset|top|left)/;
function fade(sample, label) {
  assert.ok(sample.effects.length, `${label} animates`);
  for (const effect of sample.effects) {
    assert.ok(effect.ms >= 80 && effect.ms <= 160, `${label}: ${JSON.stringify(effect)}`);
    assert.deepEqual(effect.props, ['opacity'], `${label} uses only opacity`);
  }
}
function sameRect(a, b, label) {
  a.rect.forEach((value, i) => assert.ok(Math.abs(value - b.rect[i]) < 1, `${label}: ${a.rect} vs ${b.rect}`));
}
async function verify(engine, mode, run, resize) {
  const reduced = mode === 'reduce';
  const m = report[`${engine}-${mode}`] = {};
  m.loading = await run('load()');
  assert.equal(m.loading.reduced, reduced);
  assert.equal(m.loading.busy, 'true');
  assert.equal(m.loading.turns, true, 'the loading spinner actually rotates');
  for (const spinner of ['loader']) {
    const [effect] = m.loading[spinner].effects;
    assert.equal(effect.loops, 'infinite');
    assert.equal(effect.ms, 900, `${spinner} keeps its normal speed`);
  }
  assert.equal(m.loading.skeleton.length > 0, !reduced, 'decorative skeleton');
  m.colors = await run('colors()');
  assert.notEqual(m.colors.before, m.colors.after);
  assert.ok(m.colors.changed.effects.some(e => e.props.includes('backgroundColor')));
  if (reduced) for (const effect of m.colors.changed.effects) {
    assert.ok(effect.ms > 0 && effect.ms <= 160 && effect.props.every(p => /[cC]olor/.test(p)), JSON.stringify(effect));
  }
  m.row = await run('row()');
  if (reduced) fade(m.row, 'new transcript row');
  else assert.ok(m.row.effects.some(e => e.ms === 420 && e.props.some(p => spatial.test(p))));
  const checkDialog = async (variant) => {
    const dialog = m[variant] = await run(`dialog('${variant}')`);
    if (reduced) {
      fade(dialog.enter, `${variant} entrance`);
      fade(dialog.leave, `${variant} exit`);
      if (variant !== 'anchored') fade(dialog.scrim, `${variant} scrim exit`);
      sameRect(dialog.enter, dialog.resting, `${variant} enters without displacement`);
      sameRect(dialog.leave, dialog.resting, `${variant} exits without displacement`);
    } else assert.ok(dialog.enter.effects.some(e => e.props.some(p => spatial.test(p))), `${variant} keeps spatial entrance`);
    if (variant !== 'anchored') assert.equal(dialog.focused, true);
    assert.ok(dialog.elapsed >= 80 && dialog.elapsed < 650, `${variant} retained for exit, then cleaned up: ${dialog.elapsed}ms`);
    assert.equal(dialog.closes, 1);
  };
  for (const variant of ['center', 'page', 'sheet']) await checkDialog(variant);
  if (reduced) {
    m.stalledExit = await run(`dialog('center', true)`);
    fade(m.stalledExit.leave, 'stalled exit starts as a fade');
    assert.ok(m.stalledExit.elapsed >= 250 && m.stalledExit.elapsed < 650, 'fallback cleans up an exit with no completion event');
  }
  for (const element of ['menu', 'toast', 'command']) {
    const measured = m[element] = await run(`${element}()`);
    if (reduced || element !== 'toast') fade(measured.leave, `${element} exit`);
    else assert.ok(measured.leave.effects.some(e => e.props.some(p => spatial.test(p))), 'toast keeps spatial exit');
    if (reduced) fade(measured.enter, `${element} entrance`);
    else assert.ok(measured.enter.effects.some(e => e.props.some(p => spatial.test(p))), `${element} keeps spatial entrance`);
  }
  m.sheetPull = await run('pullSheet()');
  assert.equal(m.sheetPull.consumed, true);
  if (reduced) {
    assert.ok(Math.abs(m.sheetPull.delta) < 1, 'sheet does not follow the finger');
    fade(m.sheetPull.exit, 'sheet swipe exit fade');
  } else assert.ok(m.sheetPull.delta >= 75, 'sheet still follows the finger');
  m.sidebar = await run('sidebar()');
  assert.equal(m.sidebar.consumed, true);
  if (reduced) {
    for (const phase of ['enter', 'leave', 'scrimIn', 'scrimOut']) fade(m.sidebar[phase], 'sidebar '+phase);
    sameRect(m.sidebar.enter, m.sidebar.resting, 'sidebar enters without displacement');
    sameRect(m.sidebar.leave, m.sidebar.resting, 'sidebar exits without displacement');
    assert.ok(Math.abs(m.sidebar.delta) < 1, 'sidebar sheet does not follow the finger');
  } else {
    assert.ok(m.sidebar.delta >= 345, 'sidebar sheet still follows the finger');
    assert.ok(m.sidebar.enter.effects.some(e => e.props.some(p => spatial.test(p))));
    assert.ok(m.sidebar.leave.effects.some(e => e.props.some(p => spatial.test(p))));
  }
  m.gesture = await run('twoFingers()');
  assert.equal(m.gesture.mounted, !reduced);
  assert.equal(m.gesture.preview !== null, !reduced);
  assert.equal(m.gesture.focused, true, 'gesture focuses the launcher after commit');
  if (reduced) fade(m.gesture.after, 'gesture entrance after release');
  m.recents = await run('recents()');
  assert.equal(m.recents.mid.route, 'sessions');
  assert.equal(m.recents.mid.pane === '', reduced, 'recents motion follows the preference');
  assert.equal(m.recents.mid.page === '', reduced);
  if (reduced) fade(m.recents.committed, 'recents fade after route commit');
  await resize({ width: 1100, height: 800 });
  for (const variant of ['anchored', 'session']) await checkDialog(variant);
  m.reorder = await run('reorder()');
  assert.deepEqual(m.reorder.order, ['b','a','c']);
  if (reduced) for (const pose of m.reorder.poses) {
    assert.ok(Math.abs(pose.gap-m.reorder.originalGap) < 1, 'reorder snaps, without FLIP: '+JSON.stringify(m.reorder));
  } else {
    assert.ok(m.reorder.poses.some(pose => Math.abs(pose.gap-m.reorder.originalGap) >= 1), 'no-preference still animates reorder');
  }
  console.log(`${engine} ${mode}: spinner ${m.loading.loader.effects[0].ms}ms, row ${m.row.effects[0].ms}ms, modal exit ${m.center.leave.effects[0].ms}ms (removed after ${m.center.elapsed.toFixed(1)}ms), sheet pull ${m.sheetPull.delta.toFixed(1)}px, gesture preview ${m.gesture.preview}`);
}

try {
  if (process.env.WISH_PLAYWRIGHT_MODULE) {
    const { chromium, webkit } = await import(pathToFileURL(process.env.WISH_PLAYWRIGHT_MODULE).href);
    await server.listen();
    const url = `http://127.0.0.1:${server.httpServer.address().port}/__motion`;
    for (const [engine, type, options] of [
      ['chromium', chromium, { executablePath: process.env.CHROME || '/usr/bin/google-chrome-stable' }],
      ['webkit', webkit, {}],
    ]) {
      const browser = await type.launch(options);
      try {
        for (const mode of ['reduce', 'no-preference']) {
          const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: mode });
          try {
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror', error => errors.push(error.message));
            await page.goto(url);
            await page.waitForFunction(() => !!window.fixture);
            await verify(`${engine}-${browser.version()}`, mode, expr => page.evaluate(`fixture.${expr}`), size => page.setViewportSize(size));
            assert.deepEqual(errors, []);
          } finally { await context.close(); }
        }
      } finally { await browser.close(); }
    }
  } else {
    await browserSession(server, async ({ send, js, until, port }) => {
      const resize = ({ width, height }) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 900 });
      for (const mode of ['reduce', 'no-preference']) {
        await resize({ width: 390, height: 844 });
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: mode }] });
        await send('Page.navigate', { url: `http://127.0.0.1:${port}/__motion?motion=${mode}` });
        await until('!!window.fixture', 'motion fixture mounts');
        await verify('chromium', mode, expr => js(`fixture.${expr}`), resize);
      }
    });
  }
} finally {
  const artifact = await writeArtifact('metrics.json', JSON.stringify(report, null, 2));
  if (artifact) console.log(artifact);
  await server.close();
}
