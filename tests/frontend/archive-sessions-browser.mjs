import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

const html = String.raw`<!doctype html><html><body><div id="app"></div><script type="module">
import { createApp, h, ref } from 'vue';
import { createRouter, createMemoryHistory } from 'vue-router';
import { TooltipProvider } from 'reka-ui';
import Package from '/src/features/sessions/ArchiveSessionsDialog.vue';
import Export from '/src/features/sessions/ExportSessionsDialog.vue';
import {sessionPackageActions,archiveRequest,exportRequest,confirmArchive,exportSessions} from '/src/features/sessions/sessionPackages.ts';
import Prune from '/src/features/sessions/PruneDialog.vue';
import Archives from '/src/features/data/ArchivesList.vue';
import UsageRecords from '/src/features/data/UsageRecords.vue';
import { dismissAllToasts, useToasts } from '/src/ui/toast.ts';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import { setBaseUrl } from '/src/core/api/client.ts';
registerBrowserPlatform({namespace:'archive-fixture',version:1});
setBaseUrl('/api');
const view = ref('actions');
const targets = [{id:'idle',name:'Idle session',running:false},{id:'busy',name:'Busy session',running:true}];
const requests = [], downloads = [];
const toasts = useToasts();
const test = { archived:[], failArchives:false, failExport:false, holdPrune:false, aborted:false };
const oldFetch = window.fetch;
window.fetch = async (url, options) => {
  const u = new URL(url, location.href);
  if (!u.pathname.startsWith('/api/')) return oldFetch(url, options);
  const body = options?.body ? JSON.parse(options.body) : {};
  requests.push({path:u.pathname, method:options?.method, body, q:u.searchParams.get('q'), cursor:u.searchParams.get('cursor')});
  if(options?.method==='DELETE') {
    await new Promise(resolve=>test.finishRemoval=resolve);
    return test.failRemoval?Response.json({title:'Delete rejected'},{status:503}):new Response(null,{status:204});
  }
  let result = {};
  if (u.pathname.endsWith('/archive')) {
    if (test.failArchives || u.pathname.includes('/failed/')) return Response.json({title:'Archive rejected'},{status:409});
    result = {archive_bytes:99};
  }
  if (u.pathname.endsWith('/export') && test.failExport) return Response.json({title:'Export rejected'},{status:409});
  if(u.pathname.endsWith('/export')) result = {export_id:'ticket',filename:'session-idle.zip',bytes:100,download_url:'/api/exports/ticket?sig=example'};
  if(u.pathname.endsWith('/prune')) {
    if (!body.dry_run && test.holdPrune) return new Promise((_, reject) => options.signal.addEventListener('abort', () => {
      test.aborted=true;
      reject(options.signal.reason);
    },{once:true}));
    result = {bytes:{total:200,files:100},skipped:[],messages:2,files:1,archives:body.archive?[{}]:[]};
  }
  if(u.pathname.endsWith('/download-grant')) result = {download_url:u.pathname.replace(/download-grant$/,'download')+'?sig=example'};
  if(u.pathname.endsWith('/archives')) {
    const second = u.searchParams.has('cursor');
    const item = {archive_id:second?'two':'one',name:second?'':'Fixture ZIP',kind:second?'usage_prune':'session',archived_at:1,archive_bytes:99,original_bytes:100};
    result = {items:[item],next:second?null:'more',total:2};
  }
  return Response.json(result);
};
HTMLAnchorElement.prototype.click = function() { downloads.push({filename:this.download,href:this.href}); };
const close = () => { view.value=''; };
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/',component:{render:()=>null}}]});
createApp({render:()=>h(TooltipProvider,{},()=>archiveRequest.value ?
  h(Package,{request:archiveRequest.value,onClose:()=>archiveRequest.value=null}) : exportRequest.value ?
  h(Export,{request:exportRequest.value,onClose:()=>exportRequest.value=null}) : view.value==='actions' ?
  ['archive','export'].map(key=>h('button',{id:key,onClick:()=>sessionPackageActions[key](targets)},key)) : view.value==='prune' ?
  h(Prune,{targets,total:2,onPruned:close,onClose:close}) : view.value==='archives' ? h(Archives,{revision:0}) :
  view.value==='usage' ? h(UsageRecords,{storage:{leftover_usage:{calls:3,stream_samples:2},stream_samples:{count:10,limit:100}}}) : null)}).use(router).mount('#app');
window.fixture={view,requests,downloads,test,toasts,dismissAllToasts,confirmArchive,exportSessions};
</script></body></html>`;

await browserFixture(html, async ({js,until}) => {
  await js('document.querySelector("#archive").click()');
  await until('!!document.querySelector(".package-content")','archiving asks for confirmation');
  assert.equal(await js('!!document.querySelector(".package-content .choice-capsule")'),false);
  await js('document.querySelector("[role=dialog] .btn.ghost").click()');
  await until('!!document.querySelector("#export")','cancel archive');
  await js('document.querySelector("#export").click();document.querySelector("#export").click()');
  await until('fixture.downloads.length===1','single exported ZIP starts native browser download');
  assert.equal(await js('!!document.querySelector("[role=dialog]")'),false,'export has no confirmation dialog');
  assert.equal(await js('fixture.downloads[0].filename'),'session-idle.zip');
  assert.equal(await js('fixture.requests.map(r=>r.path).join(",")'),'/api/sessions/idle/export');
  assert.equal(await js('new URL(fixture.downloads[0].href).search'),'?sig=example');

  await js(`fixture.dismissAllToasts();
    window.__TAURI_INTERNALS__={invoke:async ()=>{throw new Error('Disk is full')}};
    fixture.exportSessions([{id:'idle',name:'Native failure'}])`);
  await until('fixture.toasts.value.some(t=>t.text.includes("Disk is full"))','download failure is visible');
  assert.deepEqual(await js('fixture.toasts.value.map(t=>t.tone)'),['error'],'failure does not report a successful download');
  await js(`fixture.dismissAllToasts();window.__TAURI_INTERNALS__.invoke=async ()=>'/Downloads/Wish.zip';
    fixture.exportSessions([{id:'idle',name:'Native success'}])`);
  await until('fixture.toasts.value.some(t=>t.detail==="/Downloads/Wish.zip")','native download shows the final destination');
  assert.equal(await js('fixture.toasts.value.some(t=>t.action)'),false,'success does not offer duplicate download');
  await js(`delete window.__TAURI_INTERNALS__;fixture.dismissAllToasts();
    fixture.exportSessions(Array.from({length:5},(_,i)=>({id:'session'+i,name:'Session '+i})))`);
  await until('document.querySelectorAll(".export-sessions li").length===5','all batch downloads appear in one list');
  await js('fixture.test.failExport=true;document.querySelector(".export-sessions li:last-child button").click()');
  await until('!!document.querySelector(".export-sessions li:last-child [role=alert]")','failed batch item remains visible');
  await js('fixture.test.failExport=false;document.querySelector(".export-sessions li:last-child button").click()');
  await until('fixture.downloads.length===2','last batch item can retry');
  await js('document.querySelector("[role=dialog] .btn.ghost").click()');
  await until('!document.querySelector(".export-sessions")','batch closes');

  await js(`fixture.test.failArchives=true;
    fixture.confirmArchive([{id:'idle',name:'Idle'}],ids=>fixture.test.archived.push(...ids))`);
  await until('!!document.querySelector(".package-content")','archive opens');
  await js('document.querySelector("[role=dialog] .btn.primary").click()');
  await until('!!document.querySelector(".package-content [role=alert]")','all failed');
  assert.deepEqual(await js('fixture.test.archived'),[],'no successful IDs are removed from selection');
  await js('document.querySelector("[role=dialog] .btn.ghost").click()');
  await until('!document.querySelector(".package-content")','failed dialog closes');
  await js(`fixture.test.failArchives=false;
    fixture.confirmArchive([{id:'idle',name:'Idle'},{id:'failed',name:'Failed'}],ids=>fixture.test.archived.push(...ids))`);
  await until('!!document.querySelector(".package-content")','partial archive opens');
  await js('document.querySelector("[role=dialog] .btn.primary").click()');
  await until('!!document.querySelector(".package-content [role=alert]")','partial failure reported');
  assert.deepEqual(await js('fixture.test.archived'),['idle'],'only the successful session leaves selection');
  assert.ok(await js('fixture.toasts.value.some(t=>/已归档 1 个会话|Archived 1 session/.test(t.text))'));
  await js('document.querySelector("[role=dialog] .btn.ghost").click()');
  await until('!document.querySelector(".package-content")','partial archive closes');

  await js('fixture.view.value="prune"');
  await until('!!document.querySelector(".prune-estimate") && !!document.querySelector(".btn.danger:not(:disabled)")','prune estimate ready');
  await js('document.querySelector(".prune .choice-capsule button:last-child").click()');
  await js('document.querySelector("[role=dialog] .btn.primary").click()');
  await until('fixture.view.value===""','archive and prune completes');
  assert.deepEqual(await js('fixture.requests.filter(r=>r.path.endsWith("/prune")).map(r=>[!!r.body.dry_run,!!r.body.archive])'),[[true,false],[false,true]]);
  assert.equal(await js('fixture.toasts.value.some(t=>/跳过 0|Skipped 0/.test(t.text))'),false);
  await js('fixture.test.holdPrune=true;fixture.view.value="prune"');
  await until('!!document.querySelector(".prune-estimate") && !!document.querySelector(".btn.danger:not(:disabled)")','second estimate ready');
  await js('document.querySelector("[role=dialog] .btn.danger").click()');
  await until('!!document.querySelector("[role=dialog] .icon.spin")','pruning is in progress');
  await js('document.querySelector("[role=dialog] .modal-actions .btn.ghost").click()');
  await until('fixture.test.aborted && fixture.view.value===""','stop waiting aborts the pending request');

  await js('fixture.view.value="usage"');
  await until('!!document.querySelector(".usage-record button")','usage maintenance opens');
  await js('document.querySelector(".usage-record button").click()');
  await until('!!document.querySelector(".usage-records-dialog [role=switch]")','usage archive option available');
  await js('document.querySelector(".usage-records-dialog [role=switch]").click()');
  await until('!!document.querySelector("[role=dialog] .btn.primary")','usage archive option changes confirmation');
  await js('document.querySelector("[role=dialog] .modal-actions .btn.ghost").click()');
  await until('!document.querySelector(".usage-records-dialog")','usage dialog closes');
  await js('document.querySelector(".usage-record button").click()');
  await until('!!document.querySelector("[role=dialog] .btn.danger")','usage archive opt-in resets when reopened');
  await js('document.querySelector("[role=dialog] .modal-actions .btn.ghost").click()');
  await until('!document.querySelector(".usage-records-dialog")','close usage confirmation');

  await js('fixture.view.value="archives"');
  await until('!!document.querySelector(".archives li")','archive listing opens');
  await js('const input=document.querySelector(".archives input");input.value="Fixture";input.dispatchEvent(new Event("input",{bubbles:true}))');
  await until('fixture.requests.some(r=>r.q==="Fixture")','search reaches catalog endpoint');
  await until('!!document.querySelector(".archives .more-rows button") || fixture.requests.some(r=>r.q==="Fixture" && r.cursor==="more")','archive pagination available');
  await js('document.querySelector(".archives .more-rows button")?.click()');
  await until('document.querySelectorAll(".archives li").length===2','page appended');
  await js(`window.__TAURI_INTERNALS__={invoke:()=>new Promise((_,reject)=>window.failSave=reject)};
    document.querySelector(".archives li:first-child button[aria-busy]").click()`);
  await until('!!window.failSave && document.querySelector(".archives li:first-child button[aria-busy]").disabled','archive download prevents repeat click');
  await js('failSave(new Error("ZIP save failed"))');
  await until('!document.querySelector(".archives li:first-child button[aria-busy]").disabled && fixture.toasts.value.some(t=>t.text.includes("ZIP save failed"))','failed archive download can retry');
  assert.equal(await js('!!document.querySelector(".archives > [role=alert]")'),false,'download failure does not turn into a catalog failure');
  await js('delete window.__TAURI_INTERNALS__');
  await js('document.querySelector(".archives li:last-child button:last-child").click()');
  await until('!!document.querySelector("[role=dialog] .btn.danger")','permanent removal requires confirmation');
  assert.equal(await js('fixture.requests.some(r=>r.method==="DELETE")'),false);
  assert.match(await js('document.querySelector("[role=dialog] .modal-body p").textContent'),/用量记录|Usage records/);
  await js('document.querySelector("[role=dialog] .btn.danger").click()');
  await until('document.querySelectorAll(".archives li").length===1 && !!fixture.test.finishRemoval','ZIP leaves the list before the server replies');
  assert.equal(await js('fixture.requests.find(r=>r.method==="DELETE").path'),'/api/archives/two');
  await js('fixture.test.failRemoval=true;fixture.test.finishRemoval()');
  await until('document.querySelectorAll(".archives li").length===2','failed removal restores the second page');
  const reads=await js('fixture.requests.filter(r=>r.method==="GET" && r.path==="/api/archives").length');
  await js('document.querySelector(".archives li:last-child button:last-child").click()');
  await until('!!document.querySelector("[role=dialog] .btn.danger")','restored row can retry');
  await js('fixture.test.failRemoval=false;fixture.test.finishRemoval=null;document.querySelector("[role=dialog] .btn.danger").click()');
  await until('!!fixture.test.finishRemoval','second request is pending');
  await js('fixture.test.finishRemoval()');
  await until('document.querySelectorAll(".archives li").length===1 && !document.querySelector(".archives li button:last-child").disabled','successful retry settles the list');
  assert.equal(await js('fixture.requests.filter(r=>r.method==="GET" && r.path==="/api/archives").length'),reads,'deleting preserves loaded pages');
  console.log('Archive dialogs: running session skipped, direct signed ZIP download, shared prune estimate, catalog search and confirmed deletion passed.');
});
