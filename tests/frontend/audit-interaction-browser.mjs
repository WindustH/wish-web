import assert from "node:assert/strict";
import { loadConfigFromFile } from "vite";
import { browserFixture } from "./browserFixture.mjs";

// Only the app's CSS transform is needed, not PWA, asset generation, or a backend.
const { config } = await loadConfigFromFile({
  command: "serve",
  mode: "development",
});
const css = { name: "wish-css", config: () => ({ css: config.css }) };
const wave = Buffer.alloc(3244);
wave.write('RIFF'); wave.writeUInt32LE(wave.length - 8, 4);
wave.write('WAVEfmt ', 8); wave.writeUInt32LE(16, 16);
wave.writeUInt16LE(1, 20); wave.writeUInt16LE(1, 22);
wave.writeUInt32LE(16000, 24); wave.writeUInt32LE(32000, 28);
wave.writeUInt16LE(2, 32); wave.writeUInt16LE(16, 34);
wave.write('data', 36); wave.writeUInt32LE(wave.length - 44, 40);
let audioRanges = 0;
function middleware(req, res, next) {
  if (req.url !== '/api/__offline.wav') return next();
  res.setHeader('Content-Type', 'audio/wav');
  res.setHeader('Accept-Ranges', 'bytes');
  const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
  let start = 0, end = wave.length - 1;
  if (range) {
    start = Number(range[1]);
    end = Math.min(Number(range[2] || end), end);
    if (start > end) { res.statusCode = 416; return res.end(); }
    audioRanges++;
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${start}-${end}/${wave.length}`);
  }
  res.setHeader('Content-Length', end - start + 1);
  return res.end(wave.subarray(start, end + 1));
}
const html = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';
import {TooltipProvider} from 'reka-ui';
import {createRouter,createMemoryHistory} from 'vue-router';
import {i18n} from '/src/core/i18n/index.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {useErrorReports} from '/src/ui/errorDialog.ts';
import InfoHint from '/src/ui/components/InfoHint.vue';
import Modal from '/src/ui/components/Modal.vue';
import VirtualRows from '/src/ui/components/VirtualRows.vue';
import SessionBlobPreview from '/src/features/sessions/SessionBlobPreview.vue';
import SessionCommandPalette from '/src/features/sessions/SessionCommandPalette.vue';
import '/src/styles/tokens.css';
import '/src/styles/base.css';
import '/src/styles/components.css';
import '/src/styles/features.css';
registerBrowserPlatform({namespace:'interaction-fixture',version:1});
i18n.setChoice('en');
const report = useErrorReports();
const open = ref(false), palette = ref(false), media = ref(false);
const fixture = {open,palette,media,report,providers:0,playback:0,exitAnimation:null,closed:false};
const problem = () => Response.json({}, {status:503});
const blob = {id:'a'.repeat(64),name:'offline.wav',mime_type:'audio/wav',version:'stable',byte_count:3244,linked:false,available:true};
window.fetch = async (target, options) => {
  const { pathname } = new URL(target);
  if (pathname === '/api/providers' && options.method === 'GET')
    return ++fixture.providers === 1 ? problem() : Response.json({items:[]});
  if (pathname.endsWith('/meta')) return Response.json(blob);
  if (pathname.endsWith('/playback') && options.method === 'POST')
    return ++fixture.playback === 1 ? problem() : Response.json({path:'/__offline.wav',expires_at:Math.floor(Date.now()/1000)+120});
  throw new Error('Unexpected request in fixture: ' + pathname);
};
const router = createRouter({history:createMemoryHistory(),routes:[{path:'/',component:{render:()=>null}}]});
await router.push('/');
createApp({setup(){return () => h(TooltipProvider,{},()=>h('main',[
  h('button',{id:'primary',class:'btn primary'},'Primary'),
  h('button',{id:'danger',class:'btn danger solid'},'Danger'),
  h(InfoHint,{label:'Info',text:'Information'}),
  h(InfoHint,{label:'Option hint',text:'Not a separate tab stop',focusable:false}),
  h('p',{id:'dialog-font',class:'modal-flow-title'},'Dialog heading'),
  h('p',{id:'page-font',style:'font:var(--page-heading)'},'Page heading'),
  h('div',{class:'sl-row'},h('span',{id:'title-line',class:'sl-name'},'Session row')),
  h(VirtualRows,{count:3,label:'Items'},{default:({index})=>'Item '+index}),
  h(Modal,{title:'Session panel',open:open.value,contentClass:'session-window',onClose:()=>{
    fixture.closed=true;open.value=false;
  }}),
  palette.value ? h(SessionCommandPalette,{modelSelection:{provider:'fixture',model:'fixture'},onClose:()=>palette.value=false}) : null,
  media.value ? h(SessionBlobPreview,{session:'test',blob,name:blob.name}) : null,
]));}}).use(router).mount('#app');
window.fixture = fixture;
</script>`;

await browserFixture(
  html,
  async ({ js, until, send }) => {
    for (const selector of ["#primary", "#danger", ".info-hint"]) {
      await send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Tab",
        code: "Tab",
      });
      await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "Tab",
        code: "Tab",
      });
      const focusStyle = await js(`(() => {
      const target = document.querySelector(${JSON.stringify(selector)});
      const css = getComputedStyle(target);
      return [document.activeElement === target && target.matches(':focus-visible'), css.outlineStyle, css.outlineWidth, css.outlineOffset];
    })()`);
      assert.deepEqual(focusStyle, [true, "solid", "1px", "-1px"], selector);
    }
    assert.equal(
      await js(`document.querySelector('[aria-label="Option hint"]').tabIndex`),
      -1,
    );
    const sizing = `['#dialog-font','#page-font','#title-line'].map((selector,i)=>parseFloat(
    getComputedStyle(document.querySelector(selector))[i===2?'lineHeight':'fontSize']))`;
    assert.deepEqual(await js(sizing), [15, 17, 20]);
    await js(`document.documentElement.style.setProperty('--text-size','1.5')`);
    assert.deepEqual(await js(sizing), [22.5, 25.5, 30]);
    const nodes = (await send("Accessibility.getFullAXTree")).nodes;
    const ax = nodes.find(
      (node) => node.role?.value === "list" && node.name?.value === "Items",
    );
    assert.ok(ax, "virtual list named Items");
    // Chromium may retain an ignored layout wrapper in the full tree. Only count exposed nodes.
    const byId = new Map(nodes.map((node) => [node.nodeId, node]));
    const children = (node) =>
      (node.childIds ?? []).flatMap((id) => {
        const child = byId.get(id);
        return child.ignored ? children(child) : [child.role.value];
      });
    assert.deepEqual(children(ax), ["listitem", "listitem", "listitem"]);

    await js("fixture.open.value = true");
    await until(
      `document.querySelector('.session-window')?.dataset.state === 'open'`,
      "open desktop session panel",
    );
    // Check notification on the animation-end frame, not elapsed wall time on a loaded runner.
    await js(`new Promise(resolve => {
    const panel = document.querySelector('.session-window');
    panel.addEventListener('animationend', event => {
      if (event.target !== panel || event.animationName !== 'session-panel-out') return;
      queueMicrotask(() => resolve(fixture.exitAnimation = [event.animationName, fixture.closed]));
    });
    panel.querySelector('button').click();
    setTimeout(() => resolve(null), 1200);
  })`);
    assert.deepEqual(await js("fixture.exitAnimation"), [
      "session-panel-out",
      true,
    ]);
    await until(
      `!document.querySelector('.session-window') && !document.querySelector('.modal-overlay')`,
      "closed panel and scrim removed",
    );

    await js("fixture.palette.value = true");
    await until(
      `!!document.querySelector('.session-commands input')`,
      "start-page palette",
    );
    await js(`(() => {
    const input = document.querySelector('.session-commands input');
    input.value = 'model missing';
    input.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
    await until(
      `document.querySelector('.command-feedback[role=alert]')?.textContent.includes('complete model catalog')`,
      "catalog failure on new-session palette",
    );
    assert.equal(
      await js(`!!document.querySelector('.command-feedback:not(.error)')`),
      false,
    );
    await js(`document.querySelector('.command-feedback button').click()`);
    await until(
      `fixture.providers === 2 && document.querySelector('.command-feedback:not(.error)')?.textContent.includes('No matches')`,
      "successful retry with no matches",
    );
    assert.equal(
      await js(`!!document.querySelector('.command-feedback[role=alert]')`),
      false,
    );
    await js("fixture.palette.value = false;fixture.media.value = true");
    await until(
      `!!document.querySelector('.blob-preview [role=alert] button')`,
      "media playback grant error shown inline",
    );
    assert.equal(
      await js("fixture.report.value.length"),
      0,
      "passive loading never opens a global error",
    );
    await js(`document.querySelector('.blob-preview [role=alert] button').click()`);
    await until(
      `fixture.playback === 2 && document.querySelector('.blob-preview audio')?.readyState >= 1`,
      "audio blob available after local inline retry",
    );
    assert.equal(
      await js(`!!document.querySelector('.blob-preview [role=alert] button')`),
      false,
    );
    assert.equal(await js(`document.querySelector('.blob-preview audio').preload`), 'metadata');
    assert.ok(audioRanges > 0, 'audio preview still supports browser byte-range requests');
  },
  { plugins: [css], middleware },
);
