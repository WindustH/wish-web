import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';
const html=`<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app" style="display:flex;width:100vw;height:100dvh"></div><script type="module">
import {createApp,h,ref} from 'vue';import {TooltipProvider} from 'reka-ui';
import Library from '/src/features/sessions/SessionLibrary.vue';
import FileTab from '/src/features/sessions/SessionFileTab.vue';
import {tabSearchItem} from '/src/features/sessions/sidebarTabs.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {createBackLayers,setBackLayers} from '/src/ui/backLayers.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
registerBrowserPlatform({namespace:'elicit-library',version:1});setBackLayers(createBackLayers(window));
const id='903609a6-c3ef-4d2e-b98d-47861aa6f2b4',name='空出半天，想怎么过？.elicit.json',mime='application/vnd.wish.elicit+json';
const blob={id:'a'.repeat(64),name,mime_type:mime,linked:true,local_path:'/data/blobs/fixture/'+id+'.elicit.json',visible:true,available:true,byte_count:2202,modified_at:1};
const doc={id,title:'空出半天，想怎么过？',format:'wish.elicit/1',revision:1,history:[],nodes:[{id:'a',question:'半天结束时，你更想有什么感觉？',options:['终于缓过来了','发现了新鲜事','做成了一件事']}]};
const phone=ref(false),header=ref();const raw=JSON.stringify(doc,null,2);const file=ref(),modern=ref(false);window.fixture={file,phone,tab:()=>tabSearchItem({kind:'file',id:'file:fixture/'+blob.id,file:file.value}),calls:[],unexpected:[],mention:flag=>{modern.value=flag;file.value={id:blob.id,owner:'fixture',name:blob.id}}};
window.fetch=async(url,opts={})=>{
 const p=new URL(url,location.href).pathname;const body=opts.body?JSON.parse(opts.body):{};fixture.calls.push(p);
 if(p.endsWith('/blobs'))return Response.json({items:[blob],total:1,next:null,folders:[]});
 if(p.endsWith('/meta'))return Response.json({id:blob.id,name:modern.value?id+'.elicit.json':name,mime_type:modern.value?mime:'text/plain',elicit_id:modern.value?id:undefined,byte_count:new TextEncoder().encode(raw).length,version:'v1'});
 if(p.endsWith('/blobs/'+blob.id))return new Response(raw);
 if(p.endsWith('/bookmarks'))return Response.json([]);
 if(p.endsWith('/elicit')&&body.action==='list')return Response.json([{id,title:doc.title,answered:3,total:13}]);
 if(p.endsWith('/elicit')&&body.action==='open'&&fixture.invalid)return Response.json({title:'Invalid document'},{status:400});
 if(p.endsWith('/elicit')&&body.action==='open'&&body.id===id)return Response.json({...doc,supports_multi_select:true});
 fixture.unexpected.push(p);return new Response(null,{status:404})
};
createApp({render:()=>h(TooltipProvider,{},()=>[h('div',{ref:header,id:'sheet-actions'}),file.value?h(FileTab,{headerActions:phone.value?header.value:undefined,key:modern.value?'new':file.value.linked?'library':'mention',file:file.value,onUpdateFile:patch=>Object.assign(file.value,patch),session:'fixture',active:true,elicitEnabled:true,mobile:phone.value}):h(Library,{session:'fixture',embedded:true,open:true,entries:[],mobile:false,libraryRevision:0,elicitEnabled:true,onOpenFileTab:f=>file.value=f})])}).mount('#app');
</script></body></html>`;
await browserFixture(html,async({js,until,send,click})=>{
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:570,mobile:true,deviceScaleFactor:1.5});
 await until(`document.querySelector('.elicit-cover')?.innerText.includes('13')`,'branch thumbnail');
 assert.ok(await js(`!document.querySelector('.library-document-thumbnail') && document.querySelector('.elicit-cover').innerText.includes('3')`));
 await writeScreenshot(send,'library-dark.png');
 await js(`document.documentElement.dataset.theme='light'`);await writeScreenshot(send,'library-light.png');
 await click('.library-item');
 const loaded=()=>until(`document.querySelector('.elicit-pane .question')?.innerText.includes('半天结束时')`,'interactive question');
 await loaded();assert.equal(await js(`document.querySelectorAll('.file-tab-pane .elicit-pane .bar').length`),0);assert.ok(await js(`!document.querySelector('.file-tab-pane').innerText.includes('903609a6')`));await writeScreenshot(send,'editor.png');
 for(const modern of [false,true]){
  await js(`fixture.calls=[];fixture.mention(${modern})`);await until(`fixture.calls.some(p=>p.endsWith('/elicit'))`,'mention resolved');await loaded();
  assert.equal(await js(`fixture.calls.some(p=>p.endsWith('/blobs'))`),!modern);
  await until(`fixture.tab().label==='空出半天，想怎么过？' && document.querySelector('.file-tab-pane').innerText.includes('空出半天，想怎么过？')`,'document title replaces hash in tab and breadcrumb');
  await js(`fixture.file.value.name=fixture.file.value.id;fixture.file.value.localPath='/data/blobs/fixture/903609a6-c3ef-4d2e-b98d-47861aa6f2b4.elicit.json'`);
  assert.equal(await js(`fixture.tab().label`),'空出半天，想怎么过？','reopening a hash mention keeps the title');
  assert.ok(!JSON.stringify(await js(`fixture.tab()`)).includes('903609a6'),'switcher has no internal UUID');
 }
 assert.deepEqual(await js('fixture.unexpected'),[],'no unrequested downloads');
 await click('.multi');await click('.option');
 assert.ok(await js(`!!document.querySelector('[aria-label=提及]')`));
 await send('Emulation.setTouchEmulationEnabled',{enabled:true});
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:456,mobile:true,deviceScaleFactor:1.5});
 await js(`fixture.phone.value=true;document.querySelector('textarea').focus()`);
 await until(`!!document.querySelector('#sheet-actions [aria-label=更多操作]')`,'menu placed in sheet heading');
 const geometry=()=>js(`(()=>{const field=document.querySelector('textarea'),rect=s=>document.querySelector(s).getBoundingClientRect();return {bar:rect('.fb-bar').height,overflow:field.scrollHeight-field.clientHeight,visible:rect('.unsure').bottom<=rect('.note-field').top,height:rect('textarea').height,bottom:rect('footer').bottom}})()`);
 const empty=await geometry();assert.equal(empty.bar,0);assert.equal(empty.overflow,0);assert.ok(empty.visible);
 await send('Input.insertText',{text:'想有个人一起走走，但不一定想一直说话。想有个人一起走走。'});
 const filled=await geometry();assert.ok(filled.visible && filled.height>empty.height && filled.bottom===empty.bottom);

 await click('[aria-label=更多操作]');
 await until(`[...document.querySelectorAll('[role=menuitem]')].some(b=>b.innerText.includes('原始 JSON'))`,'raw JSON menu');
 await js(`[...document.querySelectorAll('[role=menuitem]')].find(b=>b.innerText.includes('原始 JSON')).click()`);
 await until(`document.querySelector('.elicit-source .source-code')?.innerText.includes('wish.elicit/1')`,'raw source loaded');
 assert.ok(await js(`document.querySelector('.elicit-source .source-code').innerText.includes('终于缓过来了') && !document.querySelector('.elicit-source').innerText.includes('supports_multi_select')`));
 await js('new Promise(r=>setTimeout(r,300))');await writeScreenshot(send,'json.png');
 await js(`document.querySelector('.elicit-source .modal-head-actions > button:last-child').click()`);
 await until(`!document.querySelector('.elicit-source')`,'close JSON');
 assert.ok(await js(`document.querySelector('.option').getAttribute('aria-pressed')==='true'`),'draft kept');
 await js(`fixture.invalid=true;fixture.mention(false)`);
 await until(`!!document.querySelector('.elicit-pane [role=alert]')`,'invalid file cannot be edited');
 await click('[aria-label=更多操作]');
 await until(`[...document.querySelectorAll('[role=menuitem]')].some(b=>b.innerText.includes('原始 JSON'))`,'raw file remains accessible');
 await js(`[...document.querySelectorAll('[role=menuitem]')].find(b=>b.innerText.includes('原始 JSON')).click()`);
 await until(`document.querySelector('.elicit-source .source-code')?.innerText.includes('wish.elicit/1')`,'source independent of editor validation');
});
