import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

const html = `<!doctype html><html><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,KeepAlive,provide,computed} from 'vue';
import {createRouter,createWebHashHistory,RouterView} from 'vue-router';
import {TooltipProvider} from 'reka-ui';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {i18n} from '/src/core/i18n/index.ts';
import {shortcuts} from '/src/core/state/shortcutsSlice.ts';
import {installShortcuts} from '/src/features/shell/shortcuts.ts';
import {closeOverlayKey} from '/src/ui/composables/overlay.ts';
import {pageActivityKey} from '/src/ui/composables/usePageActivity.ts';
import SettingsView from '/src/features/settings/SettingsView.vue';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
registerBrowserPlatform({namespace:'settings-input-shortcuts',version:1});
i18n.setChoice('en');
const config = {defaults:{provider:'',model:'',cwd:'/original',instructions:'old instructions'},providers:{}};
window.fetch = async (input, options) => {
  if (options?.method === 'PUT') throw Error('Leaving a field must not save');
  const path = new URL(input).pathname;
  return Response.json(path.endsWith('/config') ? {revision:'1',config} : {presets:[],variables:[],providers:[]});
};
const Settings={setup(){
  provide(pageActivityKey,computed(()=>router.currentRoute.value.path==='/settings'));
  return ()=>h(SettingsView);
}};
const router=createRouter({history:createWebHashHistory(),routes:[
  {path:'/',component:{render:()=>h('input',{id:'outside-settings'})}},
  {path:'/settings',component:Settings},
]});
const app=createApp({setup(){
  provide(closeOverlayKey,()=>router.push('/'));
  return ()=>h(TooltipProvider,{},()=>h(RouterView,{}, {default:({Component})=>h(KeepAlive,{},()=>h(Component))}));
}}).use(router);
await router.push('/settings?section=shortcuts&advanced=keymap');
await router.isReady();
app.mount('#app');
installShortcuts({openSettings(){},openNewSession(){},focusSessionSearch:async()=>{},sidebarToggle:()=>null});
window.fixture={router,shortcuts,nav:patch=>shortcuts.setNavigation({...shortcuts.value.value.navigation,...patch})};
</script></body></html>`;

await browserFixture(html, async ({ send, js, until }) => {
  const search = '.settings-search input';
  const filter = '.map-search input';
  const instructions = '.settings-form textarea';
  const field = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
  const value = (selector) => js(`${field(selector)}.value`);
  const focused = (selector) => js(`document.activeElement === ${field(selector)}`);
  const focus = (selector) => js(`${field(selector)}.focus()`);
  const replace = async (selector, text) => {
    await js(`${field(selector)}.focus(); ${field(selector)}.select()`);
    await send('Input.insertText', { text });
  };
  const key = async (key, extra = {}) => {
    const text = key.length === 1 ? key : undefined;
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, text, ...extra });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, ...extra });
  };
  const escape = (extra = {}) => key('Escape', { code: 'Escape', windowsVirtualKeyCode: 27, ...extra });
  const imeEscape = () =>
    js(
      `document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))`,
    );
  const path = (expected) =>
    until(`fixture.router.currentRoute.value.fullPath === ${JSON.stringify(expected)}`, expected);

  await replace(search, 'shortcuts');
  await escape();
  assert.equal(await focused(search), false, 'first Escape only leaves settings search');
  assert.equal(await value(search), 'shortcuts', 'the sidebar search query is not cleared');
  await escape({ autoRepeat: true });
  await path('/settings?section=shortcuts&advanced=keymap');
  await escape();
  await path('/settings?section=shortcuts');
  assert.equal(await value(search), 'shortcuts', 'the next Escape returns from the keymap without clearing search');
  await escape();
  await path('/');
  await until(`!!${field('#outside-settings')} && !${field('.native-settings')}`, 'settings dialog unmounted');
  await focus('#outside-settings');
  await escape();
  assert.equal(await focused('#outside-settings'), false, 'global Escape exits a text input');
  await path('/');
  assert.equal(await js(`!!${field('.native-settings')}`), false, 'cached settings do not navigate on Escape');

  await js(`fixture.router.push('/settings?section=shortcuts&advanced=keymap')`);
  await until(`!!${field(filter)}`, 'keymap reopened');
  // Use the real option editor to configure and then re-enter the active sequence.
  await replace('#navigation-sequence', '');
  await key('j');
  await key('i');
  assert.equal(await js('fixture.shortcuts.value.value.navigation.exitSequence'), 'ji');
  await js(`${field('#navigation-sequence')}.value = ''`);
  await key('j');
  await key('i');
  assert.equal(await focused('#navigation-sequence'), true, 'the sequence editor may enter its own sequence');
  assert.equal(await value('#navigation-sequence'), 'ji');
  await js(
    `fixture.nav({keys:{...fixture.shortcuts.value.value.navigation.keys,exit:'F2'},alternates:[{action:'exit',key:'F7'}],sequenceTimeout:1000})`,
  );
  await focus('#navigation-timeout');
  await key('F2');
  assert.equal(await focused('#navigation-timeout'), true, 'the timeout editor is exempt');
  await js(`document.querySelector('[data-shortcut="exit"] .binding').click()`);
  await until(`document.activeElement.classList.contains('record')`, 'exit recorder focused');
  await escape();
  assert.equal(
    await js('fixture.shortcuts.value.value.navigation.keys.exit'),
    'Escape',
    'the recorder can bind Escape',
  );
  await js(`fixture.nav({keys:{...fixture.shortcuts.value.value.navigation.keys,exit:'F2'}})`);

  await replace(filter, 'focus');
  await key('j');
  assert.equal(await value(filter), 'focusj', 'the first key types natively');
  await key('i');
  assert.equal(await focused(filter), false, 'the completed sequence leaves the filter');
  assert.equal(await value(filter), 'focus', 'the sequence is removed from the filter');
  assert.ok(await js(`document.querySelector('[data-shortcut="focus"]') !== null`), 'the filter model recovers too');

  await replace(search, 'shortcuts');
  await key('F2');
  assert.equal(await focused(search), false, 'a primary override replaces Escape');
  assert.equal(await value(search), 'shortcuts');
  await focus(search);
  await key('F7');
  assert.equal(await focused(search), false, 'an alternate works even when the browser action is blocked');
  await focus(search);
  await escape();
  assert.equal(await focused(search), true, 'a rebound Escape still belongs to the search field');
  assert.equal(await value(search), '', 'the original Escape-to-clear fallback remains');

  await replace(search, 'settings');
  await key('j');
  await send('Input.imeSetComposition', { text: 'あ', selectionStart: 1, selectionEnd: 1 });
  assert.equal(await imeEscape(), true, 'the key remains available to the native IME');
  assert.equal(await focused(search), true, 'Escape during IME neither blurs nor closes settings');
  assert.equal(await value(search), 'settingsjあ', 'IME Escape does not clear the query');
  await send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });
  await key('i');
  assert.equal(await value(search), 'settingsji', 'composition invalidates a partial exit sequence');
  assert.equal(await focused(search), true);

  await js(`fixture.nav({sequenceTimeout:100}); fixture.router.push('/settings?section=service')`);
  await until(`!!${field(instructions)}`, 'session defaults loaded');
  await replace(instructions, '/draft');
  await key('j');
  await js('new Promise(resolve => setTimeout(resolve, 130))');
  await key('i');
  assert.equal(await value(instructions), '/draftji', 'timed-out sequences stay ordinary text');
  assert.equal(await focused(instructions), true);
  await js('fixture.nav({sequenceTimeout:1000})');
  await js(`${field(instructions)}.setSelectionRange(2,2)`);
  await key('j');
  await key('i');
  assert.equal(await focused(instructions), false);
  assert.equal(await value(instructions), '/draftji', 'only the contiguous sequence at the caret is removed');
  await replace(instructions, 'draft instructions');
  await key('j');
  await key('i');
  assert.equal(await focused(instructions), false);
  assert.equal(await value(instructions), 'draft instructions');
  assert.equal(await js('!!document.querySelector(".settings-footer")'), true, 'leaving does not save or discard');

  await js('fixture.nav({enabled:false})');
  await focus(instructions);
  const draftLength = (await value(instructions)).length;
  await key('F2');
  await key('j');
  await key('i');
  assert.equal(await focused(instructions), true, 'disabled keyboard navigation keeps the field focused');
  assert.equal((await value(instructions)).length, draftLength + 2, 'the disabled sequence types normally');

  await js('fixture.nav({enabled:true})');
  const retainedDraft = await value(instructions);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await until(
    '!!document.querySelector("button.mobile-settings-row[data-setting=instructions]")',
    'mobile settings layout',
  );
  await js('document.querySelector("button.mobile-settings-row[data-setting=instructions]").click()');
  const mobile = '.mobile-settings-page textarea';
  await until(`!!${field(mobile)}`, 'mobile instructions editor');
  assert.equal(await value(mobile), retainedDraft, 'the underlying model kept the draft');
  await focus(mobile);
  await key('j');
  await key('i');
  assert.equal(await focused(mobile), false, 'the sequence also leaves a portalled mobile editor field');
  assert.equal(await value(mobile), retainedDraft, 'mobile editor stays open with the draft');
  console.log(
    'Settings leave-input shortcuts: Escape layering, rebindings, ji, IME, keymap exceptions, and mobile drafts passed',
  );
});
