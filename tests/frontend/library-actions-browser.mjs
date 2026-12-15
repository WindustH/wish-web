import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { libraryMenu } from './libraryMenu.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const html = String.raw`<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import IslandSidebar from '/src/ui/components/IslandSidebar.vue';
import {createApp,h,ref} from 'vue';import {TooltipProvider} from 'reka-ui';
import Library from '/src/features/sessions/SessionLibrary.vue';
import {setAccessToken} from '/src/core/api/client.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {use} from '/src/platform/index.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
registerBrowserPlatform({namespace:'library-actions',version:1});
use('clipboard',{writeText:async text=>window.clipboardText=text});
setAccessToken('fixture-token');
const target=ref(),open=ref(true),mobile=ref(false);
window.files=[{id:'a'.repeat(64),name:'hidden.txt',mime_type:'text/plain',byte_count:12,visible:false,pinned:false,modified_at:0,available:true}];
window.savedDownloads=0;const nativeClick=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.href.startsWith('blob:')){savedDownloads++;return;}return nativeClick.call(this);};
window.requests=[];window.failPreview=false;window.slowDownload=false;window.downloads=0;window.downloadAborted=false;window.brokenJob=false;window.staleOnly=false;
window.previewText='hidden text\n';
window.fetch=async(input,options={})=>{
 const url=new URL(String(input),location.href),method=options.method||'GET';let data={},status=200;
 const body=options.body?JSON.parse(options.body):null;requests.push({path:url.pathname,method,body});
 if(url.pathname.endsWith('/library/cleanup')){
  if(staleOnly) data={missing_links:0,unused_hidden:0,stale_entries:1,bytes:0,protected:0,ids:['d'.repeat(64)]};
  else if(brokenJob) data={missing_links:0,unused_hidden:0,bytes:0,protected:2,ids:[],unreadable_jobs:1};
  else if(failPreview&&body.dry_run){status=409;data={error:{code:'session.running',message:'session is running'}};}
  else data={missing_links:body.missing_links?1:0,unused_hidden:body.unused_hidden?1:0,bytes:100,protected:2,ids:[...(body.missing_links?['b'.repeat(64)]:[]),...(body.unused_hidden?['c'.repeat(64)]:[])]};
 } else if(url.pathname.endsWith('/blobs')){const items=files.filter(f=>f.visible||url.searchParams.get('include_hidden')==='true');data={items,total:items.length,next:null,folders:[]};}
 else if(url.pathname.endsWith('/meta')) data={...files[0],byte_count:new TextEncoder().encode(previewText).length,version:'v1'};
 else if(method==='PATCH') {Object.assign(files[0],body);data={...files[0]};}
 else if(url.pathname.endsWith('/library/batch')&&method==='POST'&&body.action==='delete'){
  files=files.filter(file=>!body.ids.includes(file.id));data={succeeded:body.ids.map(id=>({id})),failed:[]};
 }
 else if(url.pathname.includes('/blobs/')) {
  if(slowDownload){downloads++;return new Response(new ReadableStream({start(controller){
    options.signal.addEventListener('abort',()=>{downloadAborted=true;controller.error(new DOMException('Aborted','AbortError'))},{once:true});
    window.finishDownload=()=>controller.enqueue(new TextEncoder().encode('downloaded text'))||controller.close();
  }}));}
  return new Response(previewText);
 }
 return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
};
createApp({render:()=>h(TooltipProvider,{},()=>h('main',{style:'display:flex;justify-content:flex-end;height:100dvh'},[
 h(IslandSidebar,{title:'Library',open:open.value,overlay:mobile.value,onClose:()=>open.value=false,onBack:()=>open.value=false},()=>h(Library,{session:'fixture',mobile:mobile.value,open:open.value,entries:[],libraryRevision:0,pendingTarget:target.value,onTargetHandled:()=>target.value=undefined,onClose:()=>open.value=false}))
]))}).mount('#app');
window.fixture={target,open,mobile};
</script></body></html>`;

await browserFixture(html, async api => {
  const {js,click,until,send}=api;
  await until('!!document.querySelector(".library-menu-trigger")','Library opens');
  assert.equal(await js('document.querySelectorAll("[data-blob-id]").length'),0,'hidden file is absent from visible Library');
  await js(`fixture.target.value={request:1,target:{owner:'fixture',id:'a'.repeat(64),name:'hidden.txt'}}`);
  await until('!!document.querySelector(".source-scroll")','model-referenced hidden file opens');
  const previewAction=async label=>{
    await until('!!document.querySelector(".library-preview-menu-trigger")', 'preview menu mounted after viewport change');
    await click('.library-preview-menu-trigger');
    const item=`[...document.querySelectorAll('.library-preview-menu .menu-item')].find(e=>new RegExp(${JSON.stringify(label)}).test(e.textContent))`;
    await until(`!!(${item})`,'preview action '+label);
    await js(`(${item}).click()`);
    await until('!document.querySelector(".library-preview-menu")','preview menu closes');
  };
  await js('previewText="updated file content\\n";files[0].byte_count=previewText.length');
  await previewAction('刷新|Refresh');
  await until('document.querySelector(".source-code code")?.textContent===previewText','preview menu refresh rereads file content');
  await click('.library-preview-menu-trigger');
  await until(`!![...document.querySelectorAll('.library-preview-menu .menu-item')].find(e=>/自动换行|Wrap lines/.test(e.textContent))?.querySelector('.menu-check')`,'wrap setting is checked in the file menu');
  await js(`[...document.querySelectorAll('.library-preview-menu .menu-item')].find(e=>/自动换行|Wrap lines/.test(e.textContent)).click()`);
  await until('!document.querySelector(".library-preview-menu")&&!document.querySelector(".source-wrap")','menu disables wrapping');
  await previewAction('自动换行|Wrap lines');
  await until('!!document.querySelector(".source-wrap")','menu restores wrapping');

  await send('Emulation.setDeviceMetricsOverride',{width:320,height:640,deviceScaleFactor:1,mobile:true});
  await js('document.documentElement.dataset.theme="dark";fixture.mobile.value=true;previewText=("A long line of text to read in the Library. ").repeat(180)');
  await previewAction('刷新|Refresh');
  await until('document.querySelector(".source-code code")?.textContent===previewText','mobile text loads');
  assert.equal(await js('!!document.querySelector(".source-toolbar .copy-btn")'),false,'mobile copy moves into the file menu');
  assert.equal(await js('!!document.querySelector(".source-toolbar-local")'),false,'plain code does not waste a separate toolbar row');
  const fits=()=>js(`(() => {
    const pane=document.querySelector('.island-sheet').getBoundingClientRect();
    const code=document.querySelector('.source-scroll').getBoundingClientRect();
    return code.width > 0 && code.left >= pane.left-1 && code.right <= pane.right+1 && code.bottom <= pane.bottom+1
      && document.documentElement.scrollWidth <= innerWidth;
  })()`);
  assert.ok(await fits(), 'mobile source stays within the sheet');
  await previewAction('复制全文|Copy all text');
  await until('clipboardText===previewText','file menu copies the exact original text');
  await writeScreenshot(send,'library-text-mobile.png');
  const compact=await js('document.querySelector(".source-scroll").clientHeight');
  await click('.island-sheet-handle');
  await until('document.querySelector(".island-sheet").getBoundingClientRect().top<10','reading panel expands');
  assert.ok(await js('document.querySelector(".source-scroll").clientHeight')>compact+35,'expanded space goes to the source view');
  await js('files[0].name="ep06.md";previewText="# 阅读笔记\\n\\n"+("这是一段用于检查手机阅读空间的文字，包含 **重点** 和 `代码`。\\n").repeat(100)');
  await previewAction('刷新|Refresh');
  await until('!!document.querySelector(".source-view-toggle")','Markdown view toggle available');

  for(const width of [320,390]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:640,deviceScaleFactor:1,mobile:true});
    await until('document.documentElement.clientWidth==='+width,'preview viewport width updates');
    assert.ok(await fits(), 'Markdown fits the mobile sheet at ' + width);

  }
  assert.equal(await fits(),true,'compact Markdown source still uses all content edges');
  await writeScreenshot(send,'library-markdown-expanded-mobile.png');
  await click('.source-view-toggle');
  await until('!!document.querySelector(".source-markdown h1")','compact controls switch to rendered Markdown');
  await previewAction('复制全文|Copy all text');
  await until('clipboardText===previewText','rendered preview copies Markdown source rather than rendered HTML');
  await click('.library-preview-menu-trigger');
  assert.equal(await js(`[...document.querySelectorAll('.library-preview-menu .menu-item')].some(e=>/自动换行|Wrap lines/.test(e.textContent))`),false,'rendered view hides the source-only wrap option');
  await js(`[...document.querySelectorAll('.library-preview-menu .menu-item')].find(e=>/刷新|Refresh/.test(e.textContent)).click()`);
  await until('!document.querySelector(".library-preview-menu")&&!!document.querySelector(".source-markdown h1")','menu refresh retains rendered view');
  await click('.source-view-toggle');
  await js('fixture.mobile.value=false');
  await send('Emulation.setDeviceMetricsOverride',{width:1100,height:800,deviceScaleFactor:1,mobile:false});
  await until('!!document.querySelector(".source-scroll")&&!document.querySelector(".island-sheet-handle")','desktop layout returns after mobile reading');
  await until(`(()=>{const el=document.querySelector('#session-sidebar'),b=el.getBoundingClientRect();return b.left>600&&Math.abs(b.right-1100)<2&&el.getAnimations().every(a=>a.playState==='finished')})()`,'sidebar finishes moving before using its menu');
  await js('slowDownload=true');
  await previewAction('下载|Download');
  await until('document.querySelector(".library-preview-menu-trigger").getAttribute("aria-busy")==="true"','authenticated download exposes its busy state');
  await js('document.querySelector(".library-preview-menu-trigger").click()');
  assert.equal(await js('downloads'),1,'repeated download cannot allocate another response body');
  assert.equal(await js('!!document.querySelector(".library-preview-menu")'),false,'busy download keeps its menu locked');
  await js('finishDownload()');
  await until('savedDownloads===1&&document.querySelector(".library-preview-menu-trigger").getAttribute("aria-busy")==="false"','complete download saves exactly once and unlocks');
  await previewAction('下载|Download');
  await until('downloads===2','a subsequent download is allowed after completion');
  await js('fixture.open.value=false');
  await until('downloadAborted','closing the panel aborts the pending body');
  await until('!document.querySelector("#session-sidebar")','panel closes before reopening');
  await js('slowDownload=false;fixture.open.value=true');
  await until('!!document.querySelector("#session-sidebar")','panel reopens');
  await js('Promise.all(document.querySelector("#session-sidebar").getAnimations().map(a=>a.finished.catch(()=>{})))');
  await until('document.querySelector(".library-preview-menu-trigger")?.getAttribute("aria-busy")==="false"','reopening clears download state');
  await previewAction('在文件库中显示|Show in Library');
  await until('files[0].visible','show updates membership');
  assert.ok(await js('!!document.querySelector(".source-scroll")'),'visibility change retains preview');
  await previewAction('置顶|Pin to top');
  await until('files[0].pinned','pin updates state');
  await previewAction('取消置顶|Unpin');
  await until('!files[0].pinned','unpin uses latest state');
  await previewAction('删除文件|Delete file');
  await until('!!document.querySelector(".modal-card")','delete asks for confirmation');
  assert.equal(await js('requests.filter(r=>r.path.endsWith("/library/batch")&&r.body.action==="delete").length'),0,'opening deletion does not mutate');
  await js(`document.querySelector('.modal-card .btn.danger').click()`);
  await until('files.length===0&&!document.querySelector(".source-scroll")','confirmed delete closes preview');
  await until('!document.querySelector(".modal-card")','delete dialog closes');
  await libraryMenu(api,'清理文件库|Clean up Library');
  await until('!document.querySelector(".library-confirm-cleanup").disabled','cleanup preview is ready');
  assert.ok(await js('requests.at(-1).body.dry_run'),'opening cleanup only previews');
  await js('document.querySelector(".library-cleanup input").click()');
  await until('requests.at(-1).body?.missing_links===false&&!document.querySelector(".library-confirm-cleanup").disabled','changing scope previews again');
  const previews = await js('requests.filter(r=>r.body?.dry_run).length');
  await js('Array.from(document.querySelectorAll(".library-cleanup label")).find(label=>/清理前归档|Archive files/.test(label.textContent)).querySelector("input").click()');
  assert.equal(await js('requests.filter(r=>r.body?.dry_run).length'), previews, 'archiving uses the reviewed selection');
  assert.ok(await js('document.querySelector(".library-confirm-cleanup").classList.contains("primary")'),'archiving uses the primary action');
  await click('.library-confirm-cleanup');
  await until('!document.querySelector(".library-cleanup")','cleanup completes');
  const applied=await js('requests.find(r=>r.body?.dry_run===false)');
  assert.deepEqual(applied.body,{missing_links:false,unused_hidden:true,dry_run:false,archive:true,ids:['c'.repeat(64)]},'apply uses only reviewed IDs and options');
  await js('staleOnly=true');
  await libraryMenu(api,'清理文件库|Clean up Library');
  await until('!document.querySelector(".library-confirm-cleanup").disabled','metadata-only cleanup remains actionable');
  assert.ok(await js('document.querySelector(".library-confirm-cleanup").classList.contains("danger")'),'reopening resets the archive opt-in');
  assert.ok(await js('document.querySelector(".library-cleanup-preview").textContent.includes("失效记录")'),'missing files are described as metadata, not deleted bytes');
  await click('.library-confirm-cleanup');
  await until('!document.querySelector(".library-cleanup")','metadata-only cleanup completes');
  await js('staleOnly=false');
  await js('brokenJob=true');
  await libraryMenu(api,'清理文件库|Clean up Library');
  await until('document.querySelector(".library-cleanup-preview").textContent.includes("无法读取")','damaged job records explain conservative retention');
  assert.ok(await js('document.querySelector(".library-confirm-cleanup").disabled'),'unverified file ownership cannot be deleted');
  await click('.modal-card .modal-actions .btn.ghost');
  await until('!document.querySelector(".library-cleanup")','cancel cleanup review');
  await js('brokenJob=false');
  await js('failPreview=true');
  await libraryMenu(api,'清理文件库|Clean up Library');
  await until('!!document.querySelector(".library-cleanup-error")','busy session is explained');
  assert.ok(await js('document.querySelector(".library-confirm-cleanup").disabled'),'failed preview cannot delete');
  console.log('Library preview actions and cleanup: hidden reference, membership, pin, confirmed deletion, reviewed IDs and errors passed');
});
