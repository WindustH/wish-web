import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

// Request substitute for the Restore v1 wire contract; no Core service is started.
const html = String.raw`<!doctype html><div id="app"></div><script type="module">
import {createApp,h,KeepAlive,provide} from 'vue';
import {createRouter,createMemoryHistory,RouterView} from 'vue-router';
import {TooltipProvider} from 'reka-ui';
import DataView from '/src/features/data/DataView.vue';
import CachedPage from '/src/ui/components/CachedPage.vue';
import {closeOverlayKey} from '/src/ui/composables/overlay.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {bus} from '/src/core/bus.ts';
import {sessions} from '/src/core/state/sessionsSlice.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
registerBrowserPlatform({namespace:'archive-restore-v1',version:1});
const row=(id,kind,restore={can_preview:true,reason_code:null})=>({archive_id:id,name:id,kind,restore,archive_bytes:512,original_bytes:768,archived_at:1});
let rows=[row('Solo','session'),row('Group','session_group'),row('Folder','folder'),row('Conflict','session'),row('Stale','session'),row('Cross','session'),row('BadFalse','session'),row('BadTrue','session'),row('Busy','session'),row('BusyWrongStatus','session'),row('Interrupted','session'),
 row('History','history_prune'),row('Library','library_cleanup'),row('Usage','usage_prune'),row('Future','future'),row('Legacy','session',{can_preview:false,reason_code:'archive.restore_not_supported'})];
delete rows.find(row=>row.name==='Legacy').restore;
const calls=[], refreshes=[], mounts={list:0}, receipts=window===window.parent?{}:window.parent.fixture.receipts;
let token=0;
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/data',name:'data',component:DataView},
 {path:'/s/:id',name:'chat',component:{render:()=>null}},{path:'/sessions',name:'sessions',component:{render:()=>null}},
 {path:'/sessions/all',name:'all-sessions',component:{render:()=>null}}]});
const json=(body,status=200)=>Response.json(body,{status});
const error=(code,status)=>json({error:{code,message:'RAW PRIVATE DIAGNOSTIC',details:null}},status);
const info=id=>({kind:id==='Folder'?'folder':id==='Group'?'session_group':'session',root:{kind:id==='Folder'?'folder':'session',id:'restored-'+id},
 session_count:id==='Folder'?2:id==='Group'?3:1,folder_count:id==='Folder'?2:0,
 warnings:id==='Folder'?[{code:'archive.parent_folder_missing',count:1},{code:'archive.provider_unavailable',count:2},{code:'SECRET_FUTURE_WARNING',count:4}]:[]});
const identity=(request_id,archive_id)=>({request_id,archive_id});
const committed=(key,id,cleanup='complete')=>({...identity(key,id),state:'restored',cleanup,result:info(id),error:null});
const drop=id=>{rows=rows.filter(row=>row.archive_id!==id)};
let release;
let allowStale=false, submittedBusy=false;
const fixture=window.fixture={calls,refreshes,router,mounts,receipts,folder:()=>sessions.folder.value,
 succeed(key,id){receipts[key]=committed(key,id,'pending');drop(id)}, drop,
 fail(key,id){receipts[key]={...identity(key,id),state:'failed',cleanup:null,result:null,error:{code:'archive.restore_conflict',message:'RAW PRIVATE DIAGNOSTIC',details:null}}},
 release:()=>release(),snapshot:()=>bus.emit('sync.snapshot')};
bus.on('list.changed',()=>mounts.list++);
window.fetch=async(input,options={})=>{
 const u=new URL(String(input),location.href), path=u.pathname, method=options.method||'GET';
 if(path==='/api/archives') {refreshes.push('archives');return json({items:rows,next:null,total:rows.length})}
 if(path==='/api/storage/sessions'){refreshes.push('active');return json({sessions:[],bytes:{total:0}})}
 if(path==='/api/storage'){refreshes.push('storage');return json({bytes:{total:4096,archives:2048},counts:{},stream_samples:{count:0,limit:0},leftover_usage:{calls:0,stream_samples:0}})}
 if(path==='/api/folders')return json([{id:'restored-Folder',name:'Folder',parent:null}]);
 if(path==='/api/conversations')return json({items:[],next:null});
 const get=path.match(/^\/api\/archive-restores\/([^/]+)$/);
 if(get){calls.push({method,path});return receipts[get[1]]?json(receipts[get[1]]):error('request.not_found',404)}
 const match=path.match(/^\/api\/archives\/([^/]+)\/(restore-preview|restore)$/);
 if(match){
   const [,id,op]=match;const body=options.body?JSON.parse(options.body):null;calls.push({method,path,body});
   if(method==='GET'&&op==='restore-preview'){
     if(id==='Conflict')return error('archive.restore_conflict',409);
     const result=info(id);
     if(id==='BadFalse')result.warnings=[{code:'archive.parent_folder_missing',count:2}];
     return json({...result,archive_id:id,preview_token:'token-'+(++token),requires_top_level_confirmation:id==='Folder'||id==='BadTrue'});
   }
   if(method==='POST'&&op==='restore'){
     const key=body.request_id;
     if(id==='Busy'&&!submittedBusy){submittedBusy=true;return error('archive.restore_busy',409)}
     if(id==='BusyWrongStatus')return error('archive.restore_busy',429);
     if(id==='Interrupted'){
       receipts[key]={...identity(key,id),state:'failed',cleanup:null,result:null,error:{code:'archive.restore_interrupted',message:'RAW PRIVATE DIAGNOSTIC',details:null}};
       return json({...identity(key,id),state:'in_progress',cleanup:null,result:null,error:null},202);
     }
     if(id==='Stale'&&!allowStale){allowStale=true;return error('archive.restore_preview_stale',409)}
     if(id==='Solo') {await new Promise(resolve=>release=resolve);drop(id);return json(committed(key,id,'pending'))}
     if(id==='Group'||id==='Cross')throw new TypeError('Loopback simulated disconnected transport');
     if(id==='Stale') {receipts[key]={...identity(key,id),state:'in_progress',cleanup:null,result:null,error:null};return json(receipts[key],202)}
     drop(id);return json(committed(key,id));
   }
 }
 if(method==='DELETE')calls.push({method,path});
 return error('request.not_found',404);
};
await router.push('/data');
const app=createApp({setup(){provide(closeOverlayKey,()=>router.push('/sessions'));return()=>h(TooltipProvider,{},()=>h(RouterView,{},({Component,route})=>h(KeepAlive,{},()=>h(CachedPage,{key:route.path,route,view:Component}))));}});
app.use(router).mount('#app');
</script>`;

await browserFixture(html, async ({ js, until, send }) => {
  const archiveTab = 'document.querySelector(".storage-parts > li:last-child > button")';
  const modal = '.archive-restore-dialog';
  const action = `${modal} .modal-actions .primary`;
  const byName = (name) => `.archives button[aria-label="还原归档 ${name}"]`;
  const click = (selector) => js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const button = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
  const opened = async (name) => {
    await click(byName(name));
    await until(`${button(modal)}?.textContent.includes(${JSON.stringify(name)})`, `preview for ${name}`);
  };
  const close = async () => {
    await click(`${modal} .modal-actions .ghost`);
    await until(`!${button(modal)}`, 'dialog closed');
  };
  const posts = () => js('fixture.calls.filter(c=>c.method==="POST")');
  await until(`!!${archiveTab}`, 'storage ready');
  await js(`${archiveTab}.click()`);
  await until('document.querySelectorAll(".archives li").length===16', 'archive catalog ready');
  assert.equal(
    await js('document.querySelectorAll(".archive-restore").length'),
    11,
    'only supported full kinds get the action',
  );
  for (const name of ['History', 'Library', 'Usage', 'Future', 'Legacy'])
    assert.equal(await js(`!!${button(byName(name))}`), false, name);

  await opened('Folder');
  await until(`!!${button(`${modal} input[type=checkbox]`)}`, 'missing external folder preflight');
  assert.match(await js(`${button(modal)}.textContent`), /服务器会自动删除这份归档/);
  assert.match(await js(`${button(modal)}.textContent`), /有 1 项的原上级文件夹已不存在/);
  assert.match(await js(`${button(modal)}.textContent`), /有 4 项其他还原提示/);
  assert.doesNotMatch(await js(`${button(modal)}.textContent`), /SECRET_FUTURE_WARNING/);
  assert.equal(await js(`${button(action)}.disabled`), true, 'explicit confirmation is required');
  await close();
  assert.deepEqual(await posts(), [], 'closing a preview never submits');
  assert.equal(await js(`!!${button(byName('Folder'))}`), true);

  await opened('Conflict');
  await until(`${button(modal)}.textContent.includes('还原目标已被占用')`, 'typed preview conflict');
  assert.doesNotMatch(await js(`${button(modal)}.textContent`), /RAW PRIVATE DIAGNOSTIC/);
  assert.deepEqual(await posts(), []);
  await close();

  for (const name of ['BadFalse', 'BadTrue']) {
    await opened(name);
    await until(
      `${button(modal)}.textContent.includes('无法还原此归档')`,
      `inconsistent confirmation for ${name} is blocked`,
    );
    assert.equal(await js(`!!${button(action)}`), false, 'no submit action for contradictory preview');
    await close();
  }
  assert.deepEqual(await posts(), [], 'neither malformed preview results in a POST');

  // Two live same-origin pages mount before either request. Local storage is shared,
  // but each request's HTTP scenario is controlled by that page's substitute.
  await js(`{const second=document.createElement('iframe');second.id='restore-peer';second.src='/__review';
    second.style='position:fixed;top:0;left:0;width:1100px;height:800px;z-index:-1';document.body.append(second)}`);
  const peer = 'document.querySelector("#restore-peer").contentWindow';
  const peerDoc = `${peer}.document`;
  await until(`!!${peerDoc}.querySelector('.storage-parts > li:last-child > button')`, 'second page ready');
  await js(`${peerDoc}.querySelector('.storage-parts > li:last-child > button').click()`);
  await until(
    `!!${peerDoc}.querySelector(${JSON.stringify(byName('Cross'))})`,
    'second page mounted an empty ledger',
  );

  await opened('Solo');
  await until(`${button(action)} && !${button(action)}.disabled`, 'solo preview ready');
  const previous = await js('fixture.refreshes.length');
  await js(`{const primary=${button(action)};primary.click();primary.click()}`);
  await until('fixture.calls.filter(c=>c.method==="POST").length===1', 'only one POST');
  assert.equal(await js(`!!${button(byName('Solo'))}`), true, 'do not remove optimistically');
  assert.equal(await js(`document.querySelector('button[aria-label="删除归档 Solo"]').disabled`), true);
  await js(`${peerDoc}.querySelector(${JSON.stringify(byName('Cross'))}).click()`);
  const peerAction = `${peerDoc}.querySelector(${JSON.stringify(action)})`;
  await until(`${peerAction} && !${peerAction}.disabled`, 'independent preview in second page');
  await js(`${peerAction}.click()`);
  await until(
    `${peerDoc}.querySelector(${JSON.stringify(modal)})?.textContent.includes('目前无法确认')`,
    'second request has an unknown result',
  );
  const peerRequest = await js(`${peer}.fixture.calls.find(c=>c.method==='POST').body.request_id`);
  await js('fixture.release()');
  await until(
    'document.querySelector(".restore-status")?.textContent.includes("已还原") && !document.querySelector(".archive-restore-dialog")',
    'success even when physical cleanup is pending',
  );
  assert.equal(await js(`!!${button(byName('Solo'))}`), false);
  assert.deepEqual(await js(`Array.from(new Set(fixture.refreshes.slice(${previous}))).sort()`), [
    'active',
    'archives',
    'storage',
  ]);
  assert.equal(await js('fixture.mounts.list'), 1);
  assert.equal(await js('fixture.router.currentRoute.value.name'), 'data', 'success does not navigate');
  assert.equal((await posts())[0].body.confirm_top_level, false);

  await until(
    `fixture.calls.some(c=>c.method==='GET' && c.path.endsWith(${JSON.stringify(peerRequest)}))`,
    'first page merges the second page’s stored request after an archives event',
  );
  await js("document.querySelector('#restore-peer').src='/__review?after=settlement'");
  await until(
    `${peer}.location.search==='?after=settlement' && !!${peerDoc}.querySelector('.storage-parts > li:last-child > button')`,
    'reload second page after first completion',
  );
  await js(`${peerDoc}.querySelector('.storage-parts > li:last-child > button').click()`);
  await until(
    `${peer}.fixture.calls.some(c=>c.method==='GET' && c.path.endsWith(${JSON.stringify(peerRequest)}))`,
    'first success cannot erase another page’s receipt',
  );
  assert.equal(
    await js(`${peer}.fixture.calls.some(c=>c.method==='POST')`),
    false,
    'resumed page does not replay',
  );
  await js(`${peer}.fixture.succeed(${JSON.stringify(peerRequest)},'Cross');${peer}.fixture.snapshot()`);
  await until(
    `${peerDoc}.querySelector('.restore-status')?.textContent.includes('已还原')`,
    'second result verified independently',
  );
  await js("document.querySelector('#restore-peer').remove()");
  await js('fixture.snapshot()');
  await until(
    'document.querySelector(".restore-status")?.textContent.includes("Cross")',
    'first page independently reconciles after reconnect',
  );

  await opened('Folder');
  await until(`!!${button(`${modal} input[type=checkbox]`)}`, 'reload top-level preview');
  await until(
    `Number(getComputedStyle(${button(modal)}).opacity) >= 0.99`,
    'restore dialog has finished opening',
  );
  await writeScreenshot(send, 'restore-folder-confirmation.png');
  await click(`${modal} input[type=checkbox]`);
  await click(action);
  await until(
    `!${button(modal)} && document.querySelector('.restore-status')?.textContent.includes('Folder')`,
    'folder restored',
  );
  assert.equal((await posts())[1].body.confirm_top_level, true);
  await click('.restore-status button');
  await until(
    'fixture.router.currentRoute.value.name==="sessions" && fixture.folder()==="restored-Folder"',
    'explicit View opens the receipt folder',
  );
  await js('fixture.router.push("/data")');
  await until(`!!${button(byName('Group'))}`, 'return to archives');

  await opened('Group');
  await until(`${button(action)} && !${button(action)}.disabled`, 'group preview ready');
  await click(action);
  await until(
    `${button(modal)}.textContent.includes('尚未确认还原结果')`,
    'network failure offers a status read',
  );
  const lost = (await posts())[2];
  assert.match(lost.body.request_id, /^[\da-f-]{36}$/);
  await click(action);
  await until(`${button(modal)}.textContent.includes('目前无法确认')`, 'receipt 404 is not success');
  assert.equal((await posts()).length, 3, 'missing receipt does not release or replay the lost submission');
  assert.match(await js(`${button(action)}.textContent`), /查询还原结果/);
  await close();
  await js('fixture.drop("Group");document.querySelector(".storage-parts > li:nth-child(2) button").click()');
  await until('!document.querySelector(".archives")', 'leave archive view and unmount the ledger UI');
  await js(`${archiveTab}.click()`);
  await until(`!!${button(byName('Stale'))}`, 'new archive catalog loaded');
  assert.equal(
    await js(`!!${button(byName('Group'))}`),
    false,
    'receipt control does not depend on archive row',
  );
  await until(
    'document.querySelector(".restore-status")?.textContent.includes("Group")',
    'stored receipt reference survives remount',
  );
  await js(`fixture.succeed(${JSON.stringify(lost.body.request_id)},"Group")`);
  await js('fixture.snapshot()');
  await until(
    'document.querySelector(".restore-status")?.textContent.includes("已还原") && document.querySelector(".restore-status").textContent.includes("Group")',
    'matching successful receipt reconciles after reconnect',
  );
  assert.equal((await posts()).length, 3, 'no POST replay after lost response');
  await click('.restore-status button');
  await until(
    'fixture.router.currentRoute.value.params.id==="restored-Group"',
    'opens exact root from receipt',
  );
  await js('fixture.router.push("/data")');
  await until(`!!${button(byName('Stale'))}`, 'stale fixture available');

  await opened('Stale');
  await until(`${button(action)} && !${button(action)}.disabled`, 'stale initial preview ready');
  await click(action);
  await until(`${button(modal)}.textContent.includes('还原条件已变化')`, 'commit stale requires new preview');
  await js(
    `Array.from(${button(modal)}.querySelectorAll('button')).find(b=>b.textContent.trim()==='重新预览').click()`,
  );
  await until(`${button(action)} && !${button(action)}.disabled`, 'fresh preview without any POST');
  assert.equal((await posts()).length, 4);
  await click(action);
  await until(`${button(modal)}.textContent.includes('服务器正在还原')`, '202 offers receipt query');
  const final = (await posts())[4];
  assert.notEqual(final.body.preview_token, (await posts())[3].body.preview_token);
  assert.notEqual(final.body.request_id, (await posts())[3].body.request_id);
  await js(`fixture.fail(${JSON.stringify(final.body.request_id)},"Stale")`);
  await click(action);
  await until(
    `${button(modal)}.textContent.includes('还原目标已被占用')`,
    'failed receipt shows known rejection',
  );
  await close();
  assert.equal(await js(`!!${button(byName('Stale'))}`), true, 'terminal failure keeps archive');
  const count = (await posts()).length;
  const storageKey = (key) => `Object.keys(localStorage).some(k=>k.endsWith(${JSON.stringify(':' + key)}))`;
  const reload = () =>
    js(
      `Array.from(${button(modal)}.querySelectorAll('button')).find(b=>b.textContent.trim()==='重新预览').click()`,
    );
  await opened('BusyWrongStatus');
  await until(`${button(action)} && !${button(action)}.disabled`, 'ambiguous capacity preview ready');
  await click(action);
  await until(
    `${button(modal)}.textContent.includes('尚未确认还原结果')`,
    'same code with unexpected HTTP status is ambiguous',
  );
  const ambiguous = (await posts()).at(-1).body.request_id;
  await click(action);
  await until(
    `${button(modal)}.textContent.includes('目前无法确认')`,
    'ambiguous 404 is not permission to retry',
  );
  assert.ok(await js(storageKey(ambiguous)));
  await close();

  await opened('Busy');
  await until(`${button(action)} && !${button(action)}.disabled`, 'capacity preview ready');
  await click(action);
  await until(
    `${button(modal)}.textContent.includes('未受理本次还原')`,
    '409 busy rejects only the new request',
  );
  const rejected = (await posts()).at(-1).body.request_id;
  assert.equal(await js(storageKey(rejected)), false);
  assert.equal(await js(storageKey(ambiguous)), true, 'another unresolved request is not released');
  assert.equal(await js(`!!${button(byName('Busy'))}`), true, 'archive stays available');
  await reload();
  await until(`${button(action)} && !${button(action)}.disabled`, 'busy archive can be previewed again');
  assert.equal((await posts()).length, count + 2, 'preview never retries a busy POST');
  await click(action);
  await until(
    `!${button(modal)} && document.querySelector('.restore-status')?.textContent.includes('Busy')`,
    'manual retry succeeds',
  );
  assert.notEqual((await posts()).at(-1).body.request_id, rejected);
  await js('fixture.snapshot()');
  assert.equal(
    await js(`fixture.calls.some(c=>c.method==='GET' && c.path.endsWith(${JSON.stringify(rejected)}))`),
    false,
  );
  assert.ok(await js(storageKey(ambiguous)), 'another 404 stays unresolved after reconnect');

  await opened('Interrupted');
  await until(`${button(action)} && !${button(action)}.disabled`, 'interruption fixture preview ready');
  await click(action);
  await until(`${button(modal)}.textContent.includes('服务器正在还原')`, 'accepted restore has a receipt');
  const interrupted = (await posts()).at(-1).body.request_id;
  assert.ok(await js(storageKey(interrupted)));
  await click(action);
  await until(
    `${button(modal)}.textContent.includes('还原在生效前已中断')`,
    'terminal interrupted receipt permits retry',
  );
  assert.equal(await js(storageKey(interrupted)), false);
  assert.ok(await js(storageKey(ambiguous)));
  assert.doesNotMatch(await js(`${button(modal)}.textContent`), /RAW PRIVATE DIAGNOSTIC/);
  assert.equal((await posts()).length, count + 4, 'receipt status reads never resubmit');
  await close();
  assert.equal(
    await js('fixture.calls.some(c=>c.method==="DELETE")'),
    false,
    'Web never deletes an archive as part of restore',
  );
  console.log(
    'Archive restore (mocked v1): eligibility, previews, explicit fallback, consume only on confirmation, durable receipt and failure paths passed',
  );
});
