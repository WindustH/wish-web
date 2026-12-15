import assert from 'node:assert/strict';
import { writeScreenshot } from '../artifacts.mjs';
import { browserFixture } from './browserFixture.mjs';

const html = `<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';
import {createRouter,createMemoryHistory} from 'vue-router';
import {TooltipProvider} from 'reka-ui';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {sessions} from '/src/core/state/sessionsSlice.ts';
import {createBackLayers,setBackLayers} from '/src/ui/backLayers.ts';
import SessionList from '/src/features/sessions/SessionList.vue';
import '/src/styles/tokens.css';import '/src/styles/base.css';
import '/src/styles/layout.css';import '/src/styles/components.css';import '/src/styles/features.css';
registerBrowserPlatform({namespace:'session-list-mount-test',version:1});
const back=createBackLayers(window);setBackLayers(back);
const data={rows:[],folders:[]};
window.fetch=async input=>{
  if(String(input).includes('/folders'))return Response.json(data.folders);
  const rows=data.rows;
  if(data.hold)await new Promise(resolve=>data.release=resolve);
  return Response.json({items:rows,next:null});
};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',name:'all-sessions',component:{render:()=>null}}]});
await router.push('/');
const mounted=ref(true),errors=[];
const app=createApp({render:()=>h(TooltipProvider,{},()=>h('div',{class:'shell',style:'width:256px;height:700px;display:flex'},mounted.value?[h(SessionList)]:[]))});
app.config.errorHandler=error=>errors.push(String(error));
app.use(router).mount('#app');
window.fixture={sessions,mounted,errors,data,back,router};
</script></body></html>`;

await browserFixture(html, async ({ js, until, send, click }) => {
  const dockFits = () => js(`(()=>{const buttons=[...document.querySelectorAll('.sl-select-actions button')];return buttons.length===4 && new Set(buttons.map(button=>button.offsetTop)).size===1})()`);
  assert.deepEqual(await js('fixture.errors'), [], 'empty list mounts without eager computed initialization errors');
  await until('!!document.querySelector(".sessions-pane") && !fixture.sessions.loading.value', 'empty list mounts');
  await js(`fixture.data.rows=['first','second','third'].map(id=>({
    kind:'session',parent:null,pinned:false,session:{id,name:id,updated_at:Date.now()},
    status:{running:false,phase:'Idle',config:{model:'fixture'},metadata:{}},revision:1
  }));fixture.sessions.refresh()`);
  await until('document.querySelectorAll(".sl-item").length===3 && !!document.querySelector("[data-session-id=first] .sl-row")', 'loaded sessions render');
  await js(`document.querySelector('[data-session-id="first"] .sl-menu-trigger').click()`);
  const labels = selector => js(`[...document.querySelectorAll('${selector} .menu-item-label')].map(el=>el.textContent.trim())`);
  await until('!!document.querySelector(".menu-pop [aria-haspopup=menu]")','more session actions');
  assert.deepEqual(await labels('.menu-pop'),['置顶','移动到…','重命名','编辑标签','多选','更多操作','删除']);
  await click('.menu-pop [aria-haspopup=menu]');
  await until('!!document.querySelector("[data-navigation-submenu] .menu-item")','secondary actions open');
  assert.deepEqual(await labels('[data-navigation-submenu]'),['自动重命名','导出会话','归档会话…','清理历史']);
  await click('.menu-backdrop');
  await until('!document.querySelector(".menu-pop")','both menus dismiss together');
  await js(`document.querySelector('[data-session-id="first"] .sl-row').dispatchEvent(new MouseEvent('click',{bubbles:true,shiftKey:true,button:0}))`);
  await until('document.querySelectorAll(".sl-item.chosen").length===1', 'shift-click selects a session');
  assert.ok(await dockFits(),'four desktop buttons fit a 256px sidebar');
  await js('fixture.data.rows=fixture.data.rows.filter(row=>row.session.id!=="first");fixture.sessions.refresh()');
  await until('document.querySelectorAll(".sl-item").length===2 && !document.querySelector(".sl-item.chosen")', 'removed rows leave the selection');
  await js(`document.querySelector('[data-session-id="second"] .sl-row').click()`);
  await until('document.querySelectorAll(".sl-item.chosen").length===1', 'selection remains usable after pruning');
  await js('document.querySelector(".sl-heading button").click()');
  await until('!document.querySelector(".sl-item")', 'folded section hides rows');
  await js('document.querySelector(".sl-heading button").click()');
  await until('document.querySelectorAll(".sl-item").length===2 && !document.querySelector(".sl-item.chosen")', 'folded rows are no longer selected');
  await js('fixture.mounted.value=false');
  await until('!document.querySelector(".sessions-pane")', 'list unmounts');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await js('document.querySelector(".shell").style.width="100vw";document.querySelector(".shell").classList.add("mobile")');
  await js('fixture.mounted.value=true');
  await until('document.querySelectorAll(".sl-item").length===2', 'populated mobile list remounts');
  assert.ok(await js(`(()=>{
    const row=document.querySelector('.sessions-pane > .sl-masthead + .sl-new');
    const rect=row?.getBoundingClientRect();
    return row?.textContent.trim()==='新建会话' && rect.height>=44 && rect.width>=innerWidth-32 &&
      rect.top>=document.querySelector('.sl-head').getBoundingClientRect().bottom &&
      rect.bottom<=document.querySelector('.sl-scroll').getBoundingClientRect().top;
  })()`),'mobile new session has its own full touch row between search and the scrolling list');
  await writeScreenshot(send,'mobile-new-session.png');
  await send('Emulation.setDeviceMetricsOverride', {width:820,height:1100,deviceScaleFactor:1,mobile:true});
  await until(`(()=>{const boxes=['.sl-masthead','.sl-new','.sl-scroll'].map(sel=>document.querySelector(sel).getBoundingClientRect());
    return innerWidth===820 && boxes.every(r=>r.width===640 && r.left===90)})()`,'tablet new row is centered with search and list');
  await writeScreenshot(send,'tablet-new-session.png');
  await send('Emulation.setDeviceMetricsOverride', {width:390,height:844,deviceScaleFactor:1,mobile:true});
  await until(`document.querySelector('.sl-new').offsetWidth===390`,'phone row stretches again');
  await click('.sl-add');
  await until('!!document.querySelector(".menu-pop .menu-item")','mobile creation menu');
  assert.deepEqual(await labels('.menu-pop'),['新建文件夹']);
  await click('.menu-backdrop');
  await until('!document.querySelector(".menu-pop")','creation menu closes');
  await js(`document.querySelector('[data-session-id="second"] .sl-row').dispatchEvent(new MouseEvent('click',{bubbles:true,shiftKey:true,button:0}))`);
  await until('!!document.querySelector(".sl-select-bar")','mobile selection registers its back layer');
  assert.ok(await dockFits(),'four mobile buttons fit a 390px screen');
  await js('history.back()');
  await until('!document.querySelector(".sl-select-bar")','system Back exits selection before leaving the list');
  await js(`fixture.data.folders=[{id:'travel',name:'Travel',parent:null}];
    fixture.data.rows=[{kind:'folder',folder:fixture.data.folders[0]}];fixture.sessions.refresh()`);
  await until('!!document.querySelector("[data-folder-id=travel]")','folder at root');
  await js(`fixture.data.rows=[];fixture.data.hold=true;document.querySelector('[data-folder-id=travel] .sl-row').click()`);
  await until('!document.querySelector("[data-folder-id=travel]")','old directory does not linger under the new path');
  await until('document.querySelectorAll(".sl-skeleton .chat-skeleton").length===5','pending folder skeletons');
  const directoryReply=await js('!!fixture.data.release');assert.ok(directoryReply);
  await js('fixture.data.hold=false;fixture.data.release()');
  await until('document.querySelector(".sl-state.hint")?.textContent.match(/empty|空/)','empty folder resolves');
  await js(`fixture.data.rows=[{kind:'folder',folder:fixture.data.folders[0]}];document.querySelector('.sl-up').click()`);
  await until('!!document.querySelector("[data-folder-id=travel]")','parent rows return');
  await js("fixture.data.rows=[];fixture.data.hold=true;fixture.sessions.open('travel')");
  await js(`fixture.data.hold=false;fixture.data.rows=[{kind:'folder',folder:fixture.data.folders[0]}];fixture.sessions.open(null);fixture.data.release()`);
  await until('!!document.querySelector("[data-folder-id=travel]") && !document.querySelector(".sl-skeleton, .rearranging")','rapid return keeps latest folder visible');
  // A fresh mobile visit starts at the current folder; only clicks record locations.
  await js(`fixture.mounted.value=false;fixture.data.folders.push({id:'day',name:'Day',parent:'travel'})`);
  await until('!document.querySelector(".sessions-pane")','previous list visit ends');
  await js('window.pageBacks=0;fixture.back.setPageBack(()=>pageBacks++);fixture.mounted.value=true');
  const enter=async (id,children)=>{
    const sel=`[data-folder-id="${id}"] .sl-row`;
    await until(`!!document.querySelector('${sel}')`,'folder '+id);
    await js(`fixture.data.rows=fixture.data.folders.filter(f=>${JSON.stringify(children)}.includes(f.id)).map(folder=>({kind:'folder',folder}));document.querySelector('${sel}').click()`);
    await until(`fixture.sessions.folder.value===${JSON.stringify(id)} && !fixture.sessions.loading.value`, 'entered '+id);
  };
  await enter('travel',['day']);await enter('day',[]);
  await js('history.back()');await until('fixture.sessions.folder.value==="travel" && !fixture.sessions.loading.value','folder B returns to visited A');
  await js('history.back()');await until('fixture.sessions.folder.value===null && !fixture.sessions.loading.value','folder A returns to visited root');
  assert.equal(await js('pageBacks'),0);
  await js('history.back()');await until('pageBacks===1','empty list history defers to the page');
  await js('fixture.sessions.open("day")');await until('fixture.sessions.folder.value==="day" && !fixture.sessions.loading.value','programmatic positioning');
  await js('history.back()');await until('pageBacks===2 && fixture.sessions.folder.value==="day"','programmatic location does not claim Back');
  await click('.sl-new');
  await until(`fixture.router.currentRoute.value.fullPath==='/new?folder=day'`,'new session keeps the current folder');
  assert.deepEqual(await js('fixture.errors'), []);
  console.log('Session list: empty and populated mount, selection pruning, folding and mobile remount passed');
});
