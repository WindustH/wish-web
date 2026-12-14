import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

const html = String.raw`<!doctype html><html><body><div id="app"></div><script type="module">
import {createApp,h,provide,ref} from 'vue';import {TooltipProvider} from 'reka-ui';
import Preview from '/src/features/sessions/SessionBlobPreview.vue';
import {pageActivityKey} from '/src/ui/composables/usePageActivity.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
registerBrowserPlatform({namespace:'library-refresh',version:1});
// Advance only the five-second checks; browser input, Vue and request deadlines stay real.
const delayed=new Map(),schedule=window.setTimeout,cancel=window.clearTimeout;let serial=0;
window.setTimeout=(fn,ms,...args)=>{if(ms!==5000)return schedule(fn,ms,...args);const id=--serial;delayed.set(id,()=>fn(...args));return id};
window.clearTimeout=id=>{if(id<0)delayed.delete(id);else cancel(id)};
window.tick=()=>{const jobs=[...delayed.values()];delayed.clear();for(const run of jobs)run()};
window.checks=()=>delayed.size;
let hidden=false;Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>hidden?'hidden':'visible'});
window.hide=value=>{hidden=value;document.dispatchEvent(new Event('visibilitychange'))};
const active=ref(true),mounted=ref(true),id=ref('a'.repeat(64)),preview=ref();
window.files={a:{version:'a1',text:'# First version\n\n'+('a long readable line\n').repeat(100)},b:{version:'b1',text:'Another file\n'}};
window.requests=[];window.failProbe=false;window.holdProbe=false;window.holdBody=false;window.pending=[];window.aborts=0;
window.fetch=async(input,options={})=>{
 const url=new URL(String(input),location.href),key=url.pathname.includes('/'+'a'.repeat(64))?'a':'b',file={...files[key]};
 const meta=url.pathname.endsWith('/meta');requests.push({key,meta,version:file.version});
 if(meta&&failProbe)throw new TypeError('Network unavailable');
 if((meta&&holdProbe)||(!meta&&holdBody))await new Promise((resolve,reject)=>{
   pending.push(resolve);options.signal.addEventListener('abort',()=>{aborts++;reject(new DOMException('Aborted','AbortError'))},{once:true});
 });
 if(!meta && file.version==='large'){
   const bytes=new TextEncoder().encode(file.text), range=new Headers(options.headers).get('range');
   if(!range) return new Response(bytes);
   const [start,end]=range.slice(6).split('-').map(Number);
   window.ranges.push([start,end]);
   return new Response(bytes.slice(start,end+1),{status:206,headers:{'content-range':'bytes '+start+'-'+end+'/'+bytes.length,etag:file.version}});
 }
 return meta?new Response(JSON.stringify({id:key.repeat(64),name:key==='a'?'notes.md':'other.txt',mime_type:'text/plain',byte_count:new TextEncoder().encode(file.text).length,version:file.version}),{headers:{'content-type':'application/json'}}):new Response(file.text);
};
createApp({setup(){provide(pageActivityKey,active);return()=>h(TooltipProvider,{},()=>h('main',{style:'display:flex;width:600px;height:440px'},mounted.value?[h(Preview,{ref:preview,session:'s',blob:{id:id.value,name:id.value.startsWith('a')?'notes.md':'other.txt',mime_type:'text/plain',byte_count:100,linked:true,modified_at:0},name:'File'})]:[]))}}).mount('#app');
window.fixture={active,mounted,id,preview};
</script></body></html>`;

await browserFixture(html, async ({ js, until }) => {
  const source = 'document.querySelector(".source-code code")?.textContent';
  const ready = 'document.querySelector(".blob-preview")?.getAttribute("aria-busy")==="false"';
  const bodies = () => js('requests.filter(r=>!r.meta).length');
  async function check() {
    const before = await js('requests.length');
    await js('tick()');
    await until(`requests.length>${before}&&checks()===1`, 'version check finishes and schedules one successor');
  }
  await until(`${ready}&&${source}===files.a.text`, 'initial file loads');
  assert.equal(await js(`(()=>{const body=document.querySelector('.blob-preview'),text=document.querySelector('.source-scroll'),b=body.getBoundingClientRect(),t=text.getBoundingClientRect();return Math.abs(t.left-b.left)<1&&Math.abs(t.right-b.right)<1&&Math.abs(t.bottom-b.bottom)<1&&getComputedStyle(text).borderWidth==='0px'})()`), true, 'text uses the full sidebar width and bottom edge without an inset border');
  await js('window.originalSource=document.querySelector(".source-code")');
  const initialBodies = await bodies();
  await check();
  assert.equal(await bodies(), initialBodies, 'unchanged file is not downloaded again');
  assert.equal(await js('document.querySelector(".source-code")===originalSource'), true, 'unchanged version leaves selection and view mounted');

  // Changes made outside Wish become visible without an error or a manual reopen.
  await js('document.querySelector(".source-scroll").scrollTop=160');
  await until('document.querySelector(".source-scroll").scrollTop===160', 'reading position set');
  await js('files.a.version="a2";files.a.text=files.a.text.replace("First version","Automatic update")');
  await check();
  await until(`${ready}&&${source}===files.a.text`, 'changed file refreshes automatically');
  assert.equal(await bodies(), initialBodies + 1);
  assert.equal(await js('document.querySelector(".source-scroll").scrollTop'), 160, 'text scroll position survives refresh');

  await js('document.querySelector(".source-toolbar input[value=preview]").click()');
  await until('!!document.querySelector(".source-markdown h1")', 'rendered Markdown selected');
  await js('document.querySelector(".source-markdown").scrollTop=120;files.a.version="a3";files.a.text=files.a.text.replace("Automatic update","Updated Markdown")');
  await check();
  await until('document.querySelector(".source-markdown h1")?.textContent==="Updated Markdown"', 'automatic refresh retains rendered mode');
  assert.equal(await js('document.querySelector(".source-markdown").scrollTop'), 120, 'rendered Markdown keeps its independent reading position');

  // Temporary probe failures keep the currently displayed file, then recover.
  await js('failProbe=true');
  await check();
  assert.equal(await js('document.querySelector(".source-markdown h1")?.textContent'), 'Updated Markdown');
  assert.equal(await js('!!document.querySelector(".blob-preview [role=alert]")'), false);
  await js('failProbe=false;fixture.active.value=false');
  await until('checks()===0', 'inactive sidebar stops checking');
  const hiddenRequests = await js('requests.length');
  await js('files.a.version="a4";files.a.text=files.a.text.replace("Updated Markdown","Reopened update");tick()');
  assert.equal(await js('requests.length'), hiddenRequests, 'closed sidebar performs no checks');
  await js('fixture.active.value=true');
  await until('document.querySelector(".source-markdown h1")?.textContent==="Reopened update"', 'reopening checks for changes immediately');

  await js('hide(true)');
  await until('checks()===0', 'background browser tab stops checking');
  const backgroundRequests = await js('requests.length');
  await js('tick()');
  assert.equal(await js('requests.length'), backgroundRequests);
  await js('hide(false)');
  await until(`requests.length>${backgroundRequests}&&checks()===1`, 'foreground tab checks again');

  // A slow probe neither overlaps another probe nor overrides a newer manual load.
  await js('holdProbe=true;tick()');
  await until('pending.length===1', 'slow probe begins');
  const pendingRequests = await js('requests.length');
  await js('tick()');
  assert.equal(await js('requests.length'), pendingRequests, 'checks are serialized');
  await js('holdProbe=false;files.a.version="a5";files.a.text=files.a.text.replace("Reopened update","Manual update");fixture.preview.value.refresh();fixture.preview.value.refresh()');
  await until('document.querySelector(".source-markdown h1")?.textContent==="Manual update"', 'manual refresh succeeds while an older probe waits');
  const manualBodies = await bodies();
  await js('pending.shift()()');
  await until('checks()===1', 'old probe completes');
  assert.equal(await bodies(), manualBodies, 'late probe does not reload or overwrite newer content');

  await js('holdProbe=true;tick()');
  await until('pending.length===1', 'probe waits before sidebar closes');
  await js('fixture.active.value=false');
  await until('aborts===1&&checks()===0', 'closing aborts the in-flight probe');
  await js('pending=[];holdProbe=false;fixture.active.value=true');
  await until('checks()===1', 'reopen completes check');

  // Switching files while an automatic content reload waits must cancel the old body.
  await js('files.a.version="a6";holdBody=true;tick()');
  await until('pending.length===1', 'automatic content reload waits');
  await js('holdBody=false;fixture.id.value="b".repeat(64)');
  await until(`${ready}&&${source}===files.b.text`, 'switch shows the new file');
  assert.equal(await js('aborts'), 2, 'old file download is aborted');
  await js('pending=[];holdProbe=true;tick()');
  await until('pending.length===1', 'probe waits before unmount');
  await js('fixture.mounted.value=false');
  await until('aborts===3&&checks()===0', 'unmount cancels probe and timer');
  await js(`holdProbe=false;pending=[];window.ranges=[];files.b={version:'large',text:'😀'.repeat(18000)+'\\r\\n'+Array.from({length:21000},(_,i)=>i+' 侧栏 text 😀\\r\\n').join('')+'END OF FILE'};fixture.mounted.value=true`);
  const scroller = 'document.querySelector(".source-scroll")';
  await until('document.querySelector(".source-block")?.textContent.includes("😀")', 'first page of a long UTF-8 line');
  assert.ok(await js('ranges.length<=2 && ranges.every(([a,b])=>b-a<32768)'), 'opening reads bounded ranges only');
  await until(`(()=>{const el=${scroller};el.scrollTop=el.scrollHeight;return el.textContent.includes('END OF FILE')})()`, 'scroll past 256 KiB to EOF');
  assert.ok(await js('document.querySelectorAll(".source-line").length<180'), 'bounded source DOM at EOF');
  assert.equal(await js('document.querySelector(".source-line:last-child[data-line=\\"21002\\"]")?.textContent'), 'END OF FILE');
  await js(`${scroller}.scrollTop=0`);
  await until('document.querySelector(".source-line[data-line=\\"1\\"]")?.textContent.includes("😀")', 'backscroll reloads the evicted first page');
  assert.ok(await js('ranges.filter(([start])=>start===0).length>=2'));
  await js(`fixture.preview.value.locate({blob:'b'.repeat(64),start:files.b.text.length-11,end:files.b.text.length,text:'END OF FILE'})`);
  await until("getSelection().rangeCount && getSelection().getRangeAt(0).toString()==='END OF FILE' && getSelection().toString()==='END OF FILE'", 'restore exact UTF-16 quote at EOF');

  console.log('Open-file refresh: changed versions, no redundant content downloads, mode/scroll retention, manual reload, visibility, cancellation and stale-response isolation passed');
});
