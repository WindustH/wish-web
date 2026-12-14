import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

const html = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="app"></div>
<script>window.__BUILD_ID__='fixture'</script><script type="module">
import { createApp, h, ref } from 'vue';
import { TooltipProvider } from 'reka-ui';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import { chat } from '/src/core/state/chatSlice.ts';
import { sessionView } from '/src/core/api/projections.ts';
import ModelSettings from '/src/features/sessions/ModelSettings.vue';
import '/src/styles/tokens.css'; import '/src/styles/base.css'; import '/src/styles/components.css';
registerBrowserPlatform({namespace:'model-selection', version:1});
const snapshot = (model, revision) => ({
  session:{id:'s1', name:'test', provider:'mock', revision},
  status:{phase:'Running', config:{model, reasoning:{effort:'high'}}, running:true, queue_count:0},
});
const provider = {id:'mock', preset:'custom', enabled:true, reasoning_efforts:{low:1,high:2}, models:{a:{input_modalities:['image']},b:{input_modalities:['image']}}};
const mode = ref(''), previous = snapshot('a',1);
const fixture = window.fixture = {
  open: name => {mode.value = name},
  update: () => {chat.snapshot.value = sessionView(snapshot('b',2))},
};
const original = window.fetch;
window.fetch = async (input,init) => {
  const path = new URL(String(input),location.href).pathname;
  if (!path.startsWith('/api/')) return original(input,init);
  if (path === '/api/providers') return Response.json({items:[provider]});
  if (path === '/api/sessions/s1' && (!init?.method || init.method === 'GET')) {
    await new Promise(resolve=>fixture.release=resolve);
    return Response.json(previous);
  }
  throw Error('Unexpected API call: '+path);
};
chat.sessionId.value = 's1'; chat.snapshot.value = sessionView(previous);
createApp({render:()=>h(TooltipProvider,{},()=>mode.value ? h(ModelSettings, {
  ...(mode.value === 'live' ? {sessionId:'s1'} : {selection:{provider:'mock',model:'a'}}),
  onSelect: value=>fixture.selected=value, onClose:()=>{mode.value='';fixture.closed=true},
}) : null)}).mount('#app');
</script>`;

await browserFixture(html, async ({ js, send, until }) => {
  await send('Page.bringToFront');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const checkAlignment = async () => {
    const rows = await js(`Array.from(document.querySelectorAll('.mp-row'), row => ({
      selected: row.getAttribute('aria-selected'),
      vision: row.querySelector('.mp-row-vision').getBoundingClientRect().left,
      arrow: row.querySelector('.mp-row-chevron, .mp-effort-toggle').getBoundingClientRect().left,
    }))`);
    assert.equal(rows.filter(row => row.selected === 'true').length, 1);
    assert.equal(rows[0].vision, rows[1].vision, 'selection does not shift the image icon');
    assert.equal(rows[0].arrow, rows[1].arrow, 'selection does not shift the effort arrow');
  };
  const checkSelectedIcons = async () => {
    await until(`(() => {
      const row = document.querySelector('.mp-row.current');
      const label = getComputedStyle(row.querySelector('.mp-row-name')).color;
      const idle = getComputedStyle(document.querySelector('.mp-row:not(.current) .mp-row-name')).color;
      const icons = row.querySelectorAll('.mp-row-icon, .mp-row-tail svg');
      return label !== idle && icons.length === 3 && [...icons].every(icon => getComputedStyle(icon).color === label);
    })()`, 'provider, image and effort icons follow the selected model name');
  };
  const enter = async () => {
    for (const type of ['keyDown', 'keyUp']) {
      await send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : '' });
    }
  };
  await js("fixture.open('live')");
  await until("!!fixture.release && document.querySelectorAll('.mp-row').length === 2", 'session read pending');
  assert.ok(await js("!document.querySelector('.mp-search input').disabled"));
  assert.equal(await js("!!document.querySelector('.mp-root .command-status.hint')"), false, 'no routine active-run notice');
  await checkAlignment();
  await checkSelectedIcons();
  await js("document.documentElement.dataset.theme='dark'");
  await checkSelectedIcons();
  await js("document.querySelector('.mp-search input').focus()");
  await js('fixture.update()');
  await js('fixture.release()');
  await until("!document.querySelector('.command-status[role=status]')", 'stale read finished');
  assert.equal(await js("document.querySelector('.mp-row.current').dataset.choiceKey"), '["mock","b"]');
  assert.ok(await js("document.querySelector('.mp-row.current').classList.contains('highlighted')"));
  await checkAlignment();
  await checkSelectedIcons();
  await enter();
  await until("fixture.closed && !document.querySelector('.mp-root')", 'Enter on the current model closes without saving');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await js("fixture.open('draft')");
  await until("document.querySelectorAll('.mp-effort-toggle').length === 2", 'mobile rows');
  await checkAlignment();
  await js("document.querySelector('.mp-row.current .mp-effort-toggle').click()");
  await until("!!document.querySelector('.mp-row.current .mp-effort-toggle.open')", 'selected row expands');
  await checkSelectedIcons();
  await js("document.querySelectorAll('.mp-effort-toggle')[1].focus()");
  await enter();
  await until("document.querySelector('.mp-effort-pill')", 'focused effort toggle opens');
  await js("[...document.querySelectorAll('.mp-effort-pill')].find(e=>e.textContent.trim()==='Low').focus()");
  await enter();
  await until('!!fixture.selected', 'effort chosen');
  assert.deepEqual(await js('fixture.selected'), { provider: 'mock', model: 'b', reasoning_effort: 'low' });
  console.log('Passed live model revision and desktop/mobile picker keyboard ownership.');
});
