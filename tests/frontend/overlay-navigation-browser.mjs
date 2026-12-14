import assert from "node:assert/strict";
import { browserFixture } from "./browserFixture.mjs";
const html = String.raw`<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';import {TooltipProvider} from 'reka-ui';
import Modal from '/src/ui/components/Modal.vue';import Menu from '/src/ui/components/Menu.vue';import SelectField from '/src/ui/components/SelectField.vue';
import KeymapEditor from '/src/features/settings/KeymapEditor.vue';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';import {applyTokens} from '/src/ui/applyTokens.ts';
import {shortcuts} from '/src/core/state/shortcutsSlice.ts';import {installShortcuts} from '/src/features/shell/shortcuts.ts';
import {createBackLayers,setBackLayers} from '/src/ui/backLayers.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
registerBrowserPlatform({namespace:'overlay-navigation',version:1});applyTokens();
const layers=createBackLayers(window,()=>false);setBackLayers(layers);window.backCount=0;layers.setKeyboardPageBack(()=>window.backCount++);
const opened=ref(true),child=ref(false),guard=ref(false),value=ref('a');window.fixture={opened,child,guard,shortcuts,layers};window.behind=0;
installShortcuts({openNewSession(){},openSettings(){},focusSessionSearch:async()=>{},focusChatSearch:async()=>{},canSearchChat:()=>true,sidebarToggle:()=>null});
document.addEventListener('keydown',e=>{if(e.key==='j')window.behind++},true);
createApp({setup(){return()=>h(TooltipProvider,{},()=>[
 h('button',{id:'outside'},'Outside'),
 h(Modal,{open:opened.value,title:'Parent',onClose:()=>opened.value=false},()=>[
 h('input',{id:'text','data-focus-input':''}),h('textarea',{id:'terminal','data-terminal-input':''}),
 h(Menu,{items:[{key:'a',label:'Alpha'},{key:'disabled',label:'Disabled',disabled:true},{key:'b',label:'Beta'},{key:'more',label:'More',children:[{key:'nested',label:'Nested'}]}]}, {trigger:()=>h('button',{id:'menu'},'Menu')}),
 h(SelectField,{modelValue:value.value,options:[{value:'a',label:'Alpha'},{value:'b',label:'Beta'}],'onUpdate:modelValue':v=>value.value=v}),
 h('div',{id:'reader',style:'height:120px;overflow:auto'},[h('button',{id:'neutral'},'Neutral'),h('div',{style:'height:2000px'},'Content')]),
 h(KeymapEditor),
 h(Modal,{open:child.value,title:'Child',beforeClose:()=>!guard.value,onClose:()=>child.value=false},()=>h('div',{id:'child-reader',style:'height:120px;overflow:auto'},[h('button',{id:'child-neutral'},'Child focus'),h('div',{style:'height:1000px'},'Child text')]))
 ])])}}).mount('#app');
</script></body></html>`;
await browserFixture(html, async ({ js, until }) => {
  const press = (key, extra = {}) =>
    js(
      `(()=>{const e=new KeyboardEvent('keydown',${JSON.stringify({ key, bubbles: true, cancelable: true, ...extra })});document.activeElement.dispatchEvent(e);return e.defaultPrevented})()`,
    );
  await until('!!document.querySelector("#neutral")', "parent");
  await js('document.querySelector("#neutral").focus()');
  await press("j");
  assert.equal(await js('document.querySelector("#reader").scrollTop'), 64);
  assert.equal(await js("window.behind"), 0);
  await press("k");
  assert.equal(await js('document.querySelector("#reader").scrollTop'), 0);
  await press("J", { shiftKey: true });
  assert.ok(await js('document.querySelector("#reader").scrollTop>90'));
  await press("K", { shiftKey: true });
  assert.equal(await js('document.querySelector("#reader").scrollTop'), 0);
  await press("i");
  assert.equal(await js("document.activeElement.id"), "text");
  for (const key of ["j", "k", "q", ":"])
    assert.equal(await press(key), false, "ordinary typing " + key);
  await js('document.querySelector("#terminal").focus()');
  assert.equal(await press("q"), false);
  await js('document.querySelector("#neutral").focus()');
  assert.equal(await press("j", { isComposing: true }), false);
  await js("fixture.child.value=true");
  await until('!!document.querySelector("#child-neutral")', "child");
  await js('document.querySelector("#child-neutral").focus()');
  await press("j");
  assert.equal(
    await js('document.querySelector("#child-reader").scrollTop'),
    64,
  );
  assert.equal(await js('document.querySelector("#reader").scrollTop'), 0);
  await js("fixture.guard.value=true");
  await press("q");
  assert.equal(await js("fixture.child.value"), true, "close guard");
  await js("fixture.guard.value=false");
  await press("q", { repeat: true });
  assert.equal(await js("fixture.child.value"), true, "repeat never closes");
  await press("q");
  await until('!document.querySelector("#child-neutral")', "child closes");
  assert.equal(await js("fixture.opened.value"), true);
  await js('document.querySelector("#menu").click()');
  await until('!!document.querySelector("[role=menu]")', "menu");
  await js('document.querySelector("[role=menu]").focus()');
  await press("j");
  await until(
    'document.activeElement.textContent.includes("Alpha")',
    "first menu item",
  );
  await press("j");
  await until(
    'document.activeElement.textContent.includes("Beta")',
    "disabled skipped",
  );
  await press("k");
  await until(
    'document.activeElement.textContent.includes("Alpha")',
    "previous item",
  );
  await press("q");
  await until('!document.querySelector("[role=menu]")', "menu closes");
  assert.equal(await js("fixture.opened.value"), true, "menu owns q");
  await js('document.querySelector("#menu").click()');
  await until('!!document.querySelector("[role=menu]")', "reopen menu");
  await js(
    '[...document.querySelectorAll("[role=menuitem]")].find(n=>n.textContent.includes("More")).focus()',
  );
  await press("ArrowRight");
  await until(
    '!!document.querySelector("[data-navigation-submenu]")',
    "submenu",
  );
  await press("q");
  await until(
    '!document.querySelector("[data-navigation-submenu]")',
    "q returns to parent menu",
  );
  assert.ok(
    await js('!!document.querySelector("[role=menu]")'),
    "parent menu retained",
  );
  await press("q");
  await until('!document.querySelector("[role=menu]")', "parent closes");
  await js('document.querySelector("[role=combobox]").focus()');
  await press("ArrowDown");
  await until('!!document.querySelector("[role=listbox]")', "select");
  await press("j");
  await until(
    'document.activeElement.textContent.includes("Beta")',
    "select next",
  );
  await press("q");
  await until('!document.querySelector("[role=listbox]")', "select closes");
  assert.equal(await js("fixture.opened.value"), true);
  await js(
    'fixture.shortcuts.setNavigation({...fixture.shortcuts.value.value.navigation,keys:{...fixture.shortcuts.value.value.navigation.keys,back:"x"}});document.querySelector("#neutral").focus()',
  );
  assert.equal(await press("q"), false, "old binding free");
  await press("x");
  await until('!document.querySelector("#neutral")', "remapped close");
  await js('document.querySelector("#outside").focus()');
  await press("x");
  assert.equal(await js("window.backCount"), 1, "page back");
  await js(
    "fixture.shortcuts.setNavigation({...fixture.shortcuts.value.value.navigation,enabled:false})",
  );
  assert.equal(await press("x"), false);
  await js(
    "fixture.shortcuts.setNavigation({...fixture.shortcuts.value.value.navigation,enabled:true});fixture.opened.value=true",
  );
  await until('!!document.querySelector(".keymap")', "editor");
  await js(`document.querySelector('[data-shortcut="back"] .binding').click()`);
  await until('document.activeElement.matches(".map-edit .record")', "record navigation binding");
  await press("q");
  assert.equal(
    await js("fixture.shortcuts.value.value.navigation.keys.back"),
    "q",
    "q can be recorded",
  );
  assert.equal(await js("fixture.opened.value"), true);
  console.log(
    "Overlay navigation: scrolling, menus, selects, nested guards, editing, recording and remapping passed",
  );
});

const pageHtml = String.raw`<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';import {createRouter,createMemoryHistory} from 'vue-router';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {installShortcuts} from '/src/features/shell/shortcuts.ts';import {useMobileBackNavigation} from '/src/features/shell/useMobileBackNavigation.ts';
import {createBackLayers,setBackLayers} from '/src/ui/backLayers.ts';
registerBrowserPlatform({namespace:'navigation-pages',version:1});setBackLayers(createBackLayers(window,()=>false));
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:{render:()=>null}}]});
await router.push('/settings?section=shortcuts&advanced=navigation');window.router=router;window.fixture={router};window.block=false;
router.beforeEach(()=>!window.block);
installShortcuts({openNewSession(){},openSettings(){},focusSessionSearch:async()=>{},focusChatSearch:async()=>{},canSearchChat:()=>true,sidebarToggle:()=>null});
createApp({setup(){useMobileBackNavigation(router,ref(true),()=>'/s/example');return()=>h('div',{role:'dialog','data-navigation-page':'',tabindex:-1},router.currentRoute.value.fullPath)}}).use(router).mount('#app');
</script></body></html>`;
await browserFixture(pageHtml, async ({ js, until, send }) => {
  await send("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await until("!!window.router", "router");
  const back = () =>
    js(
      `document.querySelector('[role=dialog]').dispatchEvent(new KeyboardEvent('keydown',{key:'q',bubbles:true,cancelable:true}))`,
    );
  await js("window.block=true");
  await back();
  assert.equal(
    await js("router.currentRoute.value.fullPath"),
    "/settings?section=shortcuts&advanced=navigation",
    "route guards preserved",
  );
  await js("window.block=false");
  await back();
  await until(
    'router.currentRoute.value.fullPath==="/settings?section=shortcuts"',
    "advanced to shortcuts",
  );
  await back();
  await until(
    'router.currentRoute.value.fullPath==="/settings"',
    "settings categories",
  );
  await back();
  await until(
    'router.currentRoute.value.fullPath==="/s/example"',
    "back to originating session",
  );
  await back();
  await until(
    'router.currentRoute.value.fullPath==="/sessions"',
    "session list",
  );
  await back();
  assert.equal(
    await js("router.currentRoute.value.fullPath"),
    "/sessions",
    "q never exits frontend",
  );
  console.log(
    "Mobile keyboard Back: parent routes and navigation guards passed",
  );
});
