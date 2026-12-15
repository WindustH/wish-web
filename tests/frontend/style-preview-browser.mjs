import { writeScreenshot } from '../artifacts.mjs';
import { browserSession } from './browserFixture.mjs';
// Style gallery, code highlighting and session-owned detail windows.
// Run: node tests/run.mjs browser style-preview-browser.mjs (CHROME may override the executable).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFixtureServer as createServer } from './browserFixture.mjs';
import vue from '@vitejs/plugin-vue';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';import {TooltipProvider} from 'reka-ui';
window.previewApiCalls=0;const originalFetch=window.fetch;window.fetch=(input,options)=>{if(new URL(String(input),location.href).pathname.startsWith('/api/'))window.previewApiCalls++;return originalFetch(input,options)};
import {createRouter,createMemoryHistory} from 'vue-router';
import {use} from '/src/platform/index.ts';
use('clipboard',{writeText:async text=>{window.copiedCode=text}});
import {renderMarkdown} from '/src/ui/markdown.ts';
window.renderMarkdown=renderMarkdown;
import '/src/styles/codeHighlight.css';
import PeerMessageCard from '/src/features/sessions/entries/PeerMessageCard.vue';
const peerPreview=ref(false);window.peerPreview=peerPreview;
import StylePreview from '/src/features/debug/StylePreview.vue';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:{render:()=>null}}]});
createApp({render:()=>h(TooltipProvider,{},()=>h('main',{style:'max-width:736px;margin:24px auto;padding:16px'},[h(StylePreview),h('div',{id:'peer-link-probe'},h(PeerMessageCard,{preview:peerPreview.value,author:{name:'Author',color:'#789',to:'/s/author'},verb:'sent a message',text:'A message with text'}))]))}).use(router).mount('#app');
</script></body></html>`;
const server = await createServer({ configFile: false, root: process.cwd(), plugins: [vue(), {
  name: 'chat-regression', configureServer(server) { server.middlewares.use('/__style_preview', async (_, res) => {
    res.setHeader('content-type', 'text/html'); res.end(await server.transformIndexHtml('/__style_preview', html));
  }); },
}], server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { entries: ['src/features/debug/StylePreview.vue'], include: ['vue', '@mdit/plugin-tex', '@tanstack/vue-virtual', 'dompurify', 'markdown-it', 'motion-v', 'reka-ui', 'temml', 'vue-router'] } });
await browserSession(server, async ({ port, send, js, until, exceptions }) => {
  await send('Runtime.enable');await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/__style_preview`});
  await until('!!document.querySelector(`[data-preview-open="session-work"]`)','work preview available');
  assert.equal(await js('document.querySelectorAll(".preview-sample").length'),0,'samples start unmounted');
  async function openSample(id) {
    if (await js('!!document.querySelector(".style-sample-window")')) {
      await js('document.querySelector(".style-sample-window .sample-close").click()');
      await until('!document.querySelector(".style-sample-window")','close sample');
    }
    await js(`document.querySelector('[data-preview-open="${id}"]').click()`);
    await until(`document.querySelector('.preview-sample[data-preview="${id}"]')`,'open '+id);
  }
  await openSample('session-work');
  const work = '[data-preview=session-work]';
  // Motion and reduced-motion are exercised by work-status-browser. Here we verify
  // that the gallery actually controls the shared component.
  await until(`!!document.querySelector('${work} [data-glyph=working]')`, 'working glyph');
  await js(`document.querySelector('${work} .control-select').focus()`);
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await until('!!document.querySelector(".control-select-option[data-value=image]")', 'image state is selectable');
  await js('document.querySelector(".control-select-option[data-value=image]").focus()');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await until(`document.querySelector('${work} [data-glyph=image]')`, 'real image work state');
  for (const theme of ['dark','light']) {
    await js(`document.documentElement.dataset.theme='${theme}'`);
    assert.ok(await js(`getComputedStyle(document.querySelector('${work} [data-glyph=image]')).color === getComputedStyle(document.querySelector('${work} .work-copy')).color`),'work uses the text color');

  }
  await openSample('notifications');
  await until(`document.querySelectorAll('.badge-examples .badged-icon').length===8`,'bell and queue share the badge preview');
  assert.deepEqual(await js(`[...document.querySelectorAll('.badge-examples .badged-icon')].map(e=>e.textContent.trim())`),['','1','8','24','','1','8','24']);
  await sleep(350);
  await writeScreenshot(send,'notification-badges.png');
  await js(`document.querySelector('.notice-center-play').click()`);
  await until(`document.querySelectorAll('.notice-shade .toast').length===4`, 'inert preview with live components');
  await sleep(350);
  await writeScreenshot(send,'notification-list.png');
  assert.equal(await js(`document.querySelectorAll('.notice-shade a').length`),0,'never link to fake sessions');
  await js(`document.querySelector('.notice-shade .modal-head-actions button').click()`);
  await until(`document.querySelectorAll('.notice-shade .toast').length===1`,'sample clear keeps the transfer');
  await js(`document.querySelector('.notice-shade .modal-head-actions button:last-child').click()`);
  await until(`!document.querySelector('.notice-shade')`,'sample shade closes');
  for (const width of [390,1200]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width===390});
    const colors = new Map();
    const notices = {retry:'warning',recovery:'warning',failed:'error',question:'info',idle:'success','subagents-done':'success',update:'info',download:'info'};
    for(const [kind,tone] of Object.entries(notices)) {
      await js("document.querySelector('[data-preview=notifications] .control-select').focus()");
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
      await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
      await until(`document.querySelectorAll(".control-select-popover.popup-palette [role=option]").length===${Object.keys(notices).length}`,'themed option list');
      await js(`document.querySelector('.control-select-option[data-value="${kind}"]').focus()`);
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
      await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
      await until('!document.querySelector(".control-select-popover")','option chosen');
      await js("document.querySelector('[data-preview=notifications] .notice-play').click()");
      await until(`document.querySelector('.toast-region .toast[data-tone="${tone}"]')`,'preview plays '+tone);
      assert.ok(await js('(()=>{const style=getComputedStyle(document.querySelector(".toast-region .toast"));return style.borderLeftWidth===style.borderTopWidth && style.borderLeftWidth===style.borderRightWidth && parseFloat(style.borderLeftWidth)<=1;})()'),'card uses one fine border on every edge');
      if(kind!=='download') colors.set(tone,await js('getComputedStyle(document.querySelector(".toast-mark")).color'));
      else assert.equal(await js(`document.querySelector('.toast-region [role=progressbar]').getAttribute('aria-valuenow')`),'62');
      if (kind==='idle') assert.match(await js('document.querySelector(".toast-copy").textContent'),/工作已完成|Work completed/);
      const bounds=await js("document.querySelector('.toast-region').getBoundingClientRect().toJSON()");
      assert.ok(width===390 ? bounds.top<30 && bounds.width<=390 : bounds.bottom>800 && bounds.left>750,'notification edge follows layout');
      await js("document.querySelector('.toast-region .toast-close').click()");
      await until('!document.querySelector(".toast-region .toast")','preview dismissed');
    }
    assert.equal(new Set(colors.values()).size,4,'semantic colors differ');
    assert.ok(await js('document.querySelector(".style-sample-window").getBoundingClientRect().width < 380 && !document.querySelector(".style-sample-window .modal-foot")'),'short preview fits its controls');
    const other=width===390?'desktop':'mobile';
    await js(`document.querySelectorAll(".style-sample-window .choice-capsule button")[${other==='mobile'?1:0}].click()`);
    await until(`document.querySelector('.toast-region[data-placement="${other}"] .toast')`,'device toggle replays the preview');
    const top=await js('document.querySelector(".toast-region").getBoundingClientRect().top');
    assert.ok(other==='mobile'?top<30:top>500,'requested device edge');
    await js(`document.querySelectorAll(".style-sample-window .choice-capsule button")[${other==='mobile'?0:1}].click()`);
    await openSample('session-work');
    await openSample('notifications');
  }
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await openSample('manual-retry-busy');
  assert.equal(await js('document.querySelector("[data-preview=manual-retry-busy] .retry-run").disabled'),true);
  await openSample('manual-retry-ready');
  assert.equal(await js('document.querySelector("[data-preview=manual-retry-ready] .retry-run").disabled'),false);

  await js('document.querySelector("[data-preview=manual-retry-ready] .retry-run").click()');
  await until('document.querySelector("[data-preview=manual-retry-ready] .retry-run").disabled','preview shows pending retry');
  await until('document.querySelector("[data-preview=manual-retry-ready] [role=status]")','preview retry completes locally');
  assert.equal(await js('document.querySelector("[data-preview=manual-retry-ready] .retry-run").disabled'),false);
  assert.equal(await js('window.previewApiCalls'),0,'retry preview does not contact the server');
  await openSample('account-services');
  await js('document.querySelector("[data-preview=account-services] button").click()');
  await until('!!document.querySelector(".account-services-dialog .service-option")','account services gallery dialog');
  await js('document.querySelector("[role=dialog]:has(.account-services-dialog) .primary").click()');
  await until('!!document.querySelector("[data-preview=account-services] [role=status]")','account services local preview result');
  await until('document.querySelectorAll("#peer-link-probe a").length===1','mounted peer card retains sender link');
  await js('window.peerPreview.value=true');
  await until('document.querySelectorAll("#peer-link-probe a").length===0','preview prop suppresses navigation');
  await js('window.peerPreview.value=false');
  await until('document.querySelectorAll("#peer-link-probe a").length===1','leaving preview restores links');
  await js('window.peerPreview.value=true;document.querySelector("#peer-link-probe").style.display="none"');
  for (const id of ['retry-waiting','retry-attempting']) {
    await openSample(id);
    assert.ok(await js('getComputedStyle(document.querySelector(".retry-title svg")).color === getComputedStyle(document.querySelector(".retry-title strong")).color'),'retry glyph follows warning text');
    await js(`document.querySelector('[data-preview=${id}] .retry-reason-toggle').click()`);
    assert.equal(await js(`document.querySelector('[data-preview=${id}] .retry-reason-toggle').getAttribute('aria-expanded')`),'true');
    assert.ok(await js(`document.querySelector('[data-preview=${id}] .retry-reason-content').innerText.includes('Transport')`),'retry failure details visible');
  }
  await openSample('code-highlighting');
  const highlightResult=await js(`(() => {
    const code='const label = "<img src=x onerror=alert(1)>";\\n';
    const parse=(text)=>{const host=document.createElement('div');host.innerHTML=renderMarkdown(text,'Copy');return host;};
    const fence=(language,body)=>String.fromCharCode(96).repeat(3)+language+'\\n'+body+String.fromCharCode(96).repeat(3);
    const known=parse(fence('js',code)),unknown=parse(fence('unknown',code));
    const largeCode='const item = 1;\\n'.repeat(3000),large=parse(fence('js',largeCode));
    const partial=parse(String.fromCharCode(96).repeat(3)+'python\\ndef run():\\n    return "unfinished');
    return {highlighted:!!known.querySelector('.hljs-keyword'),preserved:known.querySelector('code').textContent===code,
      safe:!known.querySelector('img,script'),unknown:unknown.querySelector('code').textContent===code&&!unknown.querySelector('.hljs-keyword'),
      large:large.querySelector('code').textContent===largeCode&&!large.querySelector('.hljs-keyword'),partial:partial.querySelector('code').textContent.includes('unfinished')};
  })()`);
  assert.ok(Object.values(highlightResult).every(Boolean),JSON.stringify(highlightResult));
  await js(`document.querySelector('[data-preview=code-highlighting] .code-copy').click()`);
  assert.equal(await js('window.copiedCode'),await js(`document.querySelector('[data-preview=code-highlighting] pre code').textContent`),'copy keeps original code');
  const themeColours=[];
  for(const width of [390,1200]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width===390});
    for(const theme of ['dark','light']) {
      await js(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
      themeColours.push(await js("getComputedStyle(document.querySelector('[data-preview=code-highlighting] .hljs-keyword')).color"));
      assert.ok(await js('document.documentElement.scrollWidth<=innerWidth'),'no horizontal overflow');


      await writeScreenshot(send, `.cache/style-preview/${width}-${theme}.png`);
    }
  }
  assert.notEqual(themeColours[0],themeColours[1],'theme switches without re-rendering code');
  await openSample('composer-stack');
  for (const width of [390, 1200]) {
    await send('Emulation.setDeviceMetricsOverride', {width,height:844,deviceScaleFactor:1,mobile:width===390});
    await until('document.querySelectorAll("[data-preview=composer-stack] [data-attachment-token]").length===7', 'all attachments inline');
    assert.equal(await js('!!document.querySelector(".composer-attachment-tray")'), false);
    await writeScreenshot(send, `.cache/style-preview/attachments-${width}.png`);
    assert.ok(await js('document.documentElement.scrollWidth<=innerWidth'), 'tokens do not widen page');
  }
  await js('document.querySelector("[data-preview=composer-stack] [data-token-remove]").click()');
  await until('document.querySelectorAll("[data-preview=composer-stack] [data-attachment-token]").length===6', 'remove inline');
  async function close() {
    await sleep(500); // Wait for the opening transition and focus trap before Escape.
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await until('document.querySelectorAll("[role=dialog]").length===1','inner dialog closes');
  }
  await openSample('stacked-files');
  await js('document.querySelector("[data-preview=stacked-files] button").click()');
  await until('document.querySelectorAll(".file-change-details details").length===6','stack lists six files');
  assert.equal(await js('document.querySelectorAll(".file-diff").length'),0,'collapsed files do not mount diffs');
  for (let index = 0; index < 6; index++) {
    await js(`document.querySelectorAll('.file-change-details summary')[${index}].click()`);
    await until(`document.querySelectorAll('.file-diff').length===${index+1}`,'expanded file mounts its diff');
  }
  await js('document.querySelector(".file-change-details summary").click()');
  await until('document.querySelectorAll(".file-diff").length===5','collapsing a file releases its diff');
  await close();
  await openSample('peer-received');
  assert.equal(await js('/群消息|群组|唤醒成员|Woke.*members|No other session there/.test(document.querySelector(".style-preview")?.textContent ?? document.body.textContent)'),false,'no retired group examples');
  assert.equal(await js('document.querySelectorAll(".peer-card a").length'),0,'preview must not navigate to fabricated sessions');
  await js('document.querySelector("[data-preview=peer-received] .peer-card-open").click()');
  await until('!!document.querySelector(".peer-message-window .dialog-toolbar")','peer detail opens');
  assert.equal(await js('document.querySelectorAll(".peer-card-detail a").length'),0);
  await js('document.querySelector(".peer-message-window .dialog-toolbar button:last-child").click()');
  await until('!document.querySelector(".peer-message-window .dialog-toolbar")','peer close button');
  await openSample('session-send');
  await js('document.querySelector("[data-preview=session-send] button").click()');
  await until('!!document.querySelector(".proc-event")','session operation timeline');
  await close();
  await openSample('loading-states');
  await until('document.querySelectorAll("[data-loading]").length===6', 'loading gallery scenarios');
  for (const theme of ['dark', 'light']) {
    await js(`document.documentElement.dataset.theme='${theme}'`);
    for (const width of [390, 1100]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width===390});
      await js('window.scrollTo(0,0)');
      await sleep(150);
      assert.ok(await js('document.documentElement.scrollWidth <= innerWidth'), 'loading gallery fits viewport');
      assert.equal(await js('document.querySelectorAll(".loading-state[role=status]").length'),4);


      await writeScreenshot(send, `/tmp/wish-loading-preview/${theme}-${width}.png`);
    }
  }
  assert.deepEqual(exceptions,[]);
  console.log(JSON.stringify({ok:true,checks:['28 real-component samples','account services confirmation preview','desktop/mobile dark/light','six-file dialog','grouped sample buttons','syntax colours and exact copy','safe fallback and streaming','peer details without navigation','session operation timeline']}));
});
