import assert from 'node:assert/strict';
import { writeScreenshot } from '../artifacts.mjs';
import { browserFixture } from './browserFixture.mjs';

// Mount the real pane. File contents aren't needed for searching the strip.
const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width, initial-scale=1">
<div id="app" class="sessions-split" data-chat-navigation style="height:100vh; display:flex; flex-direction:row;justify-content:end"></div>
<script type="module">
import {createApp,h,ref} from 'vue';import {TooltipProvider} from 'reka-ui';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {installShortcuts} from '/src/features/shell/shortcuts.ts';
import {navigateWorkspace} from '/src/features/sessions/workspaceKeyboard.ts';
import SessionSidePane from '/src/features/sessions/SessionSidePane.vue';
import {i18n} from '/src/core/i18n/index.ts';import {applyTokens} from '/src/ui/applyTokens.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/generated/fonts/montserrat.css';import '/src/generated/fonts/maple.css';
registerBrowserPlatform({namespace:'tabs-search',version:1});applyTokens();i18n.setLocale('zh');
const pane=ref(),mobile=ref(false),open=ref(true);
const original=window.fetch;window.fetch=(url,init)=>new URL(String(url),location.href).pathname.startsWith('/api/') ? Promise.resolve(Response.json({items:[],tasks:[]})) : original(url,init);
installShortcuts({navigateWorkspace,sidebarToggle:()=>null});
createApp({render:()=>h(TooltipProvider,{},()=>h(SessionSidePane,{session:'s1',libraryOwner:'s1',open:open.value,mobile:mobile.value,ref:pane,entries:[],libraryRevision:0,onClose:()=>open.value=false}))}).mount('#app');
const paths=['design/README.md','src/routes.ts','src/Home.vue','tests/README.md','assets/banner.png','docs/排版规范.pdf','lib/dates.ts','notes/设计草稿.md','reports/summary.csv','tools/check.py','docs/使用说明.md'];
for(const [id,path] of paths.entries())pane.value.openFile({owner:'s1',id:String(id),name:path.split('/').pop(),localPath:'/workspace/'+path});
window.fixture={mobile,open};
</script></html>`;
const fileProbe = {
  name: 'no-file-reads',
  enforce: 'pre',
  resolveId(id) {
    if (id === './SessionFileTab.vue') return '\0tab-probe';
  },
  load(id) {
    if (id === '\0tab-probe') return `export default {render(){return null}}`;
  },
};
await browserFixture(
  html,
  async ({ js, until, send, click }) => {
    const key = async (key, code, modifiers = 0) => {
      const params = { key, code: key === 'A' ? 'KeyA' : key, windowsVirtualKeyCode: code, modifiers };
      for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, ...params });
    };
    const field = '.tab-search-field input';
    const focused = `document.activeElement?.matches('${field}')`;
    const search = async (text) => {
      await js(
        `(()=>{const input=document.querySelector('${field}');input.focus();input.value=${JSON.stringify(text)};input.dispatchEvent(new Event('input',{bubbles:true}))})()`,
      );
    };
    const active = `document.querySelector('.sp-tab.active')?.dataset.tabId`;
    const ready = `!!document.querySelector('.sp-switcher:not([inert])')`;
    await until(`document.querySelectorAll('.sp-tab').length===11`, 'overflow tabs mounted');
    await key('A', 65, 10);
    await until(focused, 'shortcut focuses tab search');
    await until(`document.querySelector('.tab-results').scrollTop>0`, 'selected last row visible');
    assert.ok(
      await js(
        `(()=>{const popup=document.querySelector('.tab-search-pop'),input=document.querySelector('.tab-search-field input'),box=popup.getBoundingClientRect();return (getComputedStyle(popup).backgroundColor.startsWith('rgb(')&&box.bottom<=innerHeight&&box.top>0&&input.getBoundingClientRect().top>=box.top)})()`,
      ),
      'opaque bounded popup with fixed search',
    );
    await key('Escape', 27);
    await until(`!document.querySelector('.tab-search-pop') && fixture.open.value`, 'escape only closes search');
    await click('.tab-search-toggle');
    await until(focused, 'trigger focuses tab search');
    await js(`document.fonts.ready.then(()=>new Promise(r=>setTimeout(r,200)))`);
    await writeScreenshot(send, 'desktop.png');
    assert.equal(await js(`!!document.querySelector('.tab-current')`),false,'no redundant current-tab tick');
    await key('ArrowUp',38);
    assert.ok(await js(`getComputedStyle(document.querySelector('.tab-result[aria-current]')).backgroundColor!==getComputedStyle(document.querySelector('.tab-result[aria-selected=true]')).backgroundColor`),'current tab is distinct from keyboard cursor');
    await search('missing');
    assert.ok(await js(`document.querySelector('.tab-search-close-all').disabled`),'filtered results cannot close unrelated tabs');
    await until(`!!document.querySelector('.tab-search-empty')`, 'no results');
    await search('readMe');
    assert.equal(await js(`document.querySelectorAll('.tab-result').length`), 2);
    await key('ArrowDown', 40);
    await key('Enter', 13);
    await until(
      `${active}==='file:s1/3' && !document.querySelector('.tab-search-pop')`,
      'select second duplicate by keyboard',
    );
    await click('.tab-search-toggle');
    await until(focused, 'reopened blank');
    await search('design readme');
    await until(`document.querySelectorAll('.tab-result').length===1`, 'path and title match');
    await click('.tab-result-close');
    await until(
      `document.querySelectorAll('.sp-tab').length===10 && ${active}==='file:s1/3' && ${focused}`,
      'close without activation',
    );
    await click('.tab-search-field button');
    await until(`document.querySelectorAll('.tab-result').length===10`, 'clear query');
    await js('fixture.open.value=false');
    await until(`!document.querySelector('.tab-search-pop')`, 'no leaked popup');
    await key('A', 65, 10);
    assert.equal(await js('fixture.open.value'), false);
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await js('fixture.mobile.value=true;fixture.open.value=true');
    await until(`!!document.querySelector('.sp-count-btn')`, 'mobile title');
    await js(`document.querySelector('.sp-count-btn').click()`);
    await until(ready, 'mobile switcher');
    assert.equal(await js(focused), false, 'no soft keyboard on opening');
    await search('docs/');
    await until(`document.querySelectorAll('.sp-switcher-card').length===2`, 'folder matches');
    assert.ok(await js(`document.querySelector('.sp-switcher-clear').disabled`));
    await writeScreenshot(send, 'mobile.png');
    const height=await js(`document.querySelectorAll('.sp-switcher-card')[1].offsetHeight`);
    await click('.sp-switcher-close');
    await until(`document.querySelectorAll('.sp-switcher-card').length===1`, 'close filtered result');
    assert.equal(await js(`document.querySelector('.sp-switcher-card').offsetHeight`),height,'the undo notice does not enlarge filtered cards');
    await writeScreenshot(send,'mobile-undo.png');
    await js(`document.querySelector('.tab-close-notice button').click()`);
    await until(`document.querySelectorAll('.sp-switcher-card').length===2`, 'undo in filtered results');
    await search('排版');
    await key('Enter', 13);
    await until(
      `!document.querySelector('.sp-switcher') && document.querySelector('.sp-mobile-label').textContent.includes('排版')`,
      'open search result',
    );
    await js(`document.querySelector('.sp-count-btn').click()`);
    await until(ready, 'reopen');
    assert.equal(await js(`document.querySelectorAll('.sp-switcher-card').length`), 10);
    await writeScreenshot(send, 'all-mobile.png');
    await js(`fixture.mobile.value=false`);
    await send('Emulation.setDeviceMetricsOverride',{width:1100,height:800,deviceScaleFactor:1,mobile:false});
    await until(`!!document.querySelector('.tab-search-toggle')`,'desktop tabs');
    for(const action of ['cancel','confirm']){
      await click('.tab-search-toggle');await until(focused,'search popup reopens');
      await click('.tab-search-close-all');
      await until(`!document.querySelector('.tab-search-pop') && !!document.querySelector('.confirm-close-tabs')`,'close all asks for confirmation');
      await js(`document.querySelector('.${action}-close-tabs').click()`);
      await until(`!document.querySelector('.confirm-close-tabs')`,'confirmation dismissed');
      assert.equal(await js(`document.querySelectorAll('.sp-tab').length`),action==='cancel'?10:1,'cancel keeps tabs, confirm returns to one empty tab');
    }
  },
  { plugins: [fileProbe] },
);
