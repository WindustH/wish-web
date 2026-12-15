import assert from 'node:assert/strict';
import { writeScreenshot } from '../artifacts.mjs';
import { browserFixture } from './browserFixture.mjs';
import { libraryMenu } from './libraryMenu.mjs';

const html = String.raw`<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import IslandSidebar from '/src/ui/components/IslandSidebar.vue';
import {createApp,h,provide,ref} from 'vue';import {createRouter,createMemoryHistory} from 'vue-router';import {TooltipProvider} from 'reka-ui';
import {navigateWorkspace,rememberWorkspaceFocus} from '/src/features/sessions/workspaceKeyboard.ts';
import {installShortcuts} from '/src/features/shell/shortcuts.ts';import {shortcuts} from '/src/core/state/shortcutsSlice.ts';
import Library from '/src/features/sessions/SessionLibrary.vue';
import {openLocalMention} from '/src/features/sessions/libraryTarget.ts';
import MessageContext from '/src/domain/chat/entries/MessageContext.vue';
import ImageAlbumEntry from '/src/features/sessions/entries/ImageAlbumEntry.vue';
import UserBubble from '/src/domain/chat/entries/UserBubble.vue';
import TouchSelection from '/src/ui/components/TouchSelection.vue';
import {replyContextKey} from '/src/domain/references/context.ts';
import {addLibraryBookmark} from '/src/core/api/endpoints.ts';
import {bus} from '/src/core/bus.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {createBackLayers,setBackLayers} from '/src/ui/backLayers.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
registerBrowserPlatform({namespace:'library-navigation-test',version:1});setBackLayers(createBackLayers(window));
const library=ref();
const mobile=ref(false),open=ref(true),mounted=ref(true),focus=ref(),pending=ref();
const text='Alpha beta gamma delta.',id='a'.repeat(64);
window.calls=[];window.folders=[{id:'folder_notes',parent:null,name:'Notes'},{id:'folder_drafts',parent:'folder_notes',name:'Drafts'}];window.bookmarks=[];window.aliases={};
window.blob={id,name:'README.md',mime_type:'text/plain',byte_count:16,modified_at:1,visible:true,pinned:false,folder:null,version:'v1'};
window.fetch=async(input,options={})=>{
 const url=new URL(String(input),location.href),path=url.pathname,method=options.method||'GET',body=options.body?JSON.parse(options.body):{};
 window.calls.push({path,method,body});let data={};
 if(path.endsWith('/blobs/link')){
   if(!body.path.endsWith('/README.md'))return Response.json({error:{code:'library.link_is_directory',message:'A different message'}},{status:400});
   data=blob;
 } else if(path.endsWith('/directories')){
   const dir=url.searchParams.get('path');
   data={path:dir,parent:'/',directories:dir==='/message/archive'?['sub']:[],files:dir.endsWith('/sub')?['README.md']:[]};
 } else if(path.endsWith('/library/link')){const folder={id:'folder_link',name:'Project',parent:body.parent,linked_path:body.path};data={kind:'folder',folder};folders.push(folder);}
 else if(path.endsWith('/children')){
   if(method==='PATCH')aliases[body.path]=body.name;
   else {const relative=url.searchParams.get('path');data={items:relative?[{path:'docs/README.md',name:'README.md',display_name:aliases['docs/README.md'],directory:false,byte_count:16}]:[{path:'docs',name:'docs',display_name:aliases.docs,directory:true,byte_count:0}],next:null};}
 } else if(path.endsWith('/open')){data={...blob,path:'/srv/project/docs/README.md',linked:true};}
 else if(path.endsWith('/library/bookmarks')){
   if(method==='GET')data=bookmarks;
   else {data={id:'bookmark_'+bookmarks.length,seq:body.seq,block:body.block??null,start:body.start??null,end:body.end??null,text:body.start==null?text:text.slice(body.start,body.end),name:body.start==null?'Full message':text.slice(body.start,body.end),created_at:bookmarks.length};bookmarks.unshift(data);}
 } else if(/\/library\/bookmarks\/[^/]+$/.test(path)){
   const id=path.split('/').at(-1);if(method==='PATCH')bookmarks.find(b=>b.id===id).name=body.name;else bookmarks=bookmarks.filter(b=>b.id!==id);
 } else if(path.endsWith('/blobs')){data={items:url.searchParams.get('folder')==='folder_link'?[]:[{...blob,folder:url.searchParams.get('folder')==='folder_notes'?'folder_notes':null}],total:1,next:null,folders};}
 else if(path.endsWith('/meta'))data=blob;
 else if(path.endsWith('/library')){Object.assign(blob,body);data=blob;}
 else if(path.endsWith('/blobs/'+id))return new Response('# Original\nHello',{headers:{'Content-Type':'text/plain'}});
 return new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});
};
installShortcuts({navigateWorkspace,sidebarToggle:()=>null,canSearchChat:()=>false});
const App={setup(){provide(replyContextKey,{session:ref('fixture'),revision:ref(0),focus,add:async()=>{},links:async()=>[],preview:async()=>'',jump:()=>{},
  async bookmark(target){await addLibraryBookmark('fixture',target);bus.emit('library.bookmarks.changed',{session:'fixture'});},
  locate(reference){window.located=reference;focus.value=reference;if(mobile.value)open.value=false;}
});return()=>h(TooltipProvider,{},()=>[
 h('main',{class:'sessions-split','data-chat-navigation':'','data-focus-region':'chat',onFocusin:rememberWorkspaceFocus,style:'display:flex;justify-content:space-between;height:100dvh;'},[
  h('div',{'data-workspace-region':'list',tabindex:-1},[h('button',{'data-workspace-item':'',class:'sl-row',id:'first-row'},'Folder'),h('button',{'data-workspace-item':'',class:'sl-row',id:'second-row'},'Session')]),
  h('div',{id:'message','data-workspace-region':'chat',tabindex:-1,style:'padding:24px;width:430px;'},[h(UserBubble,{seq:42,blockIndex:0,block:{type:'text',text}}),
    h('div',{id:'image-bookmark'},[h(ImageAlbumEntry,{item:{key:'images',items:[{key:'img',entry:{kind:'user_message',seq:43},blocks:[{type:'image',mime_type:'image/png',data_base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII='}]}]}})]),
    h('div',{id:'assistant-album'},[h(MessageContext,{seq:44,text:'',kind:'assistant'},()=>h('div',{class:'body'},[h('span',{'data-seq':45},'Second image')]))])]),
  mounted.value?h(IslandSidebar,{title:'Library',open:open.value,overlay:mobile.value,onClose:()=>open.value=false,onBack:()=>{if(!library.value.goBack())open.value=false}},()=>h(Library,{ref:library,session:'fixture',mobile:mobile.value,open:open.value,entries:[],libraryRevision:0,pendingTarget:pending.value,onTargetHandled:()=>pending.value=undefined,onClose:()=>open.value=false})):null]),h(TouchSelection)]);}};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:{render:()=>null}}]});createApp(App).use(router).mount('#app');window.fixture={library,mobile,open,mounted,shortcuts,fromChat(){pending.value={request:2,target:{owner:'fixture',id,name:'README.md'}};open.value=true},async openDirectory(){pending.value={request:1,target:await openLocalMention('fixture',{kind:'local',path:'/message/archive'})};}};
</script></body></html>`;

await browserFixture(html, async ({js, until, click, send}) => {
  const menu = (label, parent) => libraryMenu({js, until, click}, label, parent);
  const choose = async label => {
    const expression = `[...document.querySelectorAll('.menu-item')].find(e=>new RegExp(${JSON.stringify(label)}).test(e.textContent))`;
    await until(`!!(${expression})`, 'menu action: '+label);
    await js(`(${expression}).click()`);
    await until('!document.querySelector(".menu-pop")', 'menu dismissed');
  };
  async function rename(name) {
    await until('!!document.querySelector(".library-rename-form input")', 'rename dialog');
    await js(`(()=>{const el=document.querySelector('.library-rename-form input');el.value=${JSON.stringify(name)};el.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.library-rename-form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))})()`);
    await until('!document.querySelector(".library-rename-form")', 'rename saved');
  }
  async function context(selector) {
    await new Promise(resolve => setTimeout(resolve, 250)); // Wait for sidebar entrance geometry.
    await js(`getSelection().removeAllRanges();document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))`);
  }
  await until('!!document.querySelector("[data-blob-id]")', 'initial Library');
  const key=(key,mod=false)=>js(`(()=>{const e=new KeyboardEvent('keydown',{key:${JSON.stringify(key)},ctrlKey:${mod},shiftKey:${mod},bubbles:true,cancelable:true});document.activeElement.dispatchEvent(e);return e.defaultPrevented})()`);
  await js('document.querySelector("#message").focus()');
  // Incidental focus never turns a toolbar action into the next Space/Enter target.
  await js(`(() => {
    const group = document.createElement('div');group.id='focus-probe';
    group.innerHTML='<button id="act">Action</button><button role="combobox" id="pick">Pick</button>' +
      '<span id="random" tabindex="0">Extra</span><input id="typed"><button id="after-input">Next</button>' +
      '<div role="dialog"><button id="inner">Dialog</button></div>';
    document.querySelector('#message').prepend(group);
    window.pressed=0;group.querySelector('#act').onclick=()=>pressed++;
    document.querySelector('#first-row').insertAdjacentHTML('afterend',
      '<button class="sl-row" id="fake">Action</button><button data-workspace-item disabled>Disabled</button>' +
      '<button data-workspace-item hidden>Hidden</button><button data-workspace-item inert>Inert</button>');
  })()`);
  await click('#act');
  await until('pressed===1 && document.activeElement.id==="message"','action clicks once, then leaves focus in pane');
  for(const id of ['random','pick','act']) {
    await js(`document.getElementById('${id}').focus()`);
    assert.equal(await js('document.activeElement.id'),'message','ignore incidental focus on '+id);
  }
  await js(`document.querySelector('#act').focus();document.querySelector('#typed').focus()`);
  assert.equal(await js('document.activeElement.id'),'typed','new input wins over a queued redirect');
  assert.equal(await key('h'),false,'typing h does not leave a field');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
  assert.equal(await js('document.activeElement.id'),'after-input','explicit native traversal still reaches actions');
  await js(`document.querySelector('#inner').focus()`);
  assert.equal(await js('document.activeElement.id'),'inner','dialog owns its own focus');
  await js(`fixture.shortcuts.setNavigation({...fixture.shortcuts.value.value.navigation,enabled:false});document.querySelector('#random').focus()`);
  assert.equal(await js('document.activeElement.id'),'random','no focus policy with navigation off');
  await js(`fixture.shortcuts.reset();document.querySelector('#focus-probe').remove();document.querySelector('#message').focus()`);
  // Moving focus is separate from changing the layout, with or without a desktop toggle.
  await js(`(() => {
    const root=document.querySelector('.sessions-split');
    const list=root.querySelector('[data-workspace-region=list]');
    list.classList.add('is-collapsed');
    window.attempts=0;
    root.addEventListener('workspace-open-list',()=>attempts++);
    for (const attr of [{class:'session-list-toggle'},{'data-sidebar-toggle':''}]) {
      const button=document.createElement('button');
      for(const [key,value] of Object.entries(attr)) button.setAttribute(key,value);
      button.hidden=true; button.onclick=()=>attempts++; root.append(button);
    }
    document.querySelector('#session-sidebar').removeAttribute('data-workspace-region');
  })()`);
  await key('h'); await key('l');
  await js(`document.querySelector('.session-list-toggle').remove()`);
  await key('h');
  assert.deepEqual(await js('[attempts,document.activeElement.id]'),[0,'message'],'hidden panes never open on focus shortcuts');
  await js(`document.querySelector('[data-sidebar-toggle]').remove();
    document.querySelector('#session-sidebar').dataset.workspaceRegion='side';
    document.querySelector('[data-workspace-region=list]').classList.remove('is-collapsed')`);
  await key('h');
  await until('document.activeElement.id==="first-row"','focus left pane');
  await key('j');
  assert.equal(await js('document.activeElement.id'),'second-row');
  await key('l');
  await until('document.activeElement.id==="message"','focus conversation');
  await key('l');
  await until('document.activeElement.matches(".library-item")','focus Library');
  assert.deepEqual(await js(`(()=>{const css=getComputedStyle(document.activeElement);return [css.outlineStyle,css.boxShadow]})()`),['none','none'],'no ring around the focused library item');
  await js(`(()=>{const terminal=document.createElement('section');terminal.dataset.terminalInput='';terminal.tabIndex=-1;
    const input=document.createElement('textarea');input.id='pty-input';terminal.append(input);
    terminal.addEventListener('workspace-focus',()=>input.focus());input.addEventListener('keydown',()=>window.terminalKeys++);
    window.terminalKeys=0;document.querySelector('#session-sidebar').append(terminal);input.focus()})()`);
  assert.equal(await key('j'),false,'terminal receives ordinary keys');
  assert.equal(await key('h'),false,'plain h reaches terminal instead of hijacking input');
  assert.equal(await key('D',true),true,'Ctrl+Shift+D leaves terminal focus');
  await until('document.activeElement.id==="session-sidebar"','focus moves from terminal input to right sidebar');
  assert.equal(await js('terminalKeys'),2,'leaveTerminal chord never reaches PTY key handler');
  await key('h');
  await until('document.activeElement.id==="message"','Wish shortcuts work immediately after leaving terminal focus');
  await key('l');
  await until('document.activeElement.id==="pty-input"','l returns to terminal input');
  assert.equal(await key('D',true),true,'Ctrl+Shift+D leaves terminal focus again');
  await until('document.activeElement.id==="session-sidebar"','focus back on sidebar container');
  await key('i');
  await until('document.activeElement.id==="pty-input"','i re-enters terminal input from right sidebar');
  await js('fixture.shortcuts.setBinding("focusRegionLeft", {key:"h",ctrl:true,shift:true})');
  await key('H',true);
  await until('document.activeElement.id==="message"','modified shortcut exits terminal input');
  assert.equal(await js('terminalKeys'),2,'switch chord never reaches PTY key handler');
  await key('l');
  await until('document.activeElement.id==="pty-input"','return to terminal input');
  await js('fixture.shortcuts.setBinding("focusRegionLeft", {key:"h"})');
  await js('document.querySelector("#pty-input").parentElement.remove()');
  await js('fixture.openDirectory()');
  await until('document.querySelector(".local-directory button")?.textContent.includes("sub")','message directory in sidebar');
  await js('document.querySelector("#session-sidebar").focus()');
  assert.equal(await key('o'),false,'opening requires a selected item');
  await key('j');
  await key('o');
  await until('document.querySelector(".local-directory button")?.textContent.includes("README.md")','nested directory');
  await js('document.querySelector("#session-sidebar").focus()');
  await key('j');
  await key('Enter');
  await until('!!document.querySelector(".source-preview")','file in message directory');
  assert.ok(await js('calls.some(c=>c.path.endsWith("/blobs/link")&&c.body.path==="/message/archive/sub/README.md"&&c.body.temporary)'));
  const goBack=()=>js('fixture.library.value.goBack()');
  await key('q');
  await until('document.querySelector(".local-directory button")?.textContent.includes("README.md")','return to containing directory');
  await goBack();
  await until('document.querySelector(".local-directory button")?.textContent.includes("sub")','return to message directory');
  await goBack();
  await until('!!document.querySelector("[data-blob-id]")','return to Library');
  assert.ok(await js('!calls.some(c=>c.path.endsWith("/library/link"))'),'opening a directory does not save it to the library');
  await context('[data-blob-id]');await choose('^Rename$|^重命名$');await rename('阅读笔记');
  await until('document.querySelector("[data-blob-id] .library-filename").textContent==="阅读笔记"','display name in catalog');
  assert.equal(await js('blob.name'),'README.md','original filename survives');
  await until('document.querySelector("[data-blob-id] .document-markdown h1")?.textContent === "Original"','Markdown thumbnail uses original extension after renaming');

  await menu('^Link$|^链接$');
  await until('!!document.querySelector(".library-link-form textarea")','shared link dialog');
  await js(`(()=>{const el=document.querySelector('.library-link-form textarea');el.value='/srv/project';el.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.library-link-form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))})()`);
  await until('!!document.querySelector("[data-folder-id=folder_link]")','linked folder added');
  assert.ok(await js('document.querySelector("[data-folder-id=folder_link] svg").innerHTML.length > 0'),'linked-folder icon renders');
  await writeScreenshot(send,'linked-folder-card-desktop.png');
  await js(`(()=>{window.dragData=new DataTransfer();document.querySelector('[data-blob-id]').dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:dragData}));document.querySelector('[data-folder-id=folder_link]').dispatchEvent(new DragEvent('dragenter',{bubbles:true,cancelable:true,dataTransfer:dragData}));})()`);
  await new Promise(resolve=>setTimeout(resolve,800));
  assert.equal(await js('!!document.querySelector(".linked-folder-browser")'),false,'read-only folder never springs open during a drag');
  assert.equal(await js('!!document.querySelector(".library-folder.drop-target")'),false,'read-only folder is not a drop target');
  await js(`document.querySelector('[data-folder-id=folder_link]').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dragData}));window.dispatchEvent(new DragEvent('dragend'))`);
  assert.equal(await js('calls.some(c=>c.path.endsWith("/library/move"))'),false,'drop cannot send a move into the source directory');
  await click('[data-folder-id=folder_link]');await until('!!document.querySelector("[data-linked-path=docs]")','browse root');
  await click('[data-linked-path=docs]');await until("document.querySelector('.linked-child')?.dataset.linkedPath === 'docs/README.md'",'browse descendants');
  await menu('^图片$|^Images$','^筛选$|^Filter$');
  await until('!document.querySelector(".linked-child")','linked folder respects type filter');
  await click('.library-filter-status button');await until('!!document.querySelector(".linked-child")','clear linked folder filter');
  await context('[data-linked-path="docs/README.md"]');await choose('^Rename$|^重命名$');await rename('项目说明');
  await until('document.querySelector(".linked-child strong").textContent==="项目说明"','child display name');
  await click('[data-linked-path="docs/README.md"]');await until('!!document.querySelector(".source-preview")','preview linked child');
  assert.ok(await js('calls.some(c=>c.path.endsWith("/open")&&c.body.path==="docs/README.md")'),'open resolves a scoped child');
  await click('.library-preview-menu-trigger');await choose('Move to|移动到');
  await until('!!document.querySelector(".library-folder-form")','move linked preview');
  assert.match(await js('document.querySelector(".library-folder-form").textContent'),/Library \(root\)|库（根目录）/,'move starts at the registered file location, not the linked folder');
  assert.equal(await js('document.querySelector(".modal-card button[type=submit]").disabled'),true,'unchanged move stays disabled');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await until('!document.querySelector(".library-folder-form")','move dialog dismissed');
  await goBack();
  await until("document.querySelector('.linked-child')?.dataset.linkedPath === 'docs/README.md'",'back preserves linked subdirectory');
  await click('.library-path [data-drop-place="/"]');await until('!!document.querySelector("[data-blob-id]")','root restored');

  await context('#message .bubble');await choose('Add bookmark|添加书签');
  await until('bookmarks.length===1','whole-message bookmark');
  await js(`(()=>{const node=document.querySelector('#message [data-reply-plain]').firstChild,range=document.createRange();range.setStart(node,6);range.setEnd(node,10);getSelection().removeAllRanges();getSelection().addRange(range);document.querySelector('#message .bubble').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))})()`);
  await choose('^Bookmark$|^添加书签$');await until('bookmarks.length===2','excerpt bookmark');
  assert.deepEqual(await js('({seq:bookmarks[0].seq,block:bookmarks[0].block,start:bookmarks[0].start,end:bookmarks[0].end})'),{seq:42,block:0,start:6,end:10});
  await until('document.querySelectorAll(".bookmark-open").length===2','bookmarks appear alongside files');
  assert.equal(await js('!!document.querySelector(".library-bookmarks-entry")'),false,'no separate bookmarks entrance');
  assert.ok(await js('!!document.querySelector(".library-grid [data-blob-id]") && !!document.querySelector(".library-grid [data-bookmark-id]")'),'files and bookmarks share one grid');
  for (const [view,label] of [['compact','Compact list|紧凑列表'],['details','Detailed list|详细列表'],['icons','Icon view|图标视图']]) {
    await menu(label);
    await until(`!!document.querySelector('.library-view-${view}')`,'view: '+view);
    assert.equal(await js('document.querySelectorAll(".bookmark-open").length'),2,'bookmarks stay in '+view);
    assert.ok(await js('!!document.querySelector(".library-grid [data-blob-id]")'),'files stay in '+view);
  }
  await context('.bookmark-open');await choose('^Rename$|^重命名$');await rename('重点');
  await until('document.querySelector(".bookmark-open .library-filename").textContent==="重点"','bookmark renamed');
  await writeScreenshot(send, 'bookmarks-desktop.png');
  await click('.bookmark-open');
  assert.deepEqual(await js('({seq:located.seq,start:located.start,end:located.end,text:located.text})'),{seq:42,start:6,end:10,text:'beta'});
  await until('!!document.querySelector("[data-reply-focus]")','original excerpt highlighted');
  await js('fixture.mounted.value=false');await until('!document.querySelector(".library-scroll")','unmount');
  await js('fixture.mounted.value=true');await until('document.querySelectorAll(".bookmark-open").length===2','bookmarks restored on reopen');
  await context('.bookmark-open');await choose('Remove bookmark|移除书签');await until('document.querySelectorAll(".bookmark-open").length===1','bookmark removal');
  assert.ok(await js('document.querySelector("#message").textContent.includes("beta")'),'message remains');

  await context('#image-bookmark .bubble');await choose('Add bookmark|添加书签');
  assert.equal(await js('calls.filter(c=>c.path.endsWith("/library/bookmarks")&&c.method==="POST").at(-1).body.seq'),43,'image album uses its message sequence');
  await context('#assistant-album [data-seq]');await choose('Add bookmark|添加书签');
  assert.equal(await js('calls.filter(c=>c.path.endsWith("/library/bookmarks")&&c.method==="POST").at(-1).body.seq'),45,'merged assistant album uses the clicked image sequence');
  await js('bookmarks=bookmarks.filter(b=>b.seq===42)');

  // The same menu actions are exposed by the mobile long-press selection toolbar.
  await js('fixture.open.value=false;fixture.mobile.value=true');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await until('!document.querySelector("#session-sidebar")','sheet closed');
  const point = await js(`(()=>{const node=document.querySelector('#message [data-reply-plain]').firstChild,r=document.createRange();r.setStart(node,12);r.setEnd(node,13);const b=r.getBoundingClientRect();return{x:b.x+b.width/2,y:b.y+b.height/2}})()`);
  await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...point,id:1}]});
  await until('!!document.querySelector("[data-selection-action=bookmark-selection]")','mobile bookmark selection action');
  await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await click('[data-selection-action=bookmark-selection]');await until('bookmarks.length===2','mobile excerpt added');
  await js('fixture.open.value=true');await until('document.querySelectorAll(".bookmark-open").length===2','mobile Library bookmarks');
  await writeScreenshot(send, 'bookmarks-mobile.png');
  await click('.bookmark-open');await until('!document.querySelector("#session-sidebar")','jump closes sheet to show message');
  await js('fixture.open.value=true');await until('!!document.querySelector(".bookmark-open")','reopen mixed Library');
  await js('history.back()');await until('!document.querySelector("#session-sidebar")','Back closes Library without an extra bookmarks level');
  await js('fixture.open.value=true');await until('!!document.querySelector("[data-folder-id=folder_link]")','reopen root');
  await click('[data-folder-id=folder_link]');
  await until("document.querySelector('.linked-child')?.dataset.linkedPath === 'docs/README.md'",'linked path restored');
  const child = `!!document.querySelector('[data-linked-path="docs/README.md"]')`;
  const linkedRoot = `!!document.querySelector('[data-linked-path=docs]')`;
  const root = `!!document.querySelector('#session-sidebar [data-folder-id=folder_link]')`;
  const preview = `!!document.querySelector('#session-sidebar .source-preview')`;
  const closed = '!fixture.open.value && !document.querySelector("#session-sidebar")';
  const systemBack = async (state,label) => { await js('history.back()'); await until(state,label); };
  const headerBack = goBack;
  const reopen = async (state) => { await js('fixture.open.value=true');await until(`!!document.querySelector('#session-sidebar') && (${state})`,'new visit'); };
  await js(`document.querySelector('[data-linked-path="docs/README.md"]').click()`);
  await until(preview,'mobile linked file preview');
  await js(`document.querySelector('.library-preview-menu-trigger').click()`);await choose('Move to|移动到');
  await until('!!document.querySelector(".library-folder-form")','move dialog above preview');
  await systemBack(`!document.querySelector('.library-folder-form') && (${preview})`, 'Back dismisses only the move dialog');
  await systemBack(child, 'Back to linked directory');
  await systemBack(root, 'Back to actual origin, skipping the never-visited linked root');
  await js(`document.querySelector('[data-folder-id=folder_link]').click()`);await until(child,'remembered linked subdirectory');
  await js(`document.querySelector('.linked-folder-trail button').click()`);await until(linkedRoot,'linked breadcrumb jump');
  await js(`document.querySelector('[data-linked-path=docs]').click()`);await until(child,'entered linked child');
  await systemBack(linkedRoot,'Back to linked parent');
  await headerBack();await until(child,'header retraces breadcrumb jump');
  await systemBack(root,'linked visit returns to Library');
  await menu('^书签$|^Bookmarks$','^筛选$|^Filter$');
  await until('!!document.querySelector(".library-filter-status")','bookmarks filter');
  await systemBack(root, 'Back exits bookmarks filter');
  await systemBack(closed,'no previous location leaves Library');

  await js('fixture.fromChat()');await until(preview,'chat mention opens file directly');
  await systemBack(closed,'direct file has no invented parent in system history');
  await until('!!document.querySelector("#message") && !document.querySelector("#message").closest("[aria-hidden=true]")','conversation is accessible again');
  await reopen(preview);await headerBack();await until(root,'header can still ascend from initial preview');
  await systemBack(closed,'fallback header Back did not create a visit step');
  await reopen(root);
  await js(`document.querySelector('[data-folder-id=folder_notes]').click()`);
  const notes=`!!document.querySelector('[data-folder-id=folder_drafts]') && !!document.querySelector('[data-blob-id]')`;
  await until(notes,'ordinary folder');
  await js(`document.querySelector('[data-blob-id]').click()`);await until(preview,'opened file inside folder');
  await systemBack(notes,'Back to containing folder');
  await systemBack(root,'Back to root');
  await systemBack(closed,'Back to conversation after exhausting folder history');
  await reopen(root);
  await js('fixture.openDirectory()');
  const initialLocal=`document.querySelector('.local-directory button')?.textContent.includes('sub')`;
  const nestedLocal=`document.querySelector('.local-directory button')?.textContent.includes('README.md')`;
  await until(initialLocal,'direct local directory');
  await js('document.querySelector(".local-directory button").click()');await until(nestedLocal,'opened local subdirectory');
  await js('document.querySelector(".local-directory button").click()');await until(preview,'opened local file');
  await systemBack(nestedLocal,'Back to nested local directory');
  await systemBack(initialLocal,'Back to initial local directory');
  await systemBack(closed,'direct local directory has no visit parent');
});
console.log('Library linked folders, display names, whole/excerpt bookmarks and mobile selection passed');
