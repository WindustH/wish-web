import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

// Deliberately leave session and catalog reads unresolved while the user picks.
const html = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="app"></div>
<script>window.__BUILD_ID__='fixture'</script><script type="module">
import { createApp, h, ref } from 'vue';
import { TooltipProvider } from 'reka-ui';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import { chat } from '/src/core/state/chatSlice.ts';
import { sessionView, providerView } from '/src/core/api/projections.ts';
import { platform } from '/src/platform/index.ts';
import { getConnectionScope } from '/src/core/connectionScope.ts';
import { sessionSelectionChange } from '/src/features/sessions/useSessionSelection.ts';
import { readModels } from '/src/core/provider-catalog.ts';
import { useModelCatalog, verifiedChoice } from '/src/domain/providers/useModelCatalog.ts';
import { setBaseUrl } from '/src/core/api/client.ts';
import { bus } from '/src/core/bus.ts';
import ModelSettings from '/src/features/sessions/ModelSettings.vue';
import ReasoningSettings from '/src/features/sessions/ReasoningSettings.vue';
import '/src/styles/tokens.css'; import '/src/styles/base.css'; import '/src/styles/components.css';
registerBrowserPlatform({namespace:'cached-picker', version:1});
const provider = {id:'mock', preset:'custom', display_name:'Test', enabled:true, model_list:'openai_models', models:{}};
const a = { id:'a', reasoning_efforts:{low:'low',high:'high'}, reasoning_required:true };
const b = { id:'b', max_output_tokens:4321, default_reasoning_effort:'low', reasoning_efforts:{low:'low',max:'max'} };
const session = {id:'s1', name:'test', provider:'mock', revision:17};
const config = {model:'a', reasoning:{effort:'high',summary:'auto'},max_output_tokens:987};
function snapshot() {return {session:{...session}, status:{phase:'Idle', config:{...config}, running:false,queue_count:0}}}
const picker = ref(''), catalog = useModelCatalog(false), patches = [], polls = [], lists = [], reads = [];
const original = window.fetch;
window.fetch = async (input,init) => {
  const path = new URL(String(input),location.href).pathname;
  if (!path.startsWith('/api/')) return original(input,init);
  if (path === '/api/providers') {
    await new Promise(resolve=>polls.push(resolve));
    return Response.json({items:[provider]});
  }
  if (path === '/api/providers/mock/models') {
    const items = await new Promise(resolve=>lists.push(resolve));
    return Response.json({items,next_cursor:null});
  }
  if (path === '/api/sessions/s1' && init.method === 'PATCH') {
    const value = JSON.parse(init.body);
    patches.push({match:new Headers(init.headers).get('if-match'), ...value});
    Object.assign(config,value.config);session.revision++;
    return Response.json(snapshot());
  }
  if (path === '/api/sessions/s1') {
    const before = snapshot();
    await new Promise(resolve=>reads.push(resolve));
    return Response.json(before);
  }
  throw Error('Unexpected API call: '+path);
};
const stored = providerView(provider);
const seed = readModels(stored);
lists.shift()([a]);
await platform('responseCache').write(getConnectionScope()+'\\nmodel-catalog',[{provider:stored,models:await seed}]);
chat.sessionId.value='s1';chat.snapshot.value=sessionView(snapshot());
createApp({render:()=>h(TooltipProvider,{},()=>picker.value ? h(picker.value==='model'?ModelSettings:ReasoningSettings,{
  sessionId:'s1',onClose:()=>picker.value='',
}) : null)}).mount('#app');
window.fixture = {
  polls, lists, reads, patches, a, b, catalog, picker, verifiedChoice, sessionSelectionChange,
  remember:()=>{window.shown = catalog.groups.value},
  invalidate:()=>bus.emit('configuration.changed',{}),
  switchAccount:()=>setBaseUrl('/api','different-account'),
};
</script>`;

await browserFixture(html, async ({ js, until, send }) => {
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await js("fixture.picker.value='model'");
  await until(
    "fixture.polls.length===1 && fixture.reads.length===1 && document.querySelector('.mp-row.current')",
    'cached model',
  );
  assert.equal(await js("getComputedStyle(document.querySelector('.mp-root')).visibility"), 'visible');
  assert.equal(await js("!!document.querySelector('[role=status]')"), false);
  assert.equal(await js("!!fixture.verifiedChoice('mock','a')"), false, 'disk data does not bypass ID validation');
  await js("fixture.remember(); document.querySelector('.mp-search input').focus()");
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight' });
  await until("document.querySelector('.mp-flyout')", 'cached effort menu');
  await js('fixture.polls.shift()()');
  await until('fixture.lists.length===1', 'live list requested');
  await js('fixture.lists.shift()([fixture.a])');
  await until("!!fixture.verifiedChoice('mock','a')", 'live hit verified');
  assert.ok(
    await js("shown===fixture.catalog.groups.value && !!document.querySelector('.mp-flyout')"),
    'identical refresh did not replace groups or close menu',
  );
  await js("fixture.picker.value='effort'");
  await until(
    `document.querySelector('[data-choice-key="effort:low"]') && fixture.polls.length===1`,
    'standalone cached effort',
  );
  assert.equal(await js("!!document.querySelector('[role=status]')"), false);
  await js(`document.querySelector('[data-choice-key="effort:low"]').click()`);
  await until('fixture.patches.length===1 && !fixture.picker.value', 'save effort before refresh');
  assert.deepEqual(await js('fixture.patches[0]'), {
    match: '17',
    provider: 'mock',
    config: { model: 'a', reasoning: { effort: 'low', summary: 'auto' }, max_output_tokens: 987 },
  });
  await js("fixture.picker.value='model'");
  await until("document.querySelector('.mp-row.current') && fixture.reads.length===3", 'reopen during refresh');
  assert.equal(await js('fixture.polls.length'), 1, 'two pickers share one pending request');
  await js('fixture.polls.shift()()');
  await until('fixture.lists.length===1', 'changed list requested');
  await js('fixture.lists.shift()([{...fixture.a,reasoning_efforts:{low:1,high:2,xhigh:3}},fixture.b])');
  await until("document.querySelectorAll('.mp-row').length===2", 'new model appears without reopening');
  await js("document.querySelector('.mp-search input').focus()");
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight' });
  await until("document.querySelector('.mp-flyout')?.textContent.includes('Extra High')", 'updated effort list');
  await js("document.querySelectorAll('.mp-row')[1].click()");
  await until(
    'fixture.patches.length===2 && !fixture.picker.value',
    'verified choice needs no second list or session read',
  );
  assert.equal(await js("!!fixture.sessionSelectionChange('s1')"), false, 'composer released even with pending reads');
  assert.deepEqual(await js('fixture.patches[1]'), {
    match: '18',
    provider: 'mock',
    config: { model: 'b', reasoning: { effort: 'low', summary: 'auto' }, max_output_tokens: 4321 },
  });
  assert.deepEqual(await js('[fixture.polls.length,fixture.lists.length,fixture.reads.length]'), [0, 0, 3]);
  await js('fixture.invalidate()');
  assert.equal(await js("!!fixture.verifiedChoice('mock','b')"), false, 'configuration invalidates verified IDs');
  await js('fixture.switchAccount();fixture.polls.shift()()');
  assert.equal(await js('fixture.catalog.groups.value.length'), 0, 'old account cannot repopulate new account');
  console.log(
    'Cached model and effort picks work during held reads; stable refresh, live updates and scope reset passed.',
  );
});
