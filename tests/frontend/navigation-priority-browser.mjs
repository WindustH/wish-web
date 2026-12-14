import assert from "node:assert/strict";
import { browserFixture } from "./browserFixture.mjs";
const html = String.raw`<!doctype html><html><body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';import {TooltipProvider} from 'reka-ui';
import SessionCommands from '/src/features/sessions/SessionCommands.vue';
import Editor from '/src/domain/chat/InlineMessageEditor.vue';
import IslandSidebar from '/src/ui/components/IslandSidebar.vue';import Modal from '/src/ui/components/Modal.vue';import Menu from '/src/ui/components/Menu.vue';
import {shortcuts} from '/src/core/state/shortcutsSlice.ts';import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
registerBrowserPlatform({namespace:'navigation-priority',version:1});window.fetch=async()=>Response.json({items:[]});
const editor=ref(),text=ref(''),sidebar=ref(false),sheet=ref(false),modal=ref(false);window.scrolls=[];window.localKeys=0;
const localKey=event=>{window.localKeys++;event.preventDefault();event.stopPropagation()};
createApp({setup(){return()=>h(TooltipProvider,{},()=>[
 h(SessionCommands,{sessionId:'fixture',mobile:false,onFocus:()=>editor.value.focus(),onScroll:(direction,message)=>scrolls.push({direction,message})}),
 h('aside',{},[h('button',{id:'left-control',onKeydown:localKey},'Left sidebar'),h('input',{id:'left-search'})]),
 h(Editor,{ref:editor,text:text.value,attachments:[],placeholder:'Message',label:'Message',scope:'fixture',navigation:true,'onUpdate:text':value=>text.value=value}),
 h('div',{style:'display:flex;width:1100px;height:300px'},[h(IslandSidebar,{title:'Right sidebar',open:sidebar.value,overlay:sheet.value,onClose:()=>sidebar.value=false},{default:()=>[
 h('button',{id:'right-control',onKeydown:localKey},'Sidebar action'),h('div',{id:'source-preview',tabindex:0,onKeydown:localKey},'Source preview'),
 h('input',{id:'sidebar-input'}),h('textarea',{id:'sidebar-textarea'}),h('select',{id:'sidebar-select'},[h('option',{},'One')]),h('div',{contenteditable:'plaintext-only'},[h('span',{id:'nested-editor'},'Editable')]),
 h(Menu,{items:[{key:'one',label:'Menu item'}],label:'Actions'},{trigger:()=>h('button',{id:'menu-trigger'},'Actions')}),
 ]})]),
 h(Modal,{open:modal.value,title:'Dialog',onClose:()=>modal.value=false},()=>h('button',{id:'dialog-control'},'Dialog control'))
 ])}}).mount('#app');
window.fixture={editor,text,sidebar,sheet,modal,shortcuts};
</script></body></html>`;
await browserFixture(html, async ({ js, until, send }) => {
  const key = (value, extra = {}) =>
    js(
      `(()=>{const event=new KeyboardEvent('keydown',${JSON.stringify({ key: value, bubbles: true, cancelable: true, ...extra })});document.activeElement.dispatchEvent(event);return event.defaultPrevented})()`,
    );
  const focus = (selector) =>
    js(`document.querySelector(${JSON.stringify(selector)}).focus()`);
  await focus("#left-control");
  await key("i");
  assert.equal(
    await js('document.activeElement.classList.contains("composer-input")'),
    true,
    "left sidebar focus does not block i",
  );
  assert.equal(
    await js("localKeys"),
    0,
    "capture wins over local sidebar handlers",
  );
  for (const value of ["i", ":", "j", "k", "J", "K"]) {
    assert.equal(
      await key(value, {
        shiftKey: value === ":" || value === "J" || value === "K",
      }),
      false,
      "composer preserves " + value,
    );
  }
  assert.equal(await js("scrolls.length"), 0);
  assert.equal(
    await js('!!document.querySelector(".session-commands")'),
    false,
  );
  await key("Escape");
  assert.equal(
    await js("document.activeElement.isContentEditable"),
    false,
    "Esc still exits the composer",
  );
  await js("fixture.sidebar.value=true");
  await until('!!document.querySelector("#right-control")', "right sidebar");
  for (const selector of [
    "#left-control",
    "#right-control",
    "#source-preview",
  ]) {
    await focus(selector);
    const count = await js("scrolls.length");
    await key("j");
    await key("k");
    await key("J", { shiftKey: true });
    await key("K", { shiftKey: true });
    assert.deepEqual(
      await js("scrolls.slice(" + count + ")"),
      [
        { direction: 1, message: false },
        { direction: -1, message: false },
        { direction: 1, message: true },
        { direction: -1, message: true },
      ],
      selector + " controls chat navigation",
    );
    await key("i");
    assert.equal(
      await js('document.activeElement.classList.contains("composer-input")'),
      true,
      selector + " can focus composer",
    );
    await key("Escape");
  }
  assert.equal(
    await js("localKeys"),
    0,
    "navigation priority applies before sidebar local handlers",
  );
  for (const selector of [
    "#left-search",
    "#sidebar-input",
    "#sidebar-textarea",
    "#sidebar-select",
    '[contenteditable="plaintext-only"]',
  ]) {
    await focus(selector);
    const count = await js("scrolls.length");
    for (const value of ["i", ":", "j", "k", "J", "K"])
      assert.equal(await key(value), false, selector + " preserves " + value);
    assert.equal(await js("scrolls.length"), count);
    assert.equal(
      await js('!!document.querySelector(".session-commands")'),
      false,
    );
    await key("Escape");
    assert.equal(
      await js(
        "document.activeElement.matches(" + JSON.stringify(selector) + ")",
      ),
      true,
      "non-composer field retains Escape ownership",
    );
  }
  // An inherited editable descendant is a text boundary too.
  assert.equal(
    await js(
      `(()=>{const event=new KeyboardEvent('keydown',{key:':',bubbles:true,cancelable:true});document.querySelector('#nested-editor').dispatchEvent(event);return event.defaultPrevented})()`,
    ),
    false,
  );
  await focus("#right-control");
  await key(":", { shiftKey: true });
  await until(
    '!!document.querySelector(".session-commands")',
    "sidebar opens commands",
  );
  await key("Backspace");
  await until(
    '!document.querySelector(".session-commands")',
    "commands closed",
  );
  // Popup presence blocks commands even while focus still belongs to the workspace.
  await js("fixture.modal.value=true");
  await until('!!document.querySelector("#dialog-control")', "modal");
  let count = await js("scrolls.length");
  for (const value of ["i", ":", "j", "J"])
    await js(
      `document.querySelector('#right-control').dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(value)},bubbles:true,cancelable:true}))`,
    );
  assert.equal(await js("scrolls.length"), count);
  assert.equal(
    await js('!!document.querySelector(".session-commands")'),
    false,
    "visible dialog blocks navigation behind it",
  );
  await js("fixture.modal.value=false");
  await until('!document.querySelector("#dialog-control")', "modal closed");
  await js('document.querySelector("#menu-trigger").click()');
  await until('!!document.querySelector("[role=menu]")', "menu");
  await js(
    `document.querySelector('#right-control').dispatchEvent(new KeyboardEvent('keydown',{key:':',bubbles:true,cancelable:true}))`,
  );
  assert.equal(
    await js('!!document.querySelector(".session-commands")'),
    false,
    "visible menu blocks navigation behind it",
  );
  await send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "Escape",
    code: "Escape",
  });
  await send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Escape",
    code: "Escape",
  });
  await until('!document.querySelector("[role=menu]")', "menu closed");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 700,
    height: 850,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await js(
    'document.querySelector("#right-control").closest(".island-sidebar").parentElement.style.width="700px"',
  );
  await until('!!document.querySelector(".island-drawer")', "non-modal drawer");
  await focus("#right-control");
  await key("i");
  assert.equal(
    await js('document.activeElement.classList.contains("composer-input")'),
    true,
    "non-modal drawer allows navigation",
  );
  await key("Escape");
  await js("fixture.sheet.value=true");
  await until('!!document.querySelector(".island-sheet")', "modal sheet");
  count = await js("scrolls.length");
  await focus("#right-control");
  await key("j");
  assert.equal(
    await js("scrolls.length"),
    count,
    "modal sheet keeps keyboard ownership",
  );
  await js("fixture.sidebar.value=false");
  await until(
    '!document.querySelector(".island-sheet") || document.querySelector(".island-sheet").getClientRects().length===0',
    "sheet hidden",
  );
  await focus("#left-control");
  await key("i");
  assert.equal(
    await js('document.activeElement.classList.contains("composer-input")'),
    true,
    "hidden retained sheets no longer block navigation",
  );
  console.log(
    "Navigation priority: left/right sidebars, drawer, previews, fields, inherited editability, modals, menus and retained hidden sheets passed",
  );
});
