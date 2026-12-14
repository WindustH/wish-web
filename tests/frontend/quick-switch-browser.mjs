import assert from 'node:assert/strict';
import {browserFixture} from './browserFixture.mjs';
import {writeScreenshot} from '../artifacts.mjs';
const html=String.raw`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="app"></div><div id="editor" contenteditable="true"></div><input id="recorder" data-keyboard-boundary><script type="module">
import {createApp,h} from 'vue';import {createRouter,createMemoryHistory} from 'vue-router';import {TooltipProvider} from 'reka-ui';
import Quick from '/src/features/sessions/SessionCommandPalette.vue';
import {quickSwitchOpen,rememberSessionVisit,sessionVisits} from '/src/features/shell/quickSwitch.ts';
import {shortcuts} from '/src/core/state/shortcutsSlice.ts';
import {installShortcuts} from '/src/features/shell/shortcuts.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
registerBrowserPlatform({namespace:'quick-fixture',version:1});
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/',component:{render:()=>null}},{path:'/s/:id',name:'chat',component:{render:()=>null}}]});
const row=(id,name,updated,running=false)=>({kind:'session',parent:id==='active'?'nested':null,session:{id,name,provider:'test',updated_at:updated},status:{config:{model:'test-model'},metadata:{tags:['work']},running,phase:running?'Running':'Idle',...(id==='active'?window.activeStatus:{})}});
const relevanceRow=(id,name,provider,updated)=>{
 const item=row(id,name,updated);
 item.session.provider=provider;
 return item;
};
const relevanceRows=[relevanceRow('rank-network','# Network','openai_codex',400),
 relevanceRow('rank-notes','# AI 笔记','openai_codex',300),
 relevanceRow('rank-marked','# AI','test',200),relevanceRow('rank-plain','AI','test',100)];
window.calls=[];window.fetch=async(url,options)=>{
 calls.push(String(url));
 const folderRead=String(url).includes('/folders');
 if(window.holdQuickRead&&!folderRead)await new Promise(resolve=>window.finishQuickRead=resolve);
 return new Response(JSON.stringify(folderRead ? [{id:'root',name:'Projects',parent:null},{id:'nested',name:'Work',parent:'root'}] : {items:window.relevanceCatalog ? relevanceRows : window.longCatalog ? Array.from({length:65},(_,i)=>row(String(i),'Session '+i,1000-i)) : [row('old','Visited earlier',1),row('new','Recently updated',999),row('active',window.quickName||'Working session',3,true)],next:null}),{headers:{'content-type':'application/json'}});
};
rememberSessionVisit('old');
installShortcuts({quickSwitchSessions:()=>quickSwitchOpen.value=!quickSwitchOpen.value,openNewSession(){},openSettings(){},focusSessionSearch:async()=>{},focusChatSearch:async()=>{},canSearchChat:()=>true,sidebarToggle:()=>null});
await router.push('/');await router.isReady();createApp({render:()=>h(TooltipProvider,{},()=>quickSwitchOpen.value?h(Quick,{initialScope:"sessions",onClose:()=>quickSwitchOpen.value=false}):null)}).use(router).mount('#app');
window.fixture={router,quickSwitchOpen,sessionVisits,rememberSessionVisit,shortcuts};
document.querySelector('#editor').addEventListener('keydown',e=>{if(e.key==='F4'||e.ctrlKey||e.metaKey){e.preventDefault();e.stopPropagation()}});
</script></body></html>`;
await browserFixture(html,async({js,until,send})=>{
 await js(`document.body.focus()`);
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:';',code:'Semicolon',windowsVirtualKeyCode:186});
 await send('Input.dispatchKeyEvent',{type:'keyUp',key:';',code:'Semicolon',windowsVirtualKeyCode:186});
 await until('document.querySelectorAll(".quick-result").length===3','loaded');
 assert.equal(await js('document.querySelector(".quick-result strong").textContent'),'Visited earlier');
 assert.equal(await js('document.activeElement.getAttribute("role")'),'combobox');
 assert.ok(await js('calls[0].includes("flat=true")'));
 await js(`const input=document.querySelector('.quick-search input');input.value='work';input.dispatchEvent(new Event('input',{bubbles:true}))`);
 await until('document.querySelectorAll(".quick-result").length===3','tag matches');
 assert.equal(await js('document.querySelector(".quick-path").textContent'),'Projects / Work');
 assert.equal(await js('document.querySelector(".modal-head, .quick-filters")'),null);
 assert.equal(await js('document.querySelector(".session-quick-switch").textContent.includes("test-model")'),false);
 assert.equal(await js('document.querySelector("#quick-session-active .quick-kind").getAttribute("aria-label")'),'运行中');
 assert.equal(await js('document.querySelector("#quick-session-active .quick-kind svg").classList.contains("spin")'),true);
 assert.equal(await js('getComputedStyle(document.querySelector("#quick-session-active .quick-kind svg")).borderTopWidth'),'0px','loading SVG has no extra CSS ring');
 assert.equal(await js('document.querySelectorAll(".quick-state, .quick-waiting, .quick-result .spinner").length'),0,'no duplicate right-side indicators');
 await writeScreenshot(send,'compact-desktop.png');
 await js(`document.documentElement.dataset.theme='dark'`);
 await writeScreenshot(send,'compact-dark.png');
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await writeScreenshot(send,'compact-mobile.png');
 assert.ok(await js('document.querySelector(".session-quick-switch").getBoundingClientRect().width <= innerWidth'));
 await send('Emulation.clearDeviceMetricsOverride',{});
 await js(`const folderInput=document.querySelector('.quick-search input');folderInput.value='Projects Work';folderInput.dispatchEvent(new Event('input',{bubbles:true}))`);
 await until('document.querySelectorAll(".quick-result").length===1','folder path filter');
 assert.equal(await js('document.querySelector(".quick-result strong").textContent'),'Working session');
 await js(`document.querySelector('.quick-search input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))`);
 await until('fixture.router.currentRoute.value.params.id==="active"','selection navigates');
 assert.equal(await js('fixture.quickSwitchOpen.value'),false);
 await js(`window.holdQuickRead=true;document.dispatchEvent(new KeyboardEvent('keydown',{key:';',bubbles:true,cancelable:true}))`);
 await until('fixture.quickSwitchOpen.value && !!window.finishQuickRead && document.querySelectorAll(".quick-result").length===3','reopen uses the cached list while refreshing');
 assert.equal(await js('document.querySelector("#quick-session-active strong").textContent'),'Working session');
 await js(`window.holdQuickRead=false;window.quickName='Fresh session title';window.finishQuickRead()`);
 await until('document.querySelector("#quick-session-active strong")?.textContent==="Fresh session title"','fresh list replaces the cached results');
 await js('delete window.quickName');
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
 await until('!fixture.quickSwitchOpen.value','Escape closes');
 assert.ok(await js('fixture.sessionVisits().old>0'));
 // Default printable semicolon binding leaves text entry alone and opens outside inputs.
 const semicolon=target=>js(`document.querySelector('${target}').dispatchEvent(new KeyboardEvent('keydown',{key:';',code:'Semicolon',bubbles:true,cancelable:true}))`);
 assert.equal(await semicolon('#editor'),true,'semicolon remains editable');
 assert.equal(await semicolon('#recorder'),true,'recorder owns semicolon');
 assert.equal(await semicolon('body'),false,'default semicolon opens quick switch');
 await until('fixture.quickSwitchOpen.value','semicolon opens outside editor');
 assert.equal(await semicolon('.quick-search input'),true,'semicolon remains editable in quick switch search');
 await js('fixture.quickSwitchOpen.value=false');
 // Explicit F4 function-key binding still opens from editors and toggles closed from search.
 assert.equal(await js(`fixture.shortcuts.setBinding('quickSwitchSessions',{key:'F4'})`),true);
 await js('fixture.shortcuts.load()');
 const f4=async(target,extra={})=>js(`document.querySelector('${target}').dispatchEvent(new KeyboardEvent('keydown',${JSON.stringify({key:'F4',code:'F4',bubbles:true,cancelable:true,...extra})}))`);
 await f4('#recorder');
 assert.equal(await js('fixture.quickSwitchOpen.value'),false,'recorder owns F4');
 await f4('#editor',{altKey:true});
 assert.equal(await js('fixture.quickSwitchOpen.value'),false,'Alt+F4 does not match');
 await js(`document.querySelector('#editor').dispatchEvent(new KeyboardEvent('keydown',{key:' ',code:'Space',ctrlKey:true,bubbles:true,cancelable:true}))`);
 assert.equal(await js('fixture.quickSwitchOpen.value'),false,'Ctrl+Space is no longer the default');
 await f4('#editor');await until('fixture.quickSwitchOpen.value','F4 opens from editor');
 await f4('.quick-search input',{repeat:true});
 assert.equal(await js('fixture.quickSwitchOpen.value'),true,'held F4 does not toggle repeatedly');
 await f4('.quick-search input');await until('!fixture.quickSwitchOpen.value','F4 closes from search');
 // Explicit custom Ctrl+Space bindings retain their IME handling.
 await js(`fixture.shortcuts.setBinding('quickSwitchSessions',{key:' ',ctrl:true})`);
 const key=async(target,extra)=>js(`document.querySelector('${target}').dispatchEvent(new KeyboardEvent('keydown',${JSON.stringify({key:'Process',code:'Space',keyCode:229,ctrlKey:true,isComposing:true,bubbles:true,cancelable:true,...extra})}))`);
 await key('#recorder',{});
 assert.equal(await js('fixture.quickSwitchOpen.value'),false,'shortcut recorder retains the key');
 await key('#editor',{ctrlKey:false});
 assert.equal(await js('fixture.quickSwitchOpen.value'),false,'ordinary IME Space does not open palette');
 await key('#editor',{altKey:true});
 assert.equal(await js('fixture.quickSwitchOpen.value'),false,'extra modifiers do not match');
 await key('#editor',{ctrlKey:false,metaKey:true});
 assert.equal(await js('fixture.quickSwitchOpen.value'),false,'Meta+Space does not activate a Ctrl+Space binding');
 await key('#editor',{});
 await until('fixture.quickSwitchOpen.value','IME physical Ctrl+Space opens before editor');
 await key('.quick-search input',{repeat:true});
 assert.equal(await js('fixture.quickSwitchOpen.value'),true,'held shortcut does not toggle repeatedly');
 await key('.quick-search input',{});
 await until('!fixture.quickSwitchOpen.value','same shortcut closes');
 await js(`fixture.shortcuts.setBinding('quickSwitchSessions',{key:' ',meta:true})`);
 await key('#editor',{});
 assert.equal(await js('fixture.quickSwitchOpen.value'),false,'Ctrl+Space does not activate a Meta+Space binding');
 await key('#editor',{ctrlKey:false,metaKey:true});
 await until('fixture.quickSwitchOpen.value','explicit Meta+Space binding opens');
 await key('.quick-search input',{ctrlKey:false,metaKey:true});
 await until('!fixture.quickSwitchOpen.value','explicit Meta+Space binding closes');
 for (const [status,label,kind] of [
  [{phase:'Compacting',running:true},'压缩中','compacting'],
  [{phase:'Ready',running:false},'排队','queued'],
  [{phase:'Running',running:true,pending_questions:[{id:'ask'}]},'待回复','waiting'],
  [{phase:'Suspended',running:false},'已停止','suspended'],
  [{phase:'Idle',running:false},'空闲','idle'],
 ]) {
  await js(`window.activeStatus=${JSON.stringify(status)};fixture.quickSwitchOpen.value=true`);
  await until(`document.querySelector('#quick-session-active .quick-kind')?.classList.contains('${kind}')`,'status '+kind);
  assert.equal(await js(`document.querySelector('#quick-session-active .quick-kind').getAttribute('aria-label')`),label);
  await js('fixture.quickSwitchOpen.value=false');
 }
 await js(`fixture.shortcuts.setBinding('quickSwitchSessions',null)`);
 await key('#editor',{});await f4('#editor');
 assert.equal(await js('fixture.quickSwitchOpen.value'),false,'disabled shortcut remains disabled');
 await js('window.longCatalog=true;fixture.quickSwitchOpen.value=true');
 await until('document.querySelectorAll(".quick-result").length===60','first page of a longer list');
 await js(`const box=document.querySelector('.quick-search input');
   for(let i=0;i<60;i++)box.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));`);
 await until('document.querySelectorAll(".quick-result").length===65','keyboard reaches next page');
 await js(`document.querySelector('.quick-search input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))`);
 await until('fixture.router.currentRoute.value.params.id==="60"', 'keyboard opens the sixty-first result');
 // Reproduce the screenshot with visit and update order deliberately opposing relevance.
 await js(`delete document.documentElement.dataset.theme;window.relevanceCatalog=true`);
 for(const id of ['rank-plain','rank-marked','rank-notes','rank-network']) {
  await js(`fixture.rememberSessionVisit(${JSON.stringify(id)})`);
  await until(`Date.now()>fixture.sessionVisits()[${JSON.stringify(id)}]`,'distinct visit timestamps');
 }
 await js('fixture.quickSwitchOpen.value=true');
 const rankedTitles='[...document.querySelectorAll(".quick-result strong")].map(el=>el.textContent)';
 await until(`${rankedTitles}.join('|')==='# Network|# AI 笔记|# AI|AI'`,'blank query keeps visits then updates');
 const search=value=>js(`{const el=document.querySelector('.quick-search input');el.value=${JSON.stringify(value)};
   el.dispatchEvent(new Event('input',{bubbles:true}))}`);
 await search('# AI');
 await until(`${rankedTitles}.join('|')==='# AI|# AI 笔记|# Network'`,'exact title, title coverage, provider fallback');
 await writeScreenshot(send,'ranking-hash-ai.png');
 for(const query of ['ai','AI']) {
  await search(query);
  await until(`${rankedTitles}.join('|')==='AI|# AI|# AI 笔记|# Network'`,'exact, proportion, then provider-only for '+query);
 }
 await search('ai');
 await writeScreenshot(send,'ranking-ai.png');
 await search('# AI');
 const selected='document.querySelector(".quick-search input").getAttribute("aria-activedescendant")';
 assert.equal(await js(selected),'quick-session-rank-marked','top result is keyboard-active');
 await js(`document.querySelector('.quick-search input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))`);
 await until('fixture.router.currentRoute.value.params.id==="rank-marked"','Enter opens the top-ranked result');
 console.log('Quick switch: shortcut, focus, visit and relevance ranking, full catalog, folder paths, compact layout, search, navigation, Escape passed');
});
