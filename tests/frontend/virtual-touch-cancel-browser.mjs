// Exercise the installed TanStack patch in the real Vue scroll containers, with no backend.
import assert from 'node:assert/strict';
import { createFixtureServer, browserSession } from './browserFixture.mjs';
import vue from '@vitejs/plugin-vue';

const html = `<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
#app { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
#app > section { display: flex; flex-direction: column; min-width: 0; height: 360px; }
#app .sessions-pane { flex: 1; width: 100%; }
/* Known baseline heights isolate the single staged ResizeObserver delta from font metrics. */
#app .chat-virtual-row { height: 48px; }
#app .sl-scroll [data-index] { height: 38px; }
#app .sl-scroll .sl-heading { height: 44px; }
.sl-scroll { overflow-anchor: none; }
</style><body><main id="app"></main><script type="module">
import { createApp, h, nextTick, ref } from 'vue';
import { TooltipProvider } from 'reka-ui';
import { createRouter, createMemoryHistory } from 'vue-router';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import { chat } from '/src/core/state/chatSlice.ts';
import ChatLog from '/src/features/sessions/ChatLog.vue';
import SessionList from '/src/features/sessions/SessionList.vue';
import VirtualRows from '/src/ui/components/VirtualRows.vue';
import '/src/styles/tokens.css'; import '/src/styles/base.css'; import '/src/styles/layout.css';
import '/src/styles/components.css'; import '/src/styles/features.css';

// Select TanStack's iOS momentum path even when CI runs on desktop Chrome.
Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15' });
registerBrowserPlatform({ namespace: 'wish-virtual-touch-test', version: 1 });
const count = 100;
const sessions = Array.from({ length: count }, (_, i) => ({
  kind: 'session', session: { id: 's'+i, name: 'Session '+i, updated_at: Date.now() },
  status: { phase: 'Idle', running: false, config: {} },
}));
window.fetch = async (input) => {
  const path = new URL(String(input), location.href).pathname;
  if (path.endsWith('/conversations')) return Response.json({ items: sessions, next: null });
  if (path.endsWith('/folders')) return Response.json([]);
  throw Error('Unexpected fixture request: ' + path);
};
chat.sessionId.value = 'virtual-test';
chat.entries.value = Array.from({ length: count }, (_, i) => ({
  seq: i+1, id: i+1, created_at: 0, kind: 'assistant_message',
  payload: { content: [{ type: 'text', text: 'Reply '+i }] },
}));
const rowSize = ref(125);
const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] });
await router.push('/');
createApp({ render: () => h(TooltipProvider, {}, () => [
  h('section', [h(ChatLog, { sessionId: 'virtual-test', mobile: true })]),
  h('section', [h(SessionList)]),
  h('section', [h(VirtualRows, { count, rowSize: rowSize.value }, ({ index }) => 'Activity '+index)]),
]) }).use(router).mount('#app');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const wait = async (ready) => {
  for (let i = 0; i < 100; i++) {
    if (ready()) return true;
    await sleep(20);
  }
  return false;
};
const touch = (element, type) => element.dispatchEvent(new TouchEvent(type, { bubbles: true }));

window.fixture = {
  async resizeDuringTouch(selector, endEvent) {
    const el = document.querySelector(selector);
    if (selector === '.chatlog') el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -1 }));
    // Warm both sides of the target so mounting a new row during compensation
    // doesn't mix its initial estimate with the single staged resize.
    for (const top of [1250, 1750, 1500]) {
      el.scrollTop = top;
      await sleep(300);
    }
    const offset = el.scrollTop;
    const viewport = el.getBoundingClientRect();
    const rows = [...el.querySelectorAll('[data-index]')];
    const above = rows.find(row => row.getBoundingClientRect().bottom + 96 < viewport.top);
    const anchor = rows.find(row => row.getBoundingClientRect().top >= viewport.top);
    if (!above || !anchor) throw Error('Fixture needs a measured row above and a visible anchor in ' + selector);
    const anchorTop = anchor.getBoundingClientRect().top;
    const sizer = above.parentElement;
    const size = () => sizer.getBoundingClientRect().height;
    const height = size();
    touch(el, 'touchstart');
    const style = above.style.height;
    above.style.height = (above.offsetHeight + 96) + 'px';
    // The patched session list subtracts its held offset from its total until touchend.
    // The native document instead grows immediately but keeps the content visually anchored.
    await sleep(120);
    if (selector === ".chatlog" && !await wait(() => Math.abs(size() - height - 96) < 0.1)) {
      throw Error('ResizeObserver delta in ' + selector + ': expected +96, got ' + (size() - height));
    }
    if (Math.abs(anchor.getBoundingClientRect().top-anchorTop)>1) throw Error('held anchor moved: '+selector);
    const held = el.scrollTop;
    touch(el, endEvent);
    const immediate = el.scrollTop;
    await wait(() => el.scrollTop === 1596);
    await sleep(180);
    const settled = el.scrollTop;
    if (Math.abs(size()-height-96)>1) throw Error("sizer must reflect the resize on release: "+selector);
    const anchorShift = Math.round(anchor.getBoundingClientRect().top - anchorTop);
    above.style.height = style;
    await wait(() => Math.abs(size() - height) < 0.1);
    return { offset, held, immediate, settled, anchorShift };
  },
  async fixedRows() {
    const el = document.querySelector('.virtual-rows');
    const first = () => el.querySelector('.virtual-rows-item')?.getAttribute('aria-posinset');
    el.scrollTop = 1500;
    if (!await wait(() => first() === '10')) throw Error('VirtualRows did not mount the scrolled range');
    touch(el, 'touchstart');
    rowSize.value = 133; // 1500 × (133 / 125) = 1596, with no TanStack deferral.
    await nextTick();
    const held = el.scrollTop;
    touch(el, 'touchcancel');
    await sleep(250);
    return { held, settled: el.scrollTop, first: first(), mounted: el.querySelectorAll('.virtual-rows-item').length };
  },
};
</script></body></html>`;

export const fixturePath = '/__virtual_touch';
export const createVirtualTouchServer = (alias) => createFixtureServer({
  configFile: false,
  root: process.cwd(),
  resolve: { alias },
  plugins: [vue(), {
    name: 'virtual-touch-fixture',
    configureServer(server) {
      server.middlewares.use(fixturePath, async (_, res) => {
        res.setHeader('content-type', 'text/html');
        res.end(await server.transformIndexHtml(fixturePath, html));
      });
    },
  }],
  server: { host: '127.0.0.1', port: 0 },
});

export async function checkVirtualTouch(evaluate) {
  for (const selector of ['.chatlog', '.sl-scroll']) {
    for (const endEvent of ['touchend', 'touchcancel']) {
      const result = await evaluate(`fixture.resizeDuringTouch(${JSON.stringify(selector)}, ${JSON.stringify(endEvent)})`);
      assert.deepEqual(result, { offset: 1500, held: 1500, immediate: 1500, settled: 1596, anchorShift: 0 }, `${selector}: ${endEvent}`);
      console.log(`${selector}: ${endEvent}: ${JSON.stringify(result)}`);
    }
  }
  const { mounted, ...fixed } = await evaluate('fixture.fixedRows()');
  assert.deepEqual(fixed, { held: 1596, settled: 1596, first: '10' });
  assert.ok(mounted > 0 && mounted < 20, 'VirtualRows keeps the range bounded');
  console.log(`VirtualRows: ${JSON.stringify({ ...fixed, mounted })}`);
}

if (import.meta.main) {
  await browserSession(await createVirtualTouchServer(), async ({ port, send, js, until }) => {
    await send('Emulation.setDeviceMetricsOverride', { width: 820, height: 850, deviceScaleFactor: 1, mobile: true });
    await send('Page.navigate', { url: `http://127.0.0.1:${port}${fixturePath}` });
    await until('window.fixture && document.querySelector(".sl-scroll [data-index]")', 'touch fixture mounted');
    await checkVirtualTouch(js);
  });
}
