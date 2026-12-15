// Real keyboard dispatch through the application shortcut handler and mounted sidebar controls.
import assert from 'node:assert/strict';
import { writeArtifact, writeScreenshot } from '../artifacts.mjs';
import { browserFixture } from './browserFixture.mjs';

const html = `<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';
import {createRouter,createMemoryHistory} from 'vue-router';
import {TooltipProvider} from 'reka-ui';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {prefs} from '/src/core/state/prefsSlice.ts';
import HelpDialog from '/src/features/shell/HelpDialog.vue';
import {helpOpen} from '/src/features/shell/help.ts';
import {installShortcuts} from '/src/features/shell/shortcuts.ts';
import {sessionSidebarCommands} from '/src/features/sessions/sidebarCommands.ts';
import SessionListToggle from '/src/features/sessions/SessionListToggle.vue';
import IslandSidebar from '/src/ui/components/IslandSidebar.vue';
import Modal from '/src/ui/components/Modal.vue';
import KeymapEditor from '/src/features/settings/KeymapEditor.vue';
import ShortcutSettings from '/src/features/settings/ShortcutSettings.vue';
import {shortcuts} from '/src/core/state/shortcutsSlice.ts';
import '/src/domain/settings/settings.css';
import Editor from '/src/domain/chat/InlineMessageEditor.vue';
import {useIsMobile} from '/src/ui/composables/useMedia.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
registerBrowserPlatform({namespace:'sidebar-shortcuts-test',version:1});
prefs.load();prefs.setSessionListCollapsed(false);
const router=createRouter({history:createMemoryHistory(),routes:[
 {path:'/s/fixture',meta:{section:'sessions'},component:{render:()=>null}},
 {path:'/settings',meta:{section:'settings'},component:{render:()=>null}}
]});
await router.push('/s/fixture');
const right=ref(false),hasRight=ref(true),modal=ref(false),searches=ref(0);
const draft=ref('leftright'),settingsOpen=ref(false),created=ref(0);
const stop=installShortcuts({...sessionSidebarCommands(router),openNewSession(){created.value++},openSettings(){},openHelp(){helpOpen.value=true},canSearchChat:()=>true,
 async focusSessionSearch(){searches.value++},async focusChatSearch(){searches.value++}});
createApp({setup(){const mobile=useIsMobile();return()=>h(TooltipProvider,{},()=>[
 h('main',{style:'position:relative;display:flex;height:600px;padding:50px'},[
  h(SessionListToggle),
  h('section',{style:'flex:1'},[
   hasRight.value?h('button',{'data-sidebar-toggle':'','aria-expanded':String(right.value),onClick:()=>right.value=!right.value},'Right sidebar'):null,
   h('input',{id:'field',value:'Keep input focus navigation'}),h('textarea',{id:'text'},'Draft'),
   h('div',{id:'editor',contenteditable:'true'},[h('span','Editable content')]),
   h(Editor,{id:'message-editor',text:draft.value,attachments:[],label:'Message',placeholder:'Type',scope:'fixture','onUpdate:text':value=>draft.value=value}),
   h('select',{id:'select'},[h('option','One')]),h('button',{id:'after-fields'},'Next control'),
   h('div',{'data-keyboard-boundary':''},[h('button',{id:'boundary'},'Local control')]),
  ]),
  h(IslandSidebar,{open:right.value,overlay:mobile.value,title:'Library',width:320},()=>[h('button',{id:'sidebar-first'},'First'),h('button',{id:'sidebar-second'},'Second')]),
 ]),
 settingsOpen.value?[h(ShortcutSettings,{browserPage:router.currentRoute.value.query.advanced==='browser'}),h(KeymapEditor)]:null,
 helpOpen.value?h(HelpDialog,{onClose:()=>helpOpen.value=false}):null,
 h(Modal,{open:modal.value,title:'Dialog',onClose:()=>modal.value=false},()=>[h('button',{id:'modal-first'},'First'),h('button',{id:'modal-second'},'Second')])
]);}}).use(router).mount('#app');
window.fixture={right,hasRight,modal,searches,prefs,router,stop,draft,shortcuts,settingsOpen,created};
</script></body></html>`;

await browserFixture(html, async ({ js, until, send }) => {
  const tab = async (modifiers = 0, autoRepeat = false) => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers, autoRepeat });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers });
  };
  const blur = () => js('document.activeElement?.blur()');
  const state = () => js('[fixture.right.value,fixture.prefs.sessionListCollapsed.value]');
  await until('!!document.querySelector(".session-list-toggle")', 'left toggle mounts');
  await js('fixture.shortcuts.setBinding("toggleLeftSidebar",{key:"l",ctrl:true})');
  await until('document.querySelector(".session-list-toggle").getAttribute("aria-keyshortcuts")==="Control+L"','custom shortcut updates accessibility hint without a Meta alias');
  await js('fixture.shortcuts.setBinding("toggleLeftSidebar",{key:"l",meta:true})');
  await until('document.querySelector(".session-list-toggle").getAttribute("aria-keyshortcuts")==="Meta+L"','explicit Meta shortcut has its own hint');
  await js('fixture.shortcuts.setBinding("toggleLeftSidebar",null)');
  await until('!document.querySelector(".session-list-toggle").hasAttribute("aria-keyshortcuts")','cleared shortcut has no stale hint');
  await js('fixture.shortcuts.setBinding("toggleLeftSidebar",{key:"Tab",shift:true})');
  await blur();
  await tab();
  assert.deepEqual(await state(), [true, false], 'Tab opens only the right sidebar');
  await tab(0, true);
  assert.deepEqual(await state(), [true, false], 'key repeat does not toggle again');
  await blur();
  await tab();
  assert.deepEqual(await state(), [false, false], 'Tab closes the right sidebar');
  await blur();
  await tab(8);
  assert.deepEqual(await state(), [false, true], 'Shift+Tab collapses only the left sidebar');
  await blur();
  await tab(8);
  assert.deepEqual(await state(), [false, false], 'Shift+Tab restores the left sidebar');
  const selectDraft = (start, end = start) => js(`(()=>{const editor=document.querySelector('#message-editor');editor.focus();const range=document.createRange();range.setStart(editor.firstChild,${start});range.setEnd(editor.firstChild,${end});getSelection().removeAllRanges();getSelection().addRange(range)})()`);
  const undo = async (redo = false) => {
    await send('Input.dispatchKeyEvent', {type:'keyDown',key:'z',code:'KeyZ',windowsVirtualKeyCode:90,modifiers:redo?10:2});
    await send('Input.dispatchKeyEvent', {type:'keyUp',key:'z',code:'KeyZ',windowsVirtualKeyCode:90,modifiers:redo?10:2});
  };
  await selectDraft(4);
  await tab();
  assert.equal(await js('fixture.draft.value'), 'left\tright', 'message Tab inserts a literal tab at the caret');
  assert.equal(await js('document.activeElement.id'), 'message-editor', 'message Tab retains focus');
  assert.deepEqual(await state(), [false, false], 'editor Tab does not toggle a sidebar');
  await send('Input.insertText', {text:'!'});
  assert.equal(await js('fixture.draft.value'), 'left\t!right', 'typing continues after the inserted tab');
  await undo();await undo();
  assert.equal(await js('fixture.draft.value'), 'leftright', 'Tab insertion can be undone');
  await undo(true);
  assert.equal(await js('fixture.draft.value'), 'left\tright', 'Tab insertion can be redone');
  await selectDraft(4, 10);
  await tab();
  assert.equal(await js('fixture.draft.value'), 'left\t', 'Tab replaces selected text');
  await undo();
  assert.equal(await js('fixture.draft.value'), 'left\tright', 'selection replacement can be undone');
  await tab(8);
  assert.notEqual(await js('document.activeElement.id'), 'message-editor', 'Shift+Tab still leaves the editor');
  assert.deepEqual(await state(), [false, false]);
  for (const selector of ['#field', '#text', '#editor', '#select', '#boundary']) {
    for (const modifiers of [0, 8]) {
      await js(`document.querySelector(${JSON.stringify(selector)}).focus()`);
      await tab(modifiers);
      assert.deepEqual(await state(), [false, false], selector + ' keeps native Tab behavior');
      assert.equal(await js(`document.activeElement===document.querySelector(${JSON.stringify(selector)})`), false, 'Tab still moves focus');
    }
  }
  await js('document.querySelector("#after-fields").focus()');
  await tab();
  assert.deepEqual(await state(), [true, false], 'Tab works after clicking an ordinary button');
  await until('!!document.querySelector("#sidebar-first")', 'sidebar controls');
  await js('document.querySelector("#sidebar-first").focus()');
  await tab(8);
  assert.deepEqual(await state(), [true, true], 'Shift+Tab works inside the right sidebar');
  await tab(8);
  assert.deepEqual(await state(), [true, false]);
  await tab();
  assert.deepEqual(await state(), [false, false], 'Tab closes a sidebar with focused controls');
  for (const selector of ['body', '#field', '#editor', '#boundary']) {
    for (const key of ['f', 'p', 's']) for (const modifier of ['ctrlKey', 'metaKey']) {
      assert.equal(await js(`(()=>{const e=new KeyboardEvent('keydown',{key:${JSON.stringify(key)},${modifier}:true,bubbles:true,cancelable:true});document.querySelector(${JSON.stringify(selector)}).dispatchEvent(e);return e.defaultPrevented})()`), true, `${selector} blocks browser ${key}`);
    }
  }
  assert.equal(await js(`(()=>{const e=new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true,cancelable:true});document.body.dispatchEvent(e);return e.defaultPrevented})()`), false, 'browser blocking preserves text editing shortcuts');
  // Use trusted key input, including an active IME, rather than only checking
  // preventDefault on a synthetic event after dispatchEvent returns.
  await js('window.shortcutEvents=[];window.addEventListener("keydown",e=>shortcutEvents.push(e),true)');
  const browserKey = async (key, modifiers = 0) => {
    const functionKey = /^F(\d+)$/.exec(key);
    const code = functionKey ? key : 'Key' + key.toUpperCase();
    const virtualKey = functionKey ? 111 + Number(functionKey[1]) : key.toUpperCase().charCodeAt(0);
    await js('shortcutEvents.length=0');
    await send('Input.dispatchKeyEvent',{type:'rawKeyDown',key,code,windowsVirtualKeyCode:virtualKey,modifiers});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:virtualKey,modifiers});
    return js('shortcutEvents.map(e=>({key:e.key,prevented:e.defaultPrevented,trusted:e.isTrusted,composing:e.isComposing}))');
  };
  await js('document.querySelector("#message-editor").focus()');
  assert.equal((await browserKey('F1'))[0].prevented,true,'F1 in the composer replaces browser help');
  await until('document.activeElement.matches(".help-results")','help owns focus');
  await js('new Promise(resolve=>setTimeout(resolve,300))');
  assert.ok(await js(`(()=>{
    const list=document.querySelector('.help-results'), dialog=list.closest('.help-dialog');
    return list.scrollHeight>list.clientHeight && Math.abs(list.getBoundingClientRect().right-dialog.getBoundingClientRect().right)<=1;
  })()`),'help scrollport reaches the right edge');
  assert.deepEqual(await js(`(()=>{
    const list=document.querySelector('.help-results'), thumb=getComputedStyle(list,'::-webkit-scrollbar-thumb');
    return [getComputedStyle(list,'::-webkit-scrollbar').width,thumb.borderLeftWidth,thumb.borderRightWidth,thumb.backgroundClip];
  })()`),['8px','2px','2px','padding-box'],'same inset and thumb as the conversation');
  await writeScreenshot(send,'desktop-help.png');
  await js('document.querySelector(".help-search input").focus()');
  await send('Input.insertText',{text:'btw'});
  await until('document.querySelectorAll(".help-results details").length===1 && !!document.querySelector(".help-results details[open]")','search also matches and reveals guide text');
  assert.equal((await browserKey('F1'))[0].prevented,true,'second F1 closes help');
  await until('document.activeElement.id==="message-editor" && !document.querySelector(".help-dialog")','help returns focus to the composer');
  await js('fixture.shortcuts.setBinding("openHelp",{key:"F8"})');
  assert.equal((await browserKey('F1'))[0].prevented,false,'rebinding releases F1');
  await browserKey('F8');
  await until('Array.from(document.querySelectorAll(".help-binding kbd")).some(el=>el.textContent==="F8")','help shows current binding');
  await js('document.querySelector(".help-dialog .modal-head-actions button").click()');
  await until('!document.querySelector(".help-dialog") && fixture.router.currentRoute.value.query.advanced==="keymap"','edit key bindings from help');
  await js('fixture.shortcuts.setBinding("openHelp",{key:"F1"});fixture.router.push("/s/fixture")');
  for (const selector of ['#field','#message-editor','#boundary']) {
    await js(`document.querySelector(${JSON.stringify(selector)}).focus()`);
    for(const [key,modifiers] of [['f',2],['F3',0],['F3',8],['g',2],['g',10],['F7',0],['p',2],['s',2],['F12',0],['i',10],['j',10],['c',10],['i',5]]) {
      const events=await browserKey(key,modifiers);
      assert.equal(events.length,1);
      assert.equal(events[0].trusted,true);
      assert.equal(events[0].prevented,true,`${selector} blocks ${key} with modifiers ${modifiers}`);
    }
  }
  await js('document.querySelector("#field").focus()');
  await send('Input.imeSetComposition',{text:'ni',selectionStart:2,selectionEnd:2});
  for (const [key,modifiers] of [['f',2],['F3',0],['F7',0],['p',2],['s',2],['F12',0]]) {
    const events=await browserKey(key,modifiers);
    assert.equal(events[0].composing,true,'IME remains active during the shortcut');
    assert.equal(events[0].prevented,true,'composition cannot bypass browser blocking');
  }
  await send('Input.imeSetComposition',{text:'',selectionStart:0,selectionEnd:0});
  await blur();
  await js('fixture.modal.value=true');
  await until('!!document.querySelector("#modal-first")', 'dialog opens');
  await js('document.querySelector("#modal-first").focus()');
  await tab();
  assert.equal(await js('document.activeElement.id'), 'modal-second', 'dialog keeps its focus order');
  assert.deepEqual(await state(), [false, false]);
  await js('fixture.modal.value=false');
  await until('!document.querySelector("#modal-first")', 'dialog closes');
  await blur();
  for (const extra of [{ctrlKey:true},{metaKey:true},{altKey:true},{isComposing:true}]) {
    const prevented = await js(`(()=>{const event=new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true,...${JSON.stringify(extra)}});document.body.dispatchEvent(event);return event.defaultPrevented})()`);
    assert.equal(prevented, false, 'modified and IME keys remain available');
  }
  await js('document.querySelector("#field").dispatchEvent(new KeyboardEvent("keydown",{key:"k",ctrlKey:true,bubbles:true,cancelable:true}))');
  assert.equal(await js('fixture.searches.value'), 0, 'Ctrl+K has no default search action');
  await js('fixture.shortcuts.setBinding("searchSessions",{key:"k",ctrl:true})');
  await js('fixture.router.push("/settings")');
  await blur();
  await tab();
  await tab(8);
  assert.deepEqual(await state(), [false, false], 'other routes do not toggle background sidebars');
  await js('fixture.router.push("/s/fixture");fixture.hasRight.value=false');
  await until('!document.querySelector("[data-sidebar-toggle]")', 'right control is absent');
  assert.equal(await js(`(()=>{const e=new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true});document.body.dispatchEvent(e);return e.defaultPrevented})()`), false, 'pages without a right sidebar keep Tab');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await until('!document.querySelector(".session-list-toggle")', 'mobile has no desktop left toggle');
  assert.equal(await js(`(()=>{const e=new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true});document.body.dispatchEvent(e);return e.defaultPrevented})()`), false, 'mobile keeps Shift+Tab focus navigation');
  await js('fixture.hasRight.value=true');
  await until('!!document.querySelector("[data-sidebar-toggle]")', 'right control restored');
  await blur();
  await tab();
  await until('!!document.querySelector(".island-overlay[data-state=open]")', 'keyboard opens mobile sidebar');
  await js('document.querySelector("#sidebar-first").focus()');
  await tab();
  assert.equal(await js('fixture.right.value'), false, 'Tab closes the mobile sidebar after focusing its controls');
  await send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 800, deviceScaleFactor: 1, mobile: false });
  await js('fixture.settingsOpen.value=true');
  await until('!!document.querySelector(".shortcut-settings")', 'shortcut settings mount');
  const bindingButton = '[data-shortcut="toggleRightSidebar"] .binding';
  const recordKey = async (key, modifiers) => {
    await send('Input.dispatchKeyEvent',{type:'keyDown',key,code:'Key'+key.toUpperCase(),windowsVirtualKeyCode:key.toUpperCase().charCodeAt(0),modifiers});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key,modifiers});
  };
  await js(`document.querySelector(${JSON.stringify(bindingButton)}).focus();document.querySelector(${JSON.stringify(bindingButton)}).click()`);
  await recordKey('k',2);
  assert.equal(await js('!!document.querySelector(".keymap [role=alert]")'),true,'conflicting bindings are explained');
  assert.equal(await js('fixture.shortcuts.value.value.bindings.toggleRightSidebar.key'),'Tab','conflict preserves the current binding');
  await recordKey('r',1);
  assert.deepEqual(await js('JSON.parse(JSON.stringify(fixture.shortcuts.value.value.bindings.toggleRightSidebar))'),{key:'r',ctrl:false,meta:false,alt:true,shift:false});
  for (const [modifier,flag,label] of [[4,'meta','⌘'],[2,'ctrl','Ctrl']]) {
    await js(`document.querySelector(${JSON.stringify(bindingButton)}).click()`);
    await recordKey('r',modifier);
    assert.deepEqual(await js('JSON.parse(JSON.stringify(fixture.shortcuts.value.value.bindings.toggleRightSidebar))'),{key:'r',ctrl:flag==='ctrl',meta:flag==='meta',alt:false,shift:false});
    assert.deepEqual(await js(`Array.from(document.querySelectorAll(${JSON.stringify(bindingButton+' .keycap')}), el=>el.textContent)`),[label,'R'],'recording renders only the actual modifier key');
  }
  await js(`document.querySelector(${JSON.stringify(bindingButton)}).click()`);
  await recordKey('r',1);
  await js('document.querySelector(".map-toolbar .btn.sm").click()');
  await recordKey('y',1);
  assert.equal(await js('fixture.shortcuts.value.value.alternates.some(a=>a.action==="toggleRightSidebar"&&a.binding.key==="y")'),true,'another shortcut is added to the action');
  await js('fixture.settingsOpen.value=false');await blur();
  await recordKey('y',1);
  assert.equal(await js('fixture.right.value'),true,'alternate binding toggles the sidebar');
  await recordKey('y',1);
  await recordKey('r',1);
  assert.equal(await js('fixture.right.value'),true,'changed shortcut applies immediately');
  await recordKey('r',1);
  assert.equal(await js('fixture.right.value'),false);
  assert.equal(await js(`(()=>{const e=new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true});document.body.dispatchEvent(e);return e.defaultPrevented})()`),false,'previous binding is released');
  await js('fixture.settingsOpen.value=true');
  await until('document.querySelectorAll(".shortcut-settings .settings-page-link").length===2','shortcut settings overview mounts');
  await js('document.querySelector(".shortcut-settings [data-setting=browser]").click()');
  await until('!!document.querySelector("#browser-print")','browser preferences mount');
  assert.equal(await js('document.querySelector("#browser-print").getAttribute("aria-checked")'),'false','off means the browser action is disabled');
  await js('document.querySelector("#browser-print").click()');
  assert.equal(await js(`(()=>{const e=new KeyboardEvent('keydown',{key:'p',ctrlKey:true,bubbles:true,cancelable:true});document.body.dispatchEvent(e);return e.defaultPrevented})()`),false,'browser shortcut blocking can be disabled');
  assert.equal(await js('document.querySelector("#browser-print").getAttribute("aria-checked")'),'true','on allows the browser action');
  await js('document.querySelector("#browser-devTools").click()');
  assert.equal((await browserKey('F12'))[0].prevented,false,'enabling developer shortcuts releases F12');
  await js('document.querySelector("#browser-devTools").click()');
  assert.equal((await browserKey('F12'))[0].prevented,true,'disabling developer shortcuts blocks F12');
  for (const [id,keys] of [
    ['find',[['F3',0],['F3',8],['g',2],['g',10]]],
    ['caretBrowsing',[['F7',0]]],
    ['closeTab',[['w',2]]],
    ['newTab',[['t',2]]],
    ['reopenTab',[['t',10]]],
    ['privateWindow',[['n',10]]],
  ]) {
    const selector='#browser-'+id;
    assert.equal(await js(`document.querySelector(${JSON.stringify(selector)}).getAttribute("aria-checked")`),'false');
    await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
    for (const [key,modifiers] of keys) assert.equal((await browserKey(key,modifiers))[0].prevented,false,`enabling ${id} releases ${key}`);
    await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
    for (const [key,modifiers] of keys) assert.equal((await browserKey(key,modifiers))[0].prevented,true,`disabling ${id} blocks ${key}`);
  }
  // The terminal lets keystrokes bubble before canceling reserved browser actions.
  await js('document.querySelector("#field").setAttribute("data-terminal-input", "");document.querySelector("#field").focus()');
  for(const [id,key] of [['reopenTab','t'],['privateWindow','n']]) {
    assert.equal((await browserKey(key,10))[0].prevented,true);
    await js(`fixture.shortcuts.setBrowserBlocked('${id}',false)`);
    assert.equal((await browserKey(key,10))[0].prevented,false);
    await js(`fixture.shortcuts.setBrowserBlocked('${id}',true)`);
  }
  await js('document.querySelector("#field").removeAttribute("data-terminal-input")');
  await js(`for(const id of ['closeTab','newTab','reopenTab','privateWindow'])fixture.shortcuts.setBrowserBlocked(id,false)`);
  await until('!document.querySelector(".tab-capture")','no lock prompt without blocked reserved shortcuts');
  for(const id of ['reopenTab','privateWindow']) {
    await js(`fixture.shortcuts.setBrowserBlocked('${id}',true)`);
    await until('!!document.querySelector(".tab-capture")',id+' alone offers keyboard capture');
    await js(`fixture.shortcuts.setBrowserBlocked('${id}',false)`);
  }
  await js(`for(const id of ['closeTab','newTab','reopenTab','privateWindow'])fixture.shortcuts.setBrowserBlocked(id,true)`);
  for(const width of [1100,270,390]) {
    await send('Emulation.setDeviceMetricsOverride',{width:width===270?1100:width,height:844,deviceScaleFactor:1,mobile:width===390});
    const clip=await js(`(async()=>{const page=document.querySelector('.shortcut-settings');page.style.width='${width}px';page.scrollIntoView({block:'start'});await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      for(const [id,label] of [['reopenTab','Ctrl + Shift + T'],['privateWindow','Ctrl + Shift + N']]){
        const toggle=document.querySelector('#browser-'+id),row=toggle.closest('.shortcut-row'),text=row.querySelector('.shortcut-name');
        if(text.querySelector('small').textContent!==label || text.getBoundingClientRect().right>toggle.getBoundingClientRect().left || toggle.getBoundingClientRect().right>row.getBoundingClientRect().right || text.scrollWidth>text.clientWidth+1) throw Error('shortcut row overflows or has wrong label: '+id+' @ ${width}');
      }
      const r=page.getBoundingClientRect();return {x:r.x+scrollX,y:r.y+scrollY,width:r.width,height:r.height,scale:1};})()`);
    if(process.env.ARTIFACTS_DIR){const shot=await send('Page.captureScreenshot',{format:'png',clip,captureBeyondViewport:true});await writeArtifact(`browser-shortcuts-${width}.png`,Buffer.from(shot.data,'base64'));}
  }
  await send('Emulation.setDeviceMetricsOverride',{width:1100,height:800,deviceScaleFactor:1,mobile:false});
  await js('delete window.fixture');
  await send('Page.reload');
  await until('!!window.fixture && !!document.querySelector(".session-list-toggle")','reload restores preferences');
  assert.equal(await js('fixture.shortcuts.value.value.bindings.toggleRightSidebar.key'),'r','custom binding survives reload');
  assert.equal(await js('fixture.shortcuts.value.value.blockedBrowser.print'),false);
  await js('fixture.settingsOpen.value=true');
  await until('!!document.querySelector(".map-toolbar .icon-only")','restore defaults available');
  await js('document.querySelector(".map-toolbar .icon-only").click()');
  assert.equal(await js('fixture.shortcuts.value.value.bindings.toggleRightSidebar.key'),'Tab');
  assert.equal(await js('fixture.shortcuts.value.value.blockedBrowser.print'),false,'keymap reset preserves browser preferences');
  await js(`document.querySelector('[data-shortcut="toggleRightSidebar"] .icon-only').click()`);
  assert.equal(await js('fixture.shortcuts.value.value.bindings.toggleRightSidebar'),null,'individual shortcuts can be disabled');
  await js('fixture.shortcuts.setBinding("interruptReply",null);fixture.shortcuts.setBinding("newSession",{key:"p",ctrl:true})');
  await js('document.body.dispatchEvent(new KeyboardEvent("keydown",{key:"p",ctrlKey:true,bubbles:true,cancelable:true}))');
  assert.equal(await js('fixture.created.value'),1,'an app binding takes precedence over a blocked browser command');
  await js('fixture.stop()');
  console.log('Sidebar shortcuts: left/right toggles, held keys, fields, dialogs, modifier keys, existing commands, route isolation and absent controls passed');
});
