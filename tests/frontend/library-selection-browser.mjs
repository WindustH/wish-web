import { writeScreenshot } from '../artifacts.mjs';
import assert from 'node:assert/strict';

import { browserFixture } from './browserFixture.mjs';
import { libraryMenu } from './libraryMenu.mjs';

const html = String.raw`<!doctype html><html><body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';
import {TooltipProvider} from 'reka-ui';
import IslandSidebar from '/src/ui/components/IslandSidebar.vue';
import Library from '/src/features/sessions/SessionLibrary.vue';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {createBackLayers,setBackLayers} from '/src/ui/backLayers.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
registerBrowserPlatform({namespace:'library-selection-test',version:1});
setBackLayers(createBackLayers(window));
const session=ref('fixture'),mobile=ref(false),open=ref(true);
const originals=Array.from({length:8},(_,i)=>({id:(i+1).toString(16).repeat(64),name:'Chapter '+(i+1)+'.docx',mime_type:'application/octet-stream',byte_count:1024,modified_at:100-i,visible:true,pinned:false,available:i!==2,linked:true}));
window.files=structuredClone(originals);window.calls=[];window.mentions=[];window.libraryClosed=0;window.fail='';window.delay=0;window.inFlight=0;window.maxInFlight=0;
window.fetch=async(input,options={})=>{
 const url=new URL(String(input),location.href),method=options.method||'GET';
 const id=url.pathname.match(/blobs\/([a-f0-9]{64})/)?.[1];
 let data={},status=200;
 if(url.pathname.endsWith('/library/batch')&&method==='POST'){
  const {ids,action}=JSON.parse(options.body);
  window.calls.push({ids,action});
  window.maxInFlight=Math.max(window.maxInFlight,++window.inFlight);
  try{
   await new Promise((resolve,reject)=>{const timer=setTimeout(resolve,window.delay||20);options.signal?.addEventListener('abort',()=>{clearTimeout(timer);reject(new DOMException('Aborted','AbortError'))},{once:true});});
   data={succeeded:[],failed:[]};
   for(const id of ids){
    if(window.fail===id){data.failed.push({id,status:409,code:'library.in_use',error:'File is still needed by the current context',details:null});continue;}
    if(action==='delete'){window.files=window.files.filter(file=>file.id!==id);data.succeeded.push({id});continue;}
    const file=window.files.find(file=>file.id===id);
    if(action==='hide'||action==='show')file.visible=action==='show';
    if(action==='pin')file.visible=true;
    if(action!=='show')file.pinned=action==='pin';
    data.succeeded.push({id,entry:{visible:file.visible,pinned:file.pinned}});
   }
  }finally{window.inFlight--;}
 }else if(url.pathname.endsWith('/blobs')){
  const all=window.files.filter(file=>url.searchParams.get('include_hidden')==='true'||file.visible);
  const start=Number(url.searchParams.get('start')||0),end=Math.min(start+4,all.length);
  data={folders:[],items:all.slice(start,end),next:end<all.length?end:null,total:all.length};
 }else if(id)data={...window.files.find(file=>file.id===id),version:'fixture'};
 return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
};
const library=ref();
function close(){window.libraryClosed++;open.value=false;}
createApp({render:()=>h(TooltipProvider,{},()=>h('main',{style:'display:flex;justify-content:flex-end;height:100dvh;'},[
 h(IslandSidebar,{title:'Library',open:open.value,overlay:mobile.value,retainContent:true,onClose:close,onBack:()=>{if(!library.value.goBack())close();}},
   ()=>h(Library,{ref:library,session:session.value,mobile:mobile.value,open:open.value,entries:[],libraryRevision:0,onClose:close,onMention(files){window.mentions.push(files);}}))
]))}).mount('#app');
window.fixture={session,mobile,open,reset(name){window.files=structuredClone(originals);window.calls=[];window.fail='';window.delay=0;session.value=name;}};
</script></body></html>`;

await browserFixture(html, async ({ js, until, click, send }) => {
  const menu = (label, parent) => libraryMenu({ js, until, click }, label, parent);
  const id = (n) => n.toString(16).repeat(64);
  const card = (n) => '.library-item[data-blob-id="' + id(n) + '"]';
  const chosen = () =>
    js('[...document.querySelectorAll(".library-item[aria-pressed=true]")].map(el=>el.dataset.blobId)');
  const press = async (selector, modifiers = 0) => {
    await js(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'nearest'})`);
    const point = await js(
      `(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`,
    );
    await send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      button: 'left',
      clickCount: 1,
      modifiers,
      ...point,
    });
    await send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      button: 'left',
      clickCount: 1,
      modifiers,
      ...point,
    });
  };
  const escape = async () => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  };
  const reset = async (name) => {
    await js(`fixture.reset(${JSON.stringify(name)})`);
    await until(
      `document.querySelectorAll('.library-item').length===4 && !!document.querySelector(${JSON.stringify(card(1))}) && !document.querySelector('.library-selection, .modal-card')`,
      'fresh session',
    );
  };
  const selectedCount = async (count) =>
    until(
      `document.querySelectorAll('.library-item[aria-pressed=true]').length===${count}`,
      'selection count ' + count,
    );
  await until('document.querySelectorAll(".library-item").length===4', 'initial catalog');

  await press(card(1), 8);
  await selectedCount(1);
  assert.equal(
    await js('!!document.querySelector(".library-file-title")'),
    false,
    'Shift click selects without preview',
  );
  await press(card(3));
  await selectedCount(2);
  await press(card(3));
  await selectedCount(1);
  await press(card(1));
  await selectedCount(0);
  await press(card(4), 8);
  await selectedCount(4);
  assert.deepEqual(await chosen(), [1, 2, 3, 4].map(id));
  assert.equal(await js('getSelection().toString()'), '', 'Shift selection never highlights filenames');
  await escape();
  await until('!document.querySelector(".library-selection")', 'Escape clears mode');
  assert.equal(await js('libraryClosed'), 0, 'Escape does not close the sidebar');
  await press(card(1));
  await until('!!document.querySelector(".library-file-title")', 'normal click opens preview');
  await escape();
  await until('!!document.querySelector(".library-grid")', 'Escape returns from preview');

  await menu('Select files|多选文件');
  await press(card(1));
  await press(card(2));
  await click('.library-batch-mention');
  await until('mentions.length===1', 'batch mention');
  assert.deepEqual(await js('mentions[0].map(file=>file.id)'), [id(1), id(2)]);
  assert.equal(await js('mentions[0].every(file=>file.owner==="fixture"&&file.name&&file.mime&&file.size)'), true);

  await press(card(1), 8);
  await press(card(2));
  await click('.library-batch-pin');
  await until('calls.length===1 && !inFlight && !document.querySelector(".library-selection")', 'batch pin');
  assert.deepEqual(await js('calls[0]'), {ids:[id(1),id(2)],action:'pin'});
  await press(card(1), 8);
  await press(card(2));
  assert.match(await js('document.querySelector(".library-batch-pin").textContent'), /Unpin|取消置顶/);
  await click('.library-batch-pin');
  await until('calls.length===2 && !inFlight && !document.querySelector(".library-selection")', 'batch unpin');
  assert.deepEqual(await js('calls[1]'), {ids:[id(1),id(2)],action:'unpin'});

  await js(`window.fail=${JSON.stringify(id(2))};window.calls=[]`);
  await press(card(1), 8);
  await press(card(3), 8);
  await click('.library-batch-pin');
  await until('calls.length===1 && !inFlight && !!document.querySelector(".library-batch-pin")', 'partial failure settles');
  assert.deepEqual(await chosen(), [id(2)], 'only failed files remain selected');
  assert.equal(await js('maxInFlight'), 1, 'batch mutations are bounded and sequential');
  await js('window.fail=""');
  await click('.library-batch-pin');
  await until('calls.length===2 && !inFlight && !document.querySelector(".library-selection")', 'retry only the failed file');
  assert.deepEqual(await js('calls[1].ids'), [id(2)]);

  await press(card(1), 8);
  await press(card(3), 8);
  await click('.library-batch-visible');
  await until(
    '!document.querySelector(".library-selection") && files.slice(0,3).every(file=>!file.visible)',
    'batch hide',
  );
  await menu('Show hidden files|显示隐藏文件', '^筛选$|^Filter$');
  await until(`!!document.querySelector(${JSON.stringify(card(1))})`, 'all files view');
  await press(card(1), 8);
  await press(card(3), 8);
  assert.match(await js('document.querySelector(".library-batch-visible").textContent'), /Show|显示/);
  await click('.library-batch-visible');
  await until('!document.querySelector(".library-selection") && files.every(file=>file.visible)', 'batch show');

  await menu('^图片$|^Images$', '^筛选$|^Filter$');
  await until('!document.querySelector(".library-item")', 'type filter still applies with hidden files included');
  assert.match(await js('document.querySelector(".library-filter-status").textContent'), /Show hidden files|显示隐藏文件/);
  await click('.library-menu-trigger');
  assert.equal(await js('!!document.querySelector(".library-menu [role=menuitemcheckbox]")'), false);
  await js(`[...document.querySelectorAll('.library-menu .menu-item')].find(el => /^(筛选|Filter)$/.test(el.textContent.trim())).click()`);
  await until('document.querySelector("[data-navigation-submenu] [role=menuitemcheckbox]")?.getAttribute("aria-checked")==="true"', 'visibility filter is checked');
  await click('[data-navigation-submenu] [role=menuitemcheckbox]');
  await until('!!document.querySelector(".library-filter-status") && !/Show hidden files|显示隐藏文件/.test(document.querySelector(".library-filter-status").textContent)', 'toggling visibility preserves the type filter');
  await until(`(() => {
    const button = document.querySelector('.library-filter-status button');
    if (!button || document.querySelector('.menu-backdrop')) return false;
    const rect = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
  })()`, 'clear filter button is exposed after the submenu closes');
  await click('.library-filter-status button');
  await until('!document.querySelector(".library-filter-status") && !!document.querySelector(".library-item")', 'clear filters restores default file list');

  await reset('pagination');
  await menu('Select files|多选文件');
  assert.match(await js('document.querySelector(".library-select-all").textContent'), /loaded|已加载/);
  await click('.library-select-all');
  await selectedCount(4);
  await press('.library-more');
  await until('document.querySelectorAll(".library-item").length===8', 'second page');
  await selectedCount(4);
  await click('.library-select-all');
  await selectedCount(8);
  await escape();
  await until('!document.querySelector(".library-selection")', 'clear paged selection');

  await reset('deletion');
  await press(card(1), 8);
  await press(card(2));
  await click('.library-batch-delete');
  await until('!!document.querySelector(".library-confirm-delete")', 'delete confirmation');
  await escape();
  await until('!document.querySelector(".library-confirm-delete")', 'Escape only dismisses confirmation');
  await selectedCount(2);
  assert.equal(await js('calls.length'), 0);
  await js(`window.fail=${JSON.stringify(id(2))}`);
  await click('.library-batch-delete');
  await until('!!document.querySelector(".library-confirm-delete")', 'reopen confirmation');
  await click('.library-confirm-delete');
  await until(
    'calls.length===1 && !inFlight && !document.querySelector(".library-confirm-delete") && !!document.querySelector(".library-batch-delete")',
    'partial deletion',
  );
  assert.deepEqual(await chosen(), [id(2)]);
  assert.equal(await js(`files.some(file=>file.id===${JSON.stringify(id(1))})`), false);
  await js('window.fail=""');
  await click('.library-batch-delete');
  await until('!!document.querySelector(".library-confirm-delete")', 'retry confirmation');
  await click('.library-confirm-delete');
  await until('calls.length===2 && !inFlight && !document.querySelector(".library-selection")', 'delete retry');

  await reset('old-owner');
  await press(card(1), 8);
  await press(card(2));
  await js('window.delay=1000');
  await click('.library-batch-pin');
  await until('calls.length===1', 'first mutation in flight');
  await js('fixture.session.value="new-owner"');
  await until('!document.querySelector(".library-selection") && inFlight===0', 'session switch cancels batch');
  assert.equal(await js('calls.length'), 1, 'remaining old-session mutations never run');

  await js('window.delay=0;fixture.mobile.value=true');
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 1, mobile: false });
  await until('!!document.querySelector(".island-overlay")', 'mobile sidebar');
  await until(
    'document.querySelector(".island-overlay").getAnimations().every(animation=>animation.playState!=="running")',
    'mobile entrance finishes',
  );
  await menu('Select files|多选文件');
  await until('!!document.querySelector(".library-selection")', 'mobile selection mode');
  await press(card(1));
  await selectedCount(1);
  await press(card(2));
  await selectedCount(2);
  assert.ok(
    await js(
      '(()=>{const box=document.querySelector(".library-selection").getBoundingClientRect();return box.left>=0&&box.right<=innerWidth&&box.bottom<=innerHeight&&document.querySelector(".library-selection").scrollWidth<=box.width+1})()',
    ),
    'selection toolbar fits a narrow screen',
  );

  await writeScreenshot(send, '/tmp/wish-library-selection.png');
  await js('document.querySelector(".library-more").click()');
  await until(`!!document.querySelector('${card(6)}')`, 'second page loaded');
  await press(card(6));
  await selectedCount(3);
  await js('history.back()');
  await until('!!document.querySelector("#session-sidebar") && !document.querySelector(".library-selection")', 'Back exits selection entered during this visit');
  await js('history.back()');
  await until('libraryClosed===1 && !document.querySelector("#session-sidebar")', 'Back then leaves the Library');
  await js('fixture.open.value=true');
  await menu('Select files|多选文件');
  if (!await js(`!!document.querySelector('${card(6)}')`)) await click('.library-more');
  await until(`!!document.querySelector('${card(6)}')`, 'second page in new visit');
  for (const n of [1,2,6]) await press(card(n));
  await selectedCount(3);
  await js('document.querySelector(".island-close").click()');
  await until('!document.querySelector("#session-sidebar")', 'explicit close ends visit');
  await js('fixture.open.value=true');
  await selectedCount(3);
  assert.deepEqual(await chosen(), [id(1), id(2), id(6)], 'restored selection spans pages');
  await js('history.back()');
  await until('libraryClosed===3 && !document.querySelector("#session-sidebar")', 'restored selection is the initial position, not a step');
  console.log(
    'Library multi-selection: Shift range, normal preview, Esc/modal/Back layers, mention, pin/unpin, hide/show, pagination, partial failure/retry, owner cancellation and mobile layout passed',
  );
});
