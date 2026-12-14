// Exercise actual hash history, the mobile page sentinel and the parent Subagents panel together.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import vue from '@vitejs/plugin-vue';
import { createFixtureServer } from '../frontend/browserFixture.mjs';
const html = String.raw`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div><script type="module">
import { createApp, h, ref } from 'vue';
import { TooltipProvider } from 'reka-ui';
import { RouterView } from 'vue-router';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import { router } from '/src/router.ts';
import { useMobileBackNavigation } from '/src/features/shell/useMobileBackNavigation.ts';
import { useIsMobile } from '/src/ui/composables/useMedia.ts';
import { i18n } from '/src/core/i18n/index.ts';
import '/src/styles/tokens.css';
import '/src/styles/base.css';
import '/src/styles/components.css';
import '/src/styles/features.css';
import '/src/styles/layout.css';
registerBrowserPlatform({ namespace: 'history-test', version: 1 });
i18n.setLocale('en');
const parents = { A: null, B: 'A', C: 'B', other: null },
  names = { A: 'Parent', B: 'Child', C: 'Grandchild', other: 'Other' };
const wire = (id) => ({
  session: { id, name: names[id], parent_id: parents[id], revision: 1, tools: {} },
  status: { config: { model: 'fixture' }, running: false, metadata: {} },
  parent_id: parents[id],
  parent_name: names[parents[id]],
  children: { total: ['A', 'B'].includes(id) ? 1 : 0, running: 0, attention: 0 },
});
const historyRows = Array.from({ length: 35 }, (_, i) => ({
  record: { sequence: i + 1, recorded_at: i },
  content: {
    kind: 'message',
    value: {
      id: i + 1,
      message: {
        User: { content: [{ Text: { text: 'Message ' + (i + 1) + ' : ' + 'Reading location. '.repeat(15) } }] },
      },
    },
  },
}));
const real = fetch;
window.fetch = async (input, opts = {}) => {
  const url = new URL(String(input), location.href);
  if (!url.pathname.startsWith('/api/')) return real(input, opts);
  const p = url.pathname.slice(4),
    id = p.split('/')[2];
  let result = { items: [], next: null };
  if (p.endsWith('/events'))
    return new Response(
      new ReadableStream({
        start(c) {
          opts.signal?.addEventListener('abort', () => c.close());
        },
      }),
    );
  if (p === '/sessions/' + id) result = wire(id);
  else if (p === '/conversations' || p === '/sessions')
    result = {
      items: (url.searchParams.has('parent')
        ? [url.searchParams.get('parent') === 'A' ? 'B' : 'C']
        : ['A', 'other']
      ).map(wire),
      next: null,
    };
  else if (p === '/folders') result = [];
  else if (p.endsWith('/history') && id === 'A' && !url.searchParams.has('after'))
    result = { items: [...historyRows].reverse(), next: null };
  else if (p.endsWith('/tasks')) result = { tasks: [] };
  return Response.json(result);
};
const app = createApp({
  setup() {
    useMobileBackNavigation(router, useIsMobile(), () => '/sessions');
    return () =>
      h(TooltipProvider, {}, () =>
        h('main', { class: 'shell mobile', style: 'width:100vw;height:100dvh' }, [h(RouterView)]),
      );
  },
});
app.use(router);
await router.isReady();
app.mount('#app');
window.fixture = { router };
</script>`;
const reading = (el) => {
  const y = el.getBoundingClientRect().top;
  const node = [...el.querySelectorAll('.chat-virtual-row')].find(
    (row) => row.getBoundingClientRect().bottom > y && row.offsetHeight > 0,
  );
  return {
    seq: node?.querySelector('[data-seq]')?.getAttribute('data-seq'),
    inset: Math.round((node?.getBoundingClientRect().top || 0) - y),
    top: el.scrollTop,
  };
};
async function exercise(browser, port, mode) {
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  });
  try {
    const url = 'http://127.0.0.1:' + port + '/__review';
    p.setDefaultTimeout(6000);
    await p.goto(url + '#/sessions/all', { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => window.fixture);
    await p.locator('#session-list [data-session-id=A] .sl-row').tap();
    await p.locator('.composer-input').fill('draft for A');
    await p.locator('.composer-input').blur();
    const chat = p.locator('.chatlog');
    await p.waitForFunction(() => document.querySelector('.chatlog')?.scrollTop > 1000);
    await chat.evaluate((el) => {
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true }));
      el.scrollTop = el.scrollHeight / 2;
      return el.scrollTop;
    });
    await openSubagents(p);
    await p.locator('[data-child-id=B] .subagent-open').waitFor();
    const beforeReading = await chat.evaluate(reading);
    await enterChild(p, 'B');
    await p.waitForURL(/#\/s\/B$/);
    await p.getByRole('button', { name: 'Return to #Parent' }).waitFor();
    const before = await p.evaluate(() => ({ ...history.state }));
    assert.equal(before.back, '/s/A');
    if (mode === 'native') {
      await openSubagents(p);
      await enterChild(p, 'C');
      await p.getByRole('button', { name: 'Return to #Child' }).waitFor();
      await p.evaluate(() => history.back());
      await p.locator('#session-sidebar [data-child-id=C]').waitFor();
      assert.equal(await p.evaluate(() => history.state.position), before.position);
      // The top sheet consumes Back first, without leaving B.
      await p.evaluate(() => history.back());
      await p.locator('#session-sidebar').waitFor({ state: 'detached' });
      assert.equal(new URL(p.url()).hash, '#/s/B');
      await p.evaluate(() => history.back());
    } else {
      await p.reload({ waitUntil: 'domcontentloaded' });
      await p.getByRole('button', { name: 'Return to #Parent' }).tap();
    }
    await p.waitForURL(/#\/s\/A$/);
    assert.equal(
      await p.evaluate(() => history.state.position),
      before.position - 1,
      'back returns to original entry, not a pushed duplicate',
    );
    await p.locator('#session-sidebar [data-child-id=B]').waitFor();
    assert.equal(await p.locator('.composer-input').innerText(), 'draft for A');
    await p.waitForFunction(({ seq, inset }) => {
      const el = document.querySelector('.chatlog');
      const row = el.querySelector('[data-seq="' + seq + '"]')?.closest('.chat-virtual-row');
      return row && Math.abs(row.getBoundingClientRect().top - el.getBoundingClientRect().top - inset) < 4;
    }, beforeReading);
    await p.evaluate(() => history.back());
    await p.locator('#session-sidebar').waitFor({ state: 'detached' });
    assert.equal(new URL(p.url()).hash, '#/s/A');
    if (mode === 'native') await p.evaluate(() => history.back());
    else await p.getByRole('button', { name: 'Back', exact: true }).tap();
    await p.waitForURL(/#\/sessions\/all$/);
    assert.equal(
      await p.evaluate(() => history.state.position),
      before.position - 2,
      'root returns to original list entry',
    );
  } finally {
    await p.close();
  }
}
async function openSubagents(p) {
  await p.locator('[data-sidebar-toggle][aria-expanded=false]').tap();
  await p.locator('#session-sidebar .launcher-row').filter({ hasText: 'Subagents' }).tap();
}
async function enterChild(p, id) {
  // A row tap previews the transcript; its menu navigates to the actual chat.
  await p.locator(`[data-child-id=${id}] [aria-label^="Subagent actions"]`).tap();
  await p.getByRole('menuitem', { name: 'Open conversation' }).tap();
}
async function direct(browser, port, button) {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    await p.goto(`http://127.0.0.1:${port}/__review#/s/B`, { waitUntil: 'domcontentloaded' });
    const back = p.getByRole('button', { name: 'Return to #Parent' });
    await back.waitFor();
    const before = await p.evaluate(() => history.state.position);
    if (button) await back.tap();
    else await p.evaluate(() => history.back());
    await p.waitForURL(/#\/s\/A$/);
    assert.equal(await p.evaluate(() => history.state.position), before, 'direct link replaces the child');
    await p.evaluate(() => history.back());
    await p.waitForURL(/#\/sessions$/);
    await p.evaluate(() => fixture.router.push('/s/other'));
    await p.evaluate(() => fixture.router.push('/s/B'));
    await p.getByRole('button', { name: 'Back', exact: true }).tap();
    await p.waitForURL(/#\/s\/other$/);
  } finally {
    await p.close();
  }
}
const pw = createRequire(import.meta.url)(process.env.WISH_PLAYWRIGHT || 'playwright');
const cacheDir = await mkdtemp(join(tmpdir(), 'wish-subagent-history-'));
const server = await createFixtureServer({
  cacheDir,
  root: process.cwd(),
  configFile: false,
  server: { host: '127.0.0.1', port: 0 },
  plugins: [
    vue(),
    {
      name: 'history-fixture',
      resolveId(id) {
        if (id === 'virtual:pwa-register') return '\0fixture-sw';
      },
      load(id) {
        if (id === '\0fixture-sw') return 'export const registerSW=()=>async()=>{}';
      },
      configureServer(server) {
        server.middlewares.use('/__review', async (_, res) => {
          res.setHeader('content-type', 'text/html');
          res.end(await server.transformIndexHtml('/__review', html));
        });
      },
    },
  ],
});
try {
  await server.listen();
  const port = server.httpServer.address().port;
  for (const engine of ['webkit', 'chromium']) {
    const b = await pw[engine].launch(
      engine === 'chromium' ? { executablePath: process.env.CHROME || '/usr/bin/google-chrome-stable' } : {},
    );
    try {
      for (const mode of ['native', 'button']) await exercise(b, port, mode);
      for (const button of [true, false]) await direct(b, port, button);
      console.log(
        engine,
        b.version(),
        '390×844: list→A→B→C, layer priority, native/button Back, reload, reading anchor, draft, non-parent origin and direct links passed',
      );
    } finally {
      await b.close();
    }
  }
} finally {
  await server.close();
  await rm(cacheDir, { recursive: true, force: true });
}
