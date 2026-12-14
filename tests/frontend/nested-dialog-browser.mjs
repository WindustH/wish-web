import { writeScreenshot } from '../artifacts.mjs';
import { browserSession } from './browserFixture.mjs';
// Dismissing a service picker must not dismiss its containing settings window.
// Run: node tests/run.mjs browser nested-dialog-browser.mjs (CHROME may override the executable).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFixtureServer as createServer } from './browserFixture.mjs';
import vue from '@vitejs/plugin-vue';
const sleep = ms => new Promise(r => setTimeout(r, ms));
import { settings as html } from './compatFixtures.mjs';
const server = await createServer({ configFile: false, root: process.cwd(), plugins: [vue(), {
  name: 'nested-dialog-regression',
  resolveId(id) { if(id==='virtual:pwa-register') return '\0fixture-pwa-register'; },
  load(id) { if(id==='\0fixture-pwa-register') return 'export const registerSW = () => async () => {};'; }, configureServer(server) { server.middlewares.use('/__nested_dialog', async (_, res) => {
    res.setHeader('content-type', 'text/html'); res.end(await server.transformIndexHtml('/__nested_dialog', html));
  }); },
}], server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { entries: ['src/features/settings/SettingsView.vue'], include: ['vue', '@mdit/plugin-tex', '@tanstack/vue-virtual', 'dompurify', 'markdown-it', 'motion-v', 'reka-ui', 'temml', 'vue-router'] } });
await browserSession(server, async ({ port, send, js, until, exceptions }) => {
  await send('Runtime.enable');await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1200,height:844,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/__nested_dialog`});
  await until('!!document.querySelector(".image-generation-settings .provider-add")','settings loaded');
  const click=async (selector,corner=false)=>{
    const point=await js(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing '+${JSON.stringify(selector)});const r=e.getBoundingClientRect();return {x:r.x+${corner?5:"r.width/2"},y:r.y+${corner?5:"r.height/2"}};})()`);
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
    await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
  };
  const key=async key=>{
    await send('Input.dispatchKeyEvent',{type:'keyDown',key,code:key});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key,code:key});
  };
  for(const method of ['cancel','escape','back']) {
    await click('.image-generation-settings .provider-add');
    await until('!!document.querySelector(".picker-dialog input")','add service picker opens');
    await sleep(150); // Reka installs its outside-pointer listener after mount.
    if(method==='cancel') await click('.picker-dialog .modal-actions .btn.ghost');
    else if(method==='escape') await key('Escape');
    else await click('.modal-overlay',true);
    await until('!document.querySelector(".picker-dialog")','picker closes via '+method);
    await sleep(400);
    assert.equal(await js('fixture.closes.value'),0,method+' must not close settings');
    assert.ok(await js('!!document.querySelector(".native-settings[data-state=open]")'),'settings remains visible');
  }
  await click('.settings-overlay',true);
  await until('fixture.closes.value===1 && fixture.router.currentRoute.value.path==="/home"','settings still dismisses after all children close');
  await js('fixture.router.push("/settings?section=extensions&tool=image_generation")');
  await until('!!document.querySelector(".image-generation-settings .provider-add")','settings reopened');
  await click('.image-generation-settings .provider-add');
  await until('!!document.querySelector(".picker-dialog input")','picker reopens');
  await sleep(150);
  await click('[data-choice-key="fixture-image"]');
  await click('.picker-dialog .btn.primary');
  await until('!!document.querySelector(".settings-editor .image-editor") && !document.querySelector(".picker-dialog")','adding opens service editor');
  assert.equal(await js('fixture.closes.value'),1,'adding keeps settings open');
  await sleep(150);
  assert.equal(await js('document.querySelectorAll(".image-editor .account-picker button").length'),1,'required service selector has no management actions');
  await js('window.remainingSettings=document.querySelector(".native-settings");window.remainingService=document.querySelector(".settings-editor");document.querySelector(".image-editor .account-picker .control-select").focus()');
  await key('Enter');
  await until('!!document.querySelector(".control-select-option[data-value=illustrator]")','existing accounts open over service editor');
  await key('Escape');
  await until('!document.querySelector(".control-select-popover")','account choices close first');
  assert.ok(await js('remainingSettings.isConnected && remainingService.isConnected'),'ancestors survive');
  await key('Escape');
  await until('!document.querySelector(".settings-editor")','service scrim closes service editor');
  await sleep(400);
  assert.equal(await js('fixture.closes.value'),1,'service close keeps settings open');
  assert.ok(await js('!!document.querySelector(".image-generation-settings .settings-item-card, .image-generation-settings .ordered-settings-list")'),'added service remains in the draft');
  const headingBounds = selector => js(`(()=>{const el=document.querySelector(${JSON.stringify(selector)}),btn=el.querySelector('button:last-child'),h=el.getBoundingClientRect(),b=btn.getBoundingClientRect();return [h.height,b.right,b.top,getComputedStyle(el.querySelector('h2')).fontSize]})()`);
  const mainHeading=await headingBounds('.settings-detail-heading');
  await click('.image-generation-settings .settings-item-heading');
  await until('!!document.querySelector(".settings-editor-page .image-editor")','existing service opens in the right pane');
  assert.equal(await js('document.querySelectorAll("[role=dialog]").length'),1);
  assert.deepEqual(await headingBounds('.settings-subpage-heading'),mainHeading,'inline and main headers align their title size, height and close button');
  await until('!document.querySelector(".settings-footer")','inline editor owns the footer');
  assert.equal(await js('document.querySelector(".settings-subpage-heading h2").dispatchEvent(new KeyboardEvent("keydown",{key:"s",ctrlKey:true,bubbles:true,cancelable:true}))'),false,'inline save shortcut is intercepted');
  await click('.settings-editor-page .settings-subpage-heading button');
  await until('!document.querySelector(".settings-editor-page")','Back returns to the service list');
  await until('!!document.querySelector(".settings-footer")','draft remains unsaved after editor shortcut');
  await js('fixture.router.push("/settings?section=shortcuts")');
  await until('!!document.querySelector(".shortcut-settings")','dedicated shortcut settings navigation');
  assert.ok(await js('!!document.querySelector("#send-on-enter") && !document.querySelector("#browser-print")'),'browser shortcuts start behind their entry');
  await js('document.querySelectorAll(".shortcut-settings .settings-page-link")[1].click()');
  await until('!!document.querySelector("#browser-print") && !!document.querySelector("#browser-devTools")','browser shortcuts subpage');
  await click('.settings-detail .settings-heading > button');
  await until('!!document.querySelector("#send-on-enter")','return to shortcuts');
  await click('.shortcut-settings .settings-page-link');
  await until('!!document.querySelector(".keymap [data-shortcut=toggleLeftSidebar]") && !!document.querySelector(".keymap [data-shortcut=down]")','application and navigation bindings share the keymap');
  await writeScreenshot(send, 'shortcuts-desktop.png');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await until('!!document.querySelector(".keymap") && document.documentElement.clientWidth===390','mobile keymap');
  assert.ok(await js('document.documentElement.scrollWidth<=390'),'shortcut controls fit mobile widths');
  await writeScreenshot(send, 'shortcuts-mobile.png');
  assert.deepEqual(exceptions,[]);
  console.log(JSON.stringify({ok:true,checks:['cancel','Escape','child scrim','parent closes after child cleanup','add service','three dialog levels','draft retained']}));
});
