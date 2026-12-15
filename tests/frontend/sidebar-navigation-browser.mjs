import assert from 'node:assert/strict';
import { writeScreenshot } from '../artifacts.mjs';
import { browserFixture } from './browserFixture.mjs';

const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="app"></div>
<script>window.__BUILD_ID__='fixture'</script><script type="module">
import { createApp, h, ref } from 'vue';
import { TooltipProvider } from 'reka-ui';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import SessionSidePane from '/src/features/sessions/SessionSidePane.vue';
import SessionBrowser from '/src/features/sessions/SessionBrowser.vue';
import '/src/styles/tokens.css'; import '/src/styles/base.css'; import '/src/styles/components.css';
registerBrowserPlatform({namespace:'sidebar-test', version:1});
const mobile=ref(false);
const pinned = ref(['library','overview']);
const pane = ref(), browser = ref(false), enable = [];
const original = window.fetch;
window.fetch = async (input,init) => {
  const path = new URL(String(input),location.href).pathname;
  if (!path.startsWith('/api/')) return original(input,init);
  if (path === '/api/sessions/s1/tools') {
    enable.push(JSON.parse(init.body));
    return Response.json({session:{id:'s1',tools:{browser:true}},status:{config:{model:'a'},phase:'Idle'}});
  }
  return Response.json({items:[],tasks:[]});
};
const props = {session:'s1', open:true, mobile:false};
createApp({render:()=>h(TooltipProvider,{},()=>browser.value
  ? h(SessionBrowser,{...props,enabled:false,navigation:{url:'https://example.test/path',seq:1}})
  : h(SessionSidePane,{...props,mobile:mobile.value,ref:pane,libraryOwner:'s1',libraryRevision:0,entries:[],
    pinnedKeys:pinned.value,onTogglePin:key=>{
      pinned.value=pinned.value.includes(key)?pinned.value.filter(k=>k!==key):[...pinned.value,key];
    }})
)}).mount('#app');
window.fixture = {
  mobile,newTab:()=>pane.value.openLauncher(),pinned, enable, launch:()=>browser.value=true,
  file:(nav,id='f1')=>pane.value.openFile({owner:'s1',id,name:id==='f1'?'file.txt':id.repeat(32)+'.png'},nav),
};
</script></html>`;

// Inspect the request handed to the preview without fetching any blob content.
const fileProbe = {
  name: 'file-jump-probe', enforce: 'pre',
  resolveId(id) { if (id === './SessionFileTab.vue') return '\0file-probe'; },
  load(id) {
    if (id === '\0file-probe') return `import {h} from 'vue'; export default {
      props:['navigation'], render() {return h('div',{id:'preview'},String(this.navigation?.request ?? 'none'))}
    }`;
  },
};
await browserFixture(html, async ({ js, send, until }) => {
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await until("document.querySelector('.launcher-input')", 'launcher');
  await js("document.querySelector('.launcher-input').focus()");
  await until("document.querySelector('.launcher-omnibox:focus-within')", 'focus');
  const style = await js(`(async()=>{
    const box = document.querySelector('.launcher-omnibox');
    await Promise.all(box.getAnimations().map(a=>a.finished));
    const css = getComputedStyle(box);
    const probe = document.createElement('div'); probe.style.color='var(--accent)';box.append(probe);
    const accent = getComputedStyle(probe).color;probe.remove();
    return [css.borderTopWidth,css.borderTopColor===accent,css.boxShadow];
  })()`);
  assert.deepEqual(style, ['1px', true, 'none']);
  for (const width of [760, 360]) {
    const aligned = await js(`(() => {
      const pane = document.querySelector('.launcher-pane');
      pane.style.cssText = 'width:${width}px;flex:none;height:260px';
      const scroll = pane.querySelector('.launcher-scroll');
      const rect = el => el.getBoundingClientRect();
      const search = rect(pane.querySelector('.launcher-omnibox'));
      const result = [rect(scroll).right === rect(pane).right, scroll.scrollHeight > scroll.clientHeight,
        rect(scroll.firstElementChild).left === search.left, search.width === Math.min(520, ${width} - 28),
        scroll.scrollWidth === scroll.clientWidth];
      pane.removeAttribute('style');
      return result;
    })()`);
    assert.deepEqual(aligned, [true,true,true,true,true], `launcher edge, overflow and alignment at ${width}px`);
  }
  const pressed = () => js(`[...document.querySelectorAll('.launcher-pin[aria-pressed=true]')].map(b=>b.dataset.pinPanel)`);
  assert.deepEqual(await pressed(), ['library', 'overview']);
  assert.equal(await js(`document.querySelectorAll('.launcher-action:not(:has(.launcher-pin))').length`), 0, 'all launcher panels are pinnable');
  assert.equal(await js(`document.querySelectorAll('[data-pin-panel=explorer]').length`), 1, 'Local Files is a panel');
  await writeScreenshot(send, 'launcher-pins.png');
  await js(`document.querySelector('[data-pin-panel=library]').click()`);
  await js(`document.querySelector('[data-pin-panel=overview]').click()`);
  assert.deepEqual(await pressed(), []);
  const filter = text => js(`(()=>{const el=document.querySelector('.launcher-input');el.value=${JSON.stringify(text)};el.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  await filter('terminal');
  await until(`document.querySelectorAll('.launcher-pin').length===1`, 'filtered actions');
  await js(`document.querySelector('[data-pin-panel=terminal]').click()`);
  assert.deepEqual(await pressed(), ['terminal']);
  assert.equal(await js(`document.querySelector('.launcher-input').value`), 'terminal', 'toggling a pin preserves the launcher and search');
  await filter('');
  assert.deepEqual(await js('[...fixture.pinned.value]'), ['terminal']);
  await js('fixture.file({request:7,location:{line:23}})');
  await until("document.querySelector('#preview')?.textContent==='7'", 'initial jump');
  await js(`document.querySelector('.sp-tab.active').dispatchEvent(new MouseEvent('contextmenu',{
    bubbles:true,cancelable:true,clientX:900,clientY:40}))`);
  await until("document.querySelectorAll('[role=menuitem]').length===4", 'tab context menu');
  await js("document.querySelectorAll('[role=menuitem]')[3].click()");
  await until(`document.querySelector('.confirm-close-tabs')`, 'confirm desktop bulk close');
  await js(`document.querySelector('.confirm-close-tabs').click()`);
  await until("!document.querySelector('#preview') && document.querySelector('.launcher-input')", 'bulk close');
  await js('fixture.file()');
  await until("document.querySelector('#preview')", 'reopened file');
  assert.equal(await js("document.querySelector('#preview').textContent"), 'none');
  const settleTabs = async count => {
    await until(`document.querySelectorAll('.sp-strip .sp-tab').length===${count}`, `${count} tabs`);
    await js(`Promise.allSettled(document.querySelector('.sp-desktop-bar').getAnimations({subtree:true}).map(a=>a.finished)).then(()=>true)`);
  };
  const stripState = () => js(`(()=>{const s=document.querySelector('.sp-strip');return [s.scrollWidth>s.clientWidth+1,s.classList.contains('fade-left'),s.classList.contains('fade-right')]})()`);
  await js(`document.querySelector('.sp-desktop-bar').style.width='520px';fixture.file(null,'b6')`);
  await settleTabs(2);
  await js(`document.querySelector('.sp-strip .sp-tab-close').click()`);
  await settleTabs(1);
  await writeScreenshot(send, 'remaining-file.png');
  assert.deepEqual(await stripState(), [false,false,false], 'closing a preceding tab leaves the last file fully visible');
  await js(`fixture.file(null,'c7');fixture.file(null,'d8')`);
  await settleTabs(3);
  await js(`document.querySelector('.sp-strip').scrollLeft=0`);
  await until(`document.querySelector('.sp-strip.fade-right:not(.fade-left)')`, 'real overflow at start');
  await js(`document.querySelector('.sp-strip').scrollLeft=1000`);
  await until(`document.querySelector('.sp-strip.fade-left:not(.fade-right)')`, 'real overflow at end');
  await js(`document.querySelector('.sp-strip').scrollLeft=0`);
  await until(`document.querySelector('.sp-strip.fade-right:not(.fade-left)')`, 'back at start');
  await js(`document.querySelector('.sp-strip .sp-tab-close').click()`);
  await settleTabs(2);
  assert.deepEqual(await stripState(), [false,false,false], 'remaining tabs fit after closing the first of three');
  await js(`document.querySelector('.sp-desktop-bar').style.width='320px'`);
  await until(`document.querySelector('.sp-strip.fade-right')`, 'shrinking the pane restores the fade');
  await js(`document.querySelector('.sp-desktop-bar').style.width='700px'`);
  await until(`!document.querySelector('.sp-strip.fade-left,.sp-strip.fade-right')`, 'widening the pane clears both fades');
  await send('Emulation.setDeviceMetricsOverride', {width:390,height:844,deviceScaleFactor:1,mobile:true});
  await js('fixture.mobile.value=true');
  await until(`document.querySelector('.sp-count-btn')`, 'mobile tabs');
  await js(`fixture.newTab();new Promise(r=>setTimeout(r,450))`);
  const startMorph = async selector=>{
    await js(`(async()=>{
      document.querySelector('${selector}').click();
      await new Promise(requestAnimationFrame);
      window.frameEl=document.querySelector('.tab-page-frame.is-morphing');
      window.motion=[...frameEl.getAnimations({subtree:true}),...document.querySelector('.sp-switcher').getAnimations()];
      for(const a of motion) a.pause();
    })()`);
  };
  const sample = async (fraction,name)=>{
    const state=await js(`(()=>{
      for(const a of motion)a.currentTime=a.effect.getTiming().duration*${fraction};
      const box=el=>{const b=el.getBoundingClientRect();return [b.left,b.top,b.width,b.height].map(Math.round)};
      return {size:box(frameEl),opacity:+getComputedStyle(frameEl).opacity,body:+getComputedStyle(frameEl.firstElementChild).opacity,
       row:box(document.querySelector('.sp-switcher-card.active')),border:getComputedStyle(frameEl).outlineColor};
    })()`);
    await writeScreenshot(send, `${name}.png`);
    return state;
  };
  const finish = ()=>js(`motion.forEach(a=>a.finish())`);
  await startMorph('.sp-count-btn');
  assert.equal(await js('motion[0].effect.getTiming().duration'),200);
  const initial=await sample(0,'initial');
  // Check the timeline, not a wall-clock frame rate. Previously the height was
  // frozen between 75ms and 93ms before starting a second acceleration.
  const heights = await js(`Array.from({length:39}, (_,i)=>{
    for (const a of motion) a.currentTime=i*4;
    return frameEl.getBoundingClientRect().height;
  })`);
  assert.ok(heights.slice(1).every((h,i)=>h<heights[i]), 'morph starts immediately with no plateau');
  const speed = i=>heights[i]-heights[i+1];
  assert.ok(speed(14)>speed(0) && speed(14)>speed(36), 'gather speed and ease into the row');
  const small=await sample(.18,'shrink');
  const sweep=await sample(.3,'sweep');
  const middle=await sample(.5,'middle');
  const landing=await sample(.79,'landing');
  assert.ok(small.size[2]<initial.size[2] && small.size[3]<initial.size[3] && small.body===1);
  assert.equal(initial.border,small.border,'frame is already moving before the outline appears');
  assert.notEqual(sweep.border,small.border,'outline fades in after clearing the sheet edge');
  assert.notEqual(sweep.border,middle.border,'outline does not pop in');
  assert.equal(middle.border,landing.border);
  assert.ok(sweep.size[3]<small.size[3] && sweep.body<small.body && sweep.body>middle.body);
  assert.ok(middle.body>0 && middle.body<1 && middle.size[3]<small.size[3]);
  assert.deepEqual(landing.size,landing.row);
  assert.equal(landing.body,0);
  await finish();
  await until(`!document.querySelector('.sp-switcher[inert]')`,'overview interactive');
  await writeScreenshot(send,'tabs.png');
  assert.ok(await js(`!!document.querySelector('.island-heading .sp-switcher-clear')&&!document.querySelector('.sp-switcher-foot')`));
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  const rows=()=>js(`[...document.querySelectorAll('.sp-switcher-card[data-tab-id]')].map(el=>[el.dataset.tabId,el.classList.contains('active')])`);
  const cardSizes=()=>js(`[...document.querySelectorAll('.sp-switcher-card[data-tab-id]')].map(card=>[card.offsetHeight,card.querySelector('.sp-switcher-close').offsetHeight,card.querySelector('.sp-switcher-text').offsetHeight])`);
  const originalSizes=await cardSizes();
  const original=await rows();
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const touch=(type,p)=>send('Input.dispatchTouchEvent',{type,touchPoints:p?[p]:[]});
  const swipe=async(dx,mode='touchEnd',index=0)=>{
    const start=await js(`(()=>{const el=document.querySelectorAll('.sp-switcher-card[data-tab-id]')[${index}];const b=el.getBoundingClientRect();return {x:b.left+70,y:b.top+b.height/2}})()`);
    await touch('touchStart',start);
    for(const step of [.2,.55,1])await touch('touchMove',{x:start.x+step*dx,y:start.y+1});
    await pause(100);
    if (dx>=140){
      const mid=await js(`(()=>{const el=document.querySelector('[data-swiping]');return el && [el.getBoundingClientRect().left,+getComputedStyle(el).opacity]})()`);
      assert.ok(mid && mid[0]>start.x && mid[1]>0 && mid[1]<.8, 'slide follows finger and fades');
      await writeScreenshot(send,'swipe.png');
    }
    await touch(mode);await pause(260);
  };
  await swipe(42);
  assert.deepEqual(await rows(),original,'short swipe snaps back without activating');
  await swipe(164,'touchCancel');
  assert.deepEqual(await rows(),original,'cancel cannot close');
  await swipe(158);
  assert.deepEqual(await rows(),original.slice(1),'right swipe closes only one tab');
  assert.deepEqual(await cardSizes(), originalSizes.slice(1),'Undo leaves each remaining card and its controls at their original height');
  await writeScreenshot(send,'undo.png');
  await js(`document.querySelector('.tab-close-notice button').click()`);
  await pause(280);
  assert.deepEqual(await rows(),original,'undo restores position and active tab');
  const second=await js(`(()=>{const list=document.querySelector('.sp-switcher-list');list.style.maxHeight='153px';
    const b=list.children[1].getBoundingClientRect();return {x:b.left+60,y:b.top+b.height/2}})()`);
  await touch('touchStart',second);
  for(const dy of [14,30,52,69])await touch('touchMove',{x:second.x+dy*.18,y:second.y-dy});
  await touch('touchEnd');await pause(250);
  assert.ok(await js(`document.querySelector('.sp-switcher-list').scrollTop>10`),'vertical swipe scrolls');
  assert.deepEqual(await rows(),original,'vertical scroll keeps all tabs');
  await js(`document.querySelector('.sp-switcher-list').style.removeProperty('max-height')`);
  await pause(150);
  await touch('touchStart',second);await pause(310);
  await until('document.querySelector(".sp-switcher-card.is-dragging")','long press reserves sorting');
  await touch('touchMove',{x:second.x+146,y:second.y-75});
  await touch('touchEnd');await pause(260);
  assert.deepEqual(await rows(),[original[1],original[0],original[2]],'long press reorders instead of closing');
  await pause(180); // Next step invokes .click() without a fresh pointerdown; let compatibility-click suppression expire.
  await send('Emulation.setTouchEmulationEnabled',{enabled:false});
  await startMorph('.sp-switcher-card.active');
  assert.deepEqual((await sample(.5,'reverse')).size,middle.size);
  assert.deepEqual((await sample(.7,'return')).size,sweep.size);
  await finish();
  await until(`!document.querySelector('.sp-switcher')`,'expanded');
  const openTabs=async()=>{
    await js(`document.querySelector('.sp-count-btn').click()`);
    await until(`document.querySelector('.sp-switcher:not([inert])')`, 'tab overview ready');
  };
  await openTabs();
  await js(`document.querySelector('.sp-switcher-card:not(.active)').click()`);
  await until(`!document.querySelector('.sp-switcher')&&document.querySelector('#preview')`, 'open another tab');
  await openTabs();
  await js(`document.querySelector('.sp-mobile-btn:not(.sp-switcher-clear)').click()`);
  await until(`!document.querySelector('.sp-switcher')&&document.querySelector('.launcher-input')`, 'header plus opens new tab');
  await openTabs();
  const before=await js(`document.querySelectorAll('.sp-switcher-card').length`);
  assert.ok(before>1);
  assert.ok(await js(`(()=>{const clear=document.querySelector('.sp-switcher-clear'),toggle=document.querySelector('.sp-count-btn');
    const [r,g,b]=getComputedStyle(clear).color.match(/\\d+/g).map(Number);
    return clear.getBoundingClientRect().right+120<toggle.getBoundingClientRect().left && r>g && r>b;})()`));
  await js(`document.querySelector('.sp-switcher-clear').click()`);
  await until(`document.querySelector('.cancel-close-tabs')`, 'mobile confirm');
  await js(`new Promise(r=>setTimeout(r,300))`);
  await writeScreenshot(send,'confirm.png');
  await js(`document.querySelector('.cancel-close-tabs').click()`);
  await until(`!document.querySelector('.confirm-close-tabs')`, 'cancel');
  assert.equal(await js(`document.querySelectorAll('.sp-switcher-card').length`),before);
  await js(`document.querySelector('.sp-switcher-clear').click()`);
  await until(`document.querySelector('.confirm-close-tabs')`, 'second confirm');
  await js(`document.querySelector('.confirm-close-tabs').click()`);
  await until(`document.querySelector('.sp-count-box')?.textContent==='1'&&!document.querySelector('#preview,.sp-switcher,.confirm-close-tabs')`, 'close all returns to one empty tab');
  await filter('terminal');
  await openTabs();
  await writeScreenshot(send,'one-tab.png');
  const single=await rows();
  assert.equal(single.length,1);
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await swipe(164);
  const replacement=await rows();
  assert.equal(replacement.length,1,'swiping the lone launcher keeps the switcher open');
  assert.notEqual(replacement[0][0],single[0][0],'replacement has a new tab identity');
  assert.equal(await js(`document.querySelector('.launcher-input').value`),'','fresh launcher has no previous search');
  await js(`document.querySelector('.tab-close-notice button').click()`);
  await pause(260);
  assert.deepEqual(await rows(),single,'undo replaces the fallback instead of adding an extra tab');
  assert.equal(await js(`document.querySelector('.launcher-input').value`),'terminal','undo restores search');
  await js(`document.querySelector('.sp-switcher-close').click()`);
  await pause(260);
  assert.equal((await rows()).length,1,'close button also keeps the switcher open');
  assert.notEqual((await rows())[0][0],single[0][0]);
  assert.equal(await js(`document.querySelector('.launcher-input').value`),'');
  await send('Emulation.setTouchEmulationEnabled',{enabled:false});
  await js(`document.querySelector('.sp-count-btn').click()`);
  await until(`!document.querySelector('.sp-switcher')`,'return from fresh launcher');
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await openTabs();
  assert.equal(await js(`!!document.querySelector('.is-morphing')`),false);
  await js(`document.querySelector('.sp-mobile-title').click()`);
  await until(`!document.querySelector('.sp-switcher')`, 'header returns to active page');
  // The same '+' must work both while looking at a blank tab and in the overview.
  const plus = () => js(`document.querySelector('.island-actions .sp-mobile-btn:not(.sp-count-btn)').click()`);
  const query = () => js(`document.querySelector('.launcher-input').value`);
  await filter('first query');
  await plus();
  await until(`document.querySelector('.sp-count-box').textContent==='2'`, 'new tab from another launcher');
  assert.equal(await query(),'');
  await filter('second query');
  await openTabs();
  await plus();
  await until(`!document.querySelector('.sp-switcher') && document.querySelector('.sp-count-box').textContent==='3'`, 'new tab from switcher');
  assert.equal(await query(),'');
  for(const [index, expected] of ['first query','second query',''].entries()) {
    await openTabs();
    assert.equal(new Set((await rows()).map(([id])=>id)).size,3);
    await js(`document.querySelectorAll('.sp-switcher-card[data-tab-id]')[${index}].click()`);
    await until(`!document.querySelector('.sp-switcher')`,'select a launcher');
    assert.equal(await query(),expected,'each launcher retains its own search');
  }
  await openTabs();
  const addPoint = await js(`(()=>{
    const list = document.querySelector('.sp-switcher-list');
    const add = list.querySelector('.tab-switcher-add');
    const row = add.previousElementSibling;
    const b = add.getBoundingClientRect(), a = row.getBoundingClientRect();
    return {last:add===list.lastElementChild,afterTab:row.hasAttribute('data-tab-id'),gap:b.top-a.bottom,
      border:getComputedStyle(add).borderTopStyle,x:b.left+b.width/2,y:b.top+b.height/2};
  })()`);
  assert.ok(addPoint.last && addPoint.afterTab && addPoint.gap===8 && addPoint.border==='dashed');
  await writeScreenshot(send,'list-end.png');
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await touch('touchStart',{x:addPoint.x,y:addPoint.y});
  await touch('touchEnd');
  await until(`!document.querySelector('.sp-switcher') && document.querySelector('.sp-count-box').textContent==='4'`, 'one tap on list end creates and opens one tab');
  assert.equal(await query(),'');
  await send('Emulation.setTouchEmulationEnabled',{enabled:false});
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  // Switching system motion preferences restarts the outer sheet CSS animation.
  await js(`new Promise(requestAnimationFrame).then(()=>Promise.allSettled(document.querySelector('.island-sheet').getAnimations().map(a=>a.finished))).then(()=>true)`);
  for(const scrolled of [false,true]) {
    await openTabs();
    const beforeAdd = await js(`(()=>{
      const list=document.querySelector('.sp-switcher-list');
      if(${scrolled}){list.style.maxHeight='208px';list.scrollTop=list.scrollHeight;}
      const b=list.querySelector('.tab-switcher-add').getBoundingClientRect();
      return {box:[b.left,b.top,b.width,b.height].map(Math.round),count:list.children.length,scroll:list.scrollTop};
    })()`);
    if(scrolled) assert.ok(beforeAdd.scroll>0);
    await writeScreenshot(send,`add-${scrolled}-before.png`);
    await startMorph('.tab-switcher-add');
    const atStart=await sample(0,`add-${scrolled}-solid`);
    assert.deepEqual(atStart.size,beforeAdd.box,'expansion starts at the exact dashed outline');
    assert.deepEqual(atStart.row,beforeAdd.box,'new active tab occupies the dashed slot');
    assert.equal(await js(`document.querySelector('.sp-switcher-list').children.length`),beforeAdd.count);
    assert.equal(await js(`document.querySelector('.sp-switcher-list').scrollTop`),beforeAdd.scroll);
    assert.equal(await js(`getComputedStyle(document.querySelector('.sp-switcher-card.active')).borderTopStyle`),'solid');
    for(const t of [.1,.5,.96]) {
      const state=await sample(t,`add-${scrolled}-${t}`);
      assert.equal(await js(`!!document.querySelector('.tab-switcher-add')`),false,'no new dashed row on the way out');
      if(t===.5)assert.ok(state.size[3]>atStart.size[3]);
    }
    await finish();
    await until(`!document.querySelector('.sp-switcher')`, 'created tab expanded');
    assert.equal(await query(),'');
    await openTabs();
    assert.equal(await js(`document.querySelectorAll('.tab-switcher-add:last-child').length`),1,'action returns next time');
    assert.equal((await rows()).length,beforeAdd.count);
    await writeScreenshot(send,`add-${scrolled}-reopened.png`);
    await js(`document.querySelector('.sp-count-btn').click()`);
    await until(`!document.querySelector('.sp-switcher')`, 'back to launcher');
  }
  await js('fixture.mobile.value=false');
  await send('Emulation.setDeviceMetricsOverride',{width:1100,height:800,deviceScaleFactor:1,mobile:false});
  await js('fixture.launch()');
  await until('fixture.enable.length', 'direct navigation enables disabled browser on mount');
  assert.deepEqual(await js('fixture.enable'), [{ browser: true }]);
  console.log('Passed launcher pin toggles, dark launcher focus border, file tab bulk close and browser auto-enable.');
}, {plugins:[fileProbe]});
