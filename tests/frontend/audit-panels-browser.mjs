import assert from 'node:assert/strict';
import { writeScreenshot } from '../artifacts.mjs';
import { browserFixture } from './browserFixture.mjs';

const html = String.raw`<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref,provide,KeepAlive} from 'vue';import {createRouter,createMemoryHistory,RouterView} from 'vue-router';import {TooltipProvider} from 'reka-ui';
import CachedPage from '/src/ui/components/CachedPage.vue';
import AccountView from '/src/features/account/AccountView.vue';
import SettingsView from '/src/features/settings/SettingsView.vue';import DataView from '/src/features/data/DataView.vue';
import {closeOverlayKey} from '/src/ui/composables/overlay.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';import {i18n} from '/src/core/i18n/index.ts';
import {useToasts} from '/src/ui/toast.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';import '/src/domain/settings/settings.css';
registerBrowserPlatform({namespace:'audit-panels',version:1});
const calls={};const errors=[],bytes={history:1024,attachments:1024,shell:1024,total:3072};
const skills=Array.from({length:10},(_,i)=>({name:'Skill '+i,description:'Searchable skill',category:i<6?'configuration':null,path:'skill-'+i,dir:'/skills/'+i,source:'wish',standing:'used',disabled:false}));
window.fetch=async(input,options={})=>{
 const path=new URL(String(input),location.href).pathname.replace(/^\/api\/v\d+\//,'/api/');let data={presets:[],providers:[],variables:[],installed:[]};
 if(path==='/api/providers')data={items:['healthy','limited','offline','unauthorized'].map(id=>({id,enabled:true,account_state:'test'}))};
 else if(path.endsWith('/account')){
   const id=path.split('/')[3]; calls[id]=(calls[id]||0)+1;
   if(id==='offline'&&calls[id]===1)return new Response('temporarily unavailable',{status:503});
   data={availability:'available',balances:[],warnings:id==='limited'?['fixture warning']:[],failure:id==='unauthorized'?{kind:'Unauthorized',message:'fixture error'}:null,protocol:'test',
     quotas:id==='limited'?[{id:'weekly',unit:'requests',used_percent:'92',limit:'100',remaining:'8',resets_at:'2030-01-02T12:34:00Z',parts:[{id:'search',used:'4'}]}]:[]};
 }
 else if(path==='/api/config')data={config:{skills:{dirs:['/shared/skills'],disabled:[]},defaults:{provider:'',tools:{skills:true,shell:true}},providers:{},accounts:{},proxy:{mode:'direct'},shell:{},search:{order:[],providers:{}}},revision:'1'};
 else if(path==='/api/skills')data={dir:'/skills',roots:[],skills,problems:[]};
 else if(path.startsWith('/api/skills/'))data={name:'Skill 0',dir:'/skills/0',body:'# Instructions\nSkill detail text',description:'Selected detail',files:[],more_files:0};
 else if(/^\/api\/sessions\/session-\d+$/.test(path))data={session:{id:path.split('/').pop(),revision:1},status:{config:{model:'fixture'},running:false,phase:'Idle'}};
 else if(path.endsWith('/events'))return new Response(new ReadableStream({}),{headers:{'content-type':'text/event-stream'}});
 else if(path.endsWith('/history')) {
   const q=new URL(String(input),location.href).searchParams;
   const msg=(n,role,text)=>({record:{sequence:n,recorded_at:n},content:{kind:'entry',value:{id:n,message:{[role]:{content:[{Text:{text}}]}}}}});
   if(q.has('after'))data={items:[],next:null};
   else if(q.has('before')){calls.older=(calls.older||0)+1;data={items:[msg(1,'User','First historical message')],next:null};}
   else data={items:[msg(3,'Assistant','**A formatted reply**\n\n[Local notes](/project/notes.txt)'+'\n\nAnother paragraph in the transcript.'.repeat(18)+' End of full reply.'),msg(2,'User','Preview without navigating')],next:{after_sequence:2}};
 }
 else if(path==='/api/storage/sessions')data={sessions:Array.from({length:105},(_,i)=>({id:'session-'+i,name:'Saved conversation '+i,model:'test',provider:'fixture',cwd:'/',tags:['设计','评审','数据库'],bytes:{...bytes,attachments:i===0?2200:1024,total:i===0?2300:bytes.total+i},created_at:i,updated_at:i,phase:'Idle',running:i===5,context_tokens:0,messages:{user:1,assistant:1,tool_calls:0}})),bytes};
 else if(path==='/api/storage')data={bytes:{session_data:2048,blobs:1024,executions:256,service_data:768,archives:512,total:4608},counts:{executions:1,blobs:1,image_jobs:0,context_generations:1},stream_samples:{count:0,limit:20000},leftover_usage:{calls:0,stream_samples:0}};
 else if(path==='/api/archives') {
   const next=new URL(String(input),location.href).searchParams.has('cursor');
   const id=next?'older':'newer';
   data={items:[{archive_id:id,name:id,kind:'session',archived_at:1,archive_bytes:256,original_bytes:300}],next:next?null:'next',total:2};
 }
 else if(path.startsWith('/api/archives/') && options.method==='DELETE') return new Response(null,{status:204});
 else if(path==='/api/storage/detail')data={session_data:[{kind:'history',bytes:2048}],service_data:[{kind:'sessions',bytes:768}]};
 else if(path==='/api/storage/prune'){const body=JSON.parse(options.body);calls[body.dry_run?'preview':'apply']=(calls[body.dry_run?'preview':'apply']??0)+1;data={messages:0,events:0,files:0,bytes:{history:0,files:0,total:0},stale_entries:1,unreadable_jobs:1,sessions:[{id:'session-104',bytes:{history:75,files:25,total:100}}],skipped:[]};if(body.dry_run&&calls.preview===1)data.bytes.total=100;}
 return new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/account',component:AccountView},{path:'/settings',component:SettingsView},{path:'/data',component:DataView}]});await router.push('/settings?section=skills');
const app=createApp({setup(){
 window.windowCloses=0;provide(closeOverlayKey,()=>{window.windowCloses++;return router.push('/data')});
 return()=>h(TooltipProvider,{},()=>h(RouterView,{},({Component,route})=>h(KeepAlive,{},()=>h(CachedPage,{key:route.path,route,view:Component}))));
}});app.config.errorHandler=e=>errors.push(String(e));app.use(router).mount('#app');window.fixture={router,errors,calls,i18n,toasts:useToasts()};
</script></body></html>`;

await browserFixture(html, async ({ js, send, until, click }) => {
  await send('Emulation.setDeviceMetricsOverride',{width:1100,height:800,deviceScaleFactor:1,mobile:false});
  if (!process.env.WISH_STORAGE_SCROLL_ONLY) {
  await until('!!document.querySelector(".skill-folders-open")','folder settings entry');
  await click('.skill-folders-open');
  await until('document.querySelector(".skill-path")?.textContent === "/skills"', 'default directory loaded');
  assert.equal(await js('document.querySelector(".skill-path-row:first-child button")'), null);
  assert.equal(await js('getComputedStyle(document.querySelector(".skill-path")).fontFamily'), await js('getComputedStyle(document.body).fontFamily'));
  assert.ok(await js('document.querySelector(".skill-path-heading .skill-path-add") && document.querySelector(".skill-path-row:nth-child(2) button").getAttribute("aria-label").includes("/shared/skills")'));
  await click('.settings-detail .settings-heading > button');
  await until('document.querySelectorAll(".settings-page-link").length===2','back to Skill settings');
  await js('document.querySelectorAll(".settings-page-link")[1].click()');
  await until('!!document.querySelector("input[aria-controls=skill-results]")','skill search loads');
  await until('!!document.querySelector(".skill-folder-row")','folder row rendered');
  const folder = '.skill-folder-row';
  assert.ok(await js(`document.querySelector('.settings-content > .skill-browser') && document.querySelectorAll('[role=dialog]').length === 1`),'catalog uses the existing settings pane');
  assert.ok(await js(`document.querySelector('.skill-folder-row').getBoundingClientRect().height >= 48`),'text rows have room to scan');
  assert.equal(await js(`document.querySelector('.folder-count [aria-hidden]').textContent.trim()`),'6');
  assert.ok(await js(`(()=>{const search=document.querySelector('.skill-search').getBoundingClientRect(), refresh=document.querySelector('.skill-browser-actions button').getBoundingClientRect();return Math.abs(search.y+search.height/2-refresh.y-refresh.height/2)<2 && refresh.left>=search.right})()`),'search and refresh share one toolbar');
  await writeScreenshot(send,'skill-catalog.png');
  await click(folder+' .skill-fold');
  await until('document.querySelector(".settings-detail .page-bar-title")?.textContent==="configuration"','enter folder');
  assert.equal(await js('document.querySelectorAll(".skill-browser .skill-open").length'),6);
  await click('.settings-detail .settings-heading > button');
  await until('!!document.querySelector(".skill-search")','return to catalog');
  await js(`(()=>{const input=document.querySelector('input[aria-controls=skill-results]');input.focus();input.value='Skill';input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await until('!!document.querySelector(".skill-result-open")','search results open');
  for (const [theme, canvas, popup] of [['light','rgb(246, 245, 242)','rgb(255, 255, 255)'],['dark','rgb(28, 28, 28)','rgb(42, 42, 42)']]) {
    await js(`document.documentElement.dataset.theme = "${theme}"`);
    assert.equal(await js('getComputedStyle(document.querySelector(".native-settings")).backgroundColor'),canvas);
    assert.equal(await js('getComputedStyle(document.querySelector(".skill-results")).backgroundColor'),popup);
    for (const role of ['--bg-control','--bg-hover','--bg-active','--line','--fg-muted']) {
      assert.ok(await js(`getComputedStyle(document.querySelector(".skill-result")).getPropertyValue("${role}") !== getComputedStyle(document.querySelector(".native-settings")).getPropertyValue("${role}")`),theme+' popup '+role);
    }
  }
  await click('.skill-result-open');
  await until('!!document.querySelector(".skill-view")','selected skill opens');
  await until('!document.querySelector(".skill-results")','search results close on navigation');
  assert.ok(await js(`(()=>{const r=document.querySelector('.skill-view').getBoundingClientRect();return !!document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('.settings-content')})()`),'detail is interactive inside the settings pane');

  await send('Emulation.setDeviceMetricsOverride',{width:320,height:660,deviceScaleFactor:1,mobile:true});
  await js('document.querySelector(".settings-detail .settings-heading > button").click()');
  await until('!document.querySelector(".skill-view")','close skill detail');
  await until('!!document.activeElement.closest(".skill-search")','detail returns focus to the retained search control');
  assert.equal(await js('document.querySelector(".skill-search input").value'),'Skill');
  assert.equal(await js('!!document.querySelector(".skill-results")'),false,'focus restoration does not reopen results');
  assert.ok(await js('!!document.querySelector(".settings-content > .skill-browser")'),'mobile Skill browser uses the secondary page');
  assert.ok(await js('document.querySelector(".skill-folder-row .skill-fold").getBoundingClientRect().height>=44'),'mobile folder touch target');
  await js('document.querySelector(".settings-detail .settings-heading > button").click()');
  await until('!document.querySelector(".skill-browser")','back to settings');
  }
  await js('fixture.router.push("/data")');
  try { await until('document.querySelectorAll(".data-row-select").length===40','storage rows load'); } catch(error) { console.log(await js('({errors:fixture.errors,text:document.body.innerText.slice(0,1600)})'));throw error; }
  await send('Emulation.setDeviceMetricsOverride',{width:1200,height:860,deviceScaleFactor:1,mobile:false});
  await until('!!document.querySelector(".overlay-window-scrim")','desktop storage window');
  assert.equal(await js('!!document.querySelector(".data-pagination")'),false);
  await js('document.querySelector(".page-select input").click()');
  const scrollEnd = () => js('document.querySelector(".more-rows").scrollIntoView({block:"center"})');
  await scrollEnd();
  await until('document.querySelectorAll(".data-row").length===80','first additional batch');
  assert.equal(await js('document.querySelectorAll(".data-row.chosen").length'),40);
  await scrollEnd();
  await until('document.querySelectorAll(".data-row").length===105 && !document.querySelector(".more-rows")','last batch without duplication');
  await js('document.querySelector(".data-selection .icon-only").click();const field=document.querySelector(".data-search input");field.value="conversation 104";field.dispatchEvent(new Event("input",{bubbles:true}));');
  await until('document.querySelectorAll(".data-row").length===1','search covers the entire result set');
  await js('document.querySelector(".data-search input").value="";document.querySelector(".data-search input").dispatchEvent(new Event("input",{bubbles:true}));document.querySelector(".overlay-window-page").scrollTop=0');
  await until('document.querySelectorAll(".data-row").length===40','reset starts a fresh window');
  if (process.env.WISH_STORAGE_SCROLL_ONLY) {
    await writeScreenshot(send,'storage-scroll-desktop.png');
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await until('!document.querySelector(".overlay-window-scrim")','mobile list');
    await js('document.querySelector(".data-toolbar").scrollIntoView({block:"start"})');
    assert.ok(await js('document.querySelector(".overlay-window-page").scrollWidth<=innerWidth'));
    await writeScreenshot(send,'storage-scroll-mobile.png');
    await scrollEnd(); await until('document.querySelectorAll(".data-row").length===80','mobile auto append');
    await js('document.querySelector(".storage-parts > li:last-child > button").click()');
    await until('!!document.querySelector(".archives ul")','archives list');
    await js('document.querySelector(".archives ul").scrollIntoView({block:"end"})');
    await until('document.querySelectorAll(".archives li").length===2','automatic archive cursor');
    console.log('Storage: desktop and mobile auto append, full search, selection isolation, archive cursor passed');
    return;
  }
  async function openPreview() {
    await js('document.querySelector(".data-row-menu button").scrollIntoView({block:"center"})');
    await click('.data-row-menu button');
    const action = '[...document.querySelectorAll("[role=menuitem]")].find(e=>/预览会话|Preview session/.test(e.textContent))';
    await until(`!!(${action})`,'preview is a menu action');
    await js(`(${action}).click()`);
    await until('document.querySelector(".session-transcript-preview .chatlog .entry.assistant .markdown strong")?.textContent === "A formatted reply"','preview renders the transcript with Markdown');
    assert.ok(await js('document.querySelector(".session-transcript-preview .chatlog .markdown").textContent.includes("Local notes") && document.querySelector(".session-transcript-preview .chatlog .markdown").textContent.includes("End of full reply.")'),'preview keeps the full reply and file reference label');
    assert.equal(await js('[...document.querySelectorAll(".session-transcript-preview .chatlog .entry.user .bubble")].map(e=>e.textContent.trim()).find(s=>s==="Preview without navigating")'),'Preview without navigating');
    assert.equal(await js('fixture.router.currentRoute.value.path'),'/data');
  }
  async function closePreview() {
    await js('document.querySelector(".session-transcript-preview button:is([aria-label=关闭],[aria-label=Close])").click()');
    await until('!document.querySelector(".session-transcript-preview")','preview closes');
  }
  const previousCloses=await js('window.windowCloses');
  for (const method of ['outside','escape','select']) {
    await click('.data-order');
    await until('!!document.querySelector("[role=menu][data-state=open]")','sort menu opens');
    if (method==='outside') {
      await send('Input.dispatchMouseEvent',{type:'mousePressed',x:8,y:8,button:'left',clickCount:1});
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:8,y:8,button:'left',clickCount:1});
    } else if (method==='escape') {
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    } else await click('[role=menuitem]');
    await until('!document.querySelector("[role=menu]")','menu closes via '+method);
    assert.equal(await js('window.windowCloses'),previousCloses,'sort menu dismissal keeps storage open via '+method);
  }
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:8,y:8,button:'left',clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:8,y:8,button:'left',clickCount:1});
  assert.equal(await js('window.windowCloses'),previousCloses+1,'second outside click dismisses only the window');
  await writeScreenshot(send,'storage-workbench-desktop.png');
  await openPreview();
  await until(`(()=>{const modal=document.querySelector('.session-transcript-preview'),box=modal.getBoundingClientRect();return !modal.classList.contains('modal-sheet') && box.width<innerWidth*0.7 && Math.abs(box.left+box.width/2-innerWidth/2)<1 && Math.abs(box.top+box.height/2-innerHeight/2)<1})()`,'desktop preview is a compact centered dialog');
  assert.equal(await js('getComputedStyle(document.querySelector(".session-transcript-preview")).borderTopWidth'),'0px');
  assert.ok(await js('(()=>{const log=document.querySelector(".session-transcript-preview .chatlog");return log.scrollHeight>log.clientHeight})()'),'the transcript is its own scroll viewport');
  await writeScreenshot(send,'storage-preview-desktop.png');
  assert.equal(await js('!!document.querySelector(".session-transcript-preview :is(.composer,.sidebar,.modal-head)")'),false);
  await js('(()=>{const log=document.querySelector(".session-transcript-preview .chatlog");log.dispatchEvent(new WheelEvent("wheel",{bubbles:true,deltaY:-800}));log.scrollTop=0;log.dispatchEvent(new Event("scroll"));})()');
  await until('fixture.calls.older>0 && document.querySelector(".session-transcript-preview .chatlog").textContent.includes("First historical message")','reading upward fetches earlier history');
  await closePreview();
  assert.equal(await js('window.windowCloses'),previousCloses+1,'closing desktop preview keeps the storage window');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await until('!document.querySelector(".overlay-window-scrim")','mobile storage page');
  await writeScreenshot(send,'storage-workbench-mobile.png');
  assert.equal(await js('document.querySelectorAll(".storage-card .storage-part").length'),6);
  assert.equal(await js('document.querySelector(".storage-parts > li:nth-child(4) .storage-part-text").textContent'),'会话工作区');
  for (const [position,label] of [[1,'历史记录'],[5,'会话列表']]) {
    const selector = '.storage-parts > li:nth-child(' + position + ') > button';
    await click(selector);
    await until(`document.querySelector(".storage-kind-name")?.textContent === ${JSON.stringify(label)}`, 'storage database detail ' + position);
    await click(selector);
  }
  assert.match(await js('document.querySelector(".data-title").textContent'), /104/);
  assert.equal(await js('document.querySelectorAll(".data-toolbar .choice-capsule").length'),0);
  await until('document.querySelector(".cleanup-box").textContent.includes("100 B")','global recovery estimate');
  await js('document.querySelector(".data-row-select input").click()');
  await until('document.querySelector(".reclaim-value").textContent.includes("100 B")','selected history uses real dry-run bytes');
  assert.ok(await js(`(()=>{const mark=document.querySelector('.reclaim-mark').getBoundingClientRect(),archive=document.querySelector('.storage-bar > span').getBoundingClientRect();return mark.right<=archive.left})()`),'reclaim indicator stays clear of archived storage');
  await js('document.querySelector(".data-row-menu button").scrollIntoView({block:"center"})');
  const listScroll = await js('document.querySelector(".overlay-window-page").scrollTop');
  await openPreview();
  await until(`(()=>{const sheet=document.querySelector('.session-transcript-preview.modal-sheet');return sheet && Math.abs(sheet.getBoundingClientRect().bottom-innerHeight)<1})()`,'mobile preview opens as a bottom sheet');
  await writeScreenshot(send,'storage-preview-mobile.png');
  await closePreview();
  assert.equal(await js('document.querySelectorAll(".data-row.chosen").length'),1,'preview keeps the selection');
  assert.equal(await js('document.querySelector(".overlay-window-page").scrollTop'),listScroll,'preview keeps the list position');
  assert.equal(await js('fixture.calls.preview'),1,'selection uses the existing estimate');
  assert.equal(await js('fixture.calls.apply'),undefined,'viewing and selecting never apply cleanup');
  await js('document.querySelector(".storage-parts > li:last-child > button").click()');
  await until('!!document.querySelector(".archives li")','archive storage segment opens the catalog');
  assert.equal(await js('!!document.querySelector(".reclaim-value, .reclaim-mark")'),false,'active selection estimate is hidden for archives');
  assert.equal(await js('document.querySelector(".storage-parts > li:last-child > button").getAttribute("aria-pressed")'),'true');
  await js('document.querySelector(".archives ul").scrollIntoView({block:"end"})');
  await until('document.querySelectorAll(".archives li").length===2','load another archive page');
  await js('document.querySelector(".archives li:first-child button:last-child").click()');
  await until('!!document.querySelector(".modal-actions .btn.danger:not(:disabled)")','archive deletion confirmation');
  await js('document.querySelector(".modal-actions .btn.danger").click()');
  await until('!document.querySelector(".modal-card") && document.querySelector(".archives li strong")?.textContent==="older"','archived page stays visible after deletion and disk usage refresh');
  await js('document.querySelector(".storage-parts > li:nth-child(2) button").click()');
  await until('document.querySelectorAll(".data-row.chosen").length===1','returning to sessions keeps the selected row');
  await js('document.querySelector(".data-selection .icon-only").click();document.querySelector(".storage-parts > li:nth-child(2) button").click()');
  await until('document.querySelector(".data-title button").textContent.trim()==="Saved conversation 0"','resource category ranks sessions by attachment size');
  await js('document.querySelector(".page-select input").click()');
  await until('document.querySelectorAll(".data-row.chosen").length===40','select displayed sessions only');
  await js('document.querySelector(".data-selection .btn.ghost:not(.icon-only)").click()');
  assert.match(await js('document.querySelector(".data-selection").textContent'),/105/);
  await js('document.querySelector(".data-selection .icon-only").click()');
  await js('document.querySelector(".data-row-select").click();document.querySelectorAll(".data-row-select input")[3].dispatchEvent(new MouseEvent("click",{bubbles:true,shiftKey:true}))');
  await until('document.querySelectorAll(".data-row.chosen").length===4','shift selects range in display order');
  await js('document.querySelector(".data-selection .icon-only").click()');
  await js('document.querySelector(".data-row-select").scrollIntoView({block:"center"})');
  await click('.data-row-select');
  await until('!!document.querySelector(".data-selection")','batch toolbar opens');
  for (const width of [320,390]) for (const locale of ['zh','en']) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:660,deviceScaleFactor:1,mobile:true});
    await js(`fixture.i18n.locale.value=${JSON.stringify(locale)};document.documentElement.style.setProperty('--text-size','1.2')`);
    await until(`(()=>{const room=document.querySelector('.data-bar-room'),bar=document.querySelector('.data-selection');return room.getBoundingClientRect().height>=bar.getBoundingClientRect().height+parseFloat(getComputedStyle(bar).bottom)-1})()`,'space follows wrapped toolbar height');
    // Let ResizeObserver publish the reserved space for this viewport and locale before scrolling.
    await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))');
    await js('(()=>{const scroller=document.querySelector(".overlay-window-page");scroller.scrollTop=scroller.scrollHeight})()');
    assert.ok(await js('document.querySelector(".data-row:last-child").getBoundingClientRect().bottom<=document.querySelector(".data-selection").getBoundingClientRect().top+1'),'last row stays above the toolbar at the bottom of the list');
  }
  await js('fixture.i18n.locale.value="zh";document.querySelector(".data-clear").click()');
  await until('!!document.querySelector(".prune-note[role=status]")','data cleanup explains unreadable generation records');
  assert.ok(await js('document.querySelector(".prune-note[role=status]").textContent.includes("已保留")'));
  assert.equal(await js('document.querySelector(".modal-actions .btn.danger").disabled'),false,'metadata-only cleanup is actionable');
  await click('.modal-actions .btn.danger');
  await until('fixture.toasts.value.some(item=>item.text.includes("1 条失效记录")&&item.text.includes("已保留"))','completion reports metadata removed and files retained');
  await js('fixture.router.push("/account")');
  await until('document.querySelectorAll(".account-card").length===4 && !!document.querySelector(".account-problem button")','account issues visible');
  assert.deepEqual(await js('[...document.querySelectorAll(".account-card-title strong")].map(el=>el.textContent)'),['healthy','limited','offline','unauthorized']);
  assert.match(await js('document.querySelector(".quota-parts").textContent'),/4/);
  assert.equal(await js('document.querySelector(".account-warnings").textContent'),'fixture warning');
  assert.ok(await js('document.querySelector(".quota-note time").dateTime.includes("2030-01-02")'));
  assert.equal(await js('document.querySelector(".account-problem a").getAttribute("href").endsWith("/settings?section=accounts")'),true);
  await js('document.querySelector(".account-summary button").click()');
  assert.equal(await js('document.activeElement.classList.contains("account-card")'),true);
  await js('document.querySelector(".account-problem button").click()');
  await until('!document.querySelectorAll(".account-card")[2].querySelector(".account-problem")','single provider retry recovers');
  assert.deepEqual(await js('[fixture.calls.healthy,fixture.calls.limited,fixture.calls.offline,fixture.calls.unauthorized]'),[1,1,2,1]);
  assert.deepEqual(await js('fixture.errors'),[]);
  console.log('Skills navigation, storage selection across pages, compact toolbar and account warnings and per-provider retry passed');
});
