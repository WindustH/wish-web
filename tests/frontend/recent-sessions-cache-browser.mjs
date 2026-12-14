// Real mobile-home RecentSessions, browser persistence, and a gated loopback v1 API.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { browserFixture } from './browserFixture.mjs';

const tokens = { A: 'fixture-account-a', B: 'fixture-account-b' };
const received = [];
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body><div id="app"></div><script type="module">
import { createApp, h } from 'vue';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';
import { TooltipProvider } from 'reka-ui';
import RecentSessions from '/src/features/sessions/RecentSessions.vue';
import { applyConnection, connect } from '/src/core/connection.ts';
import { rememberAccount, activeAccountKey } from '/src/core/connectionAccounts.ts';
import { pairing } from '/src/core/api/pairing.ts';
import { bus } from '/src/core/bus.ts';
import { platform } from '/src/platform/index.ts';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import '/src/styles/tokens.css';
import '/src/styles/base.css';
import '/src/styles/components.css';
import '/src/styles/features.css';

const tokens = ${JSON.stringify(tokens)};
registerBrowserPlatform({ namespace: 'test-recent-sessions-cache', version: 1 });
const store = platform('storage');
if (!store.get(activeAccountKey)) {
  // Seed an ordinary saved profile. Both account switches below use production connect() and reload.
  rememberAccount({ method: 'http', address: '', token: tokens.A, identity: '', apiPort: 0, fingerprint: '' }, 'Account A');
  store.set('connection', JSON.stringify({ baseUrl: '/api', token: tokens.A }));
}
await applyConnection();
if (pairing.value.status !== 'ready') throw Error('Fixture did not pair: ' + pairing.value.status);
const empty = { render: () => null };
const router = createRouter({ history: createMemoryHistory(), routes: [
  { path: '/sessions', component: RecentSessions },
  { path: '/sessions/all', component: empty },
  { path: '/s/:id', component: empty },
] });
await router.push('/sessions');
const rows = () => Array.from(document.querySelectorAll('.recent-sessions [data-session-id]'), el => el.dataset.sessionId);
const observed = [];
let sawSkeleton = false;
new MutationObserver(() => {
  sawSkeleton ||= !!document.querySelector('.recent-sessions .chat-skeleton');
  const state = rows();
  if (JSON.stringify(state) !== JSON.stringify(observed.at(-1))) observed.push(state);
}).observe(document.querySelector('#app'), { childList: true, subtree: true });
createApp({ render: () => h(TooltipProvider, null, { default: () => h(RouterView) }) }).use(router).mount('#app');
window.fixture = {
  rows, observed,
  get sawSkeleton() { return sawSkeleton; },
  resetSkeletonTrace: () => { sawSkeleton = false; },
  home: () => router.push('/sessions'),
  switchAccount: account => connect('', tokens[account], 'Account ' + account),
  remove: id => bus.emit('tombstone.session', { id }),
  adopt: (id, parent_id) => bus.emit('session.relationship', { id, parent_id }),
};
</script></body></html>`;

const json = (res, value, status = 200) => {
  if (res.destroyed) return;
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
};
function middleware(req, res, next) {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (!url.pathname.startsWith('/api/')) return next();
  const account = Object.keys(tokens).find((key) => req.headers.authorization === `Bearer ${tokens[key]}`);
  if (!account || req.method !== 'GET' || req.headers['x-wish-api-contract'] !== '5')
    return json(res, { error: { code: 'fixture.bad_request', message: 'Invalid test request' } }, 400);
  if (url.pathname === '/api/version')
    return json(res, { name: 'wish', api_contract: 5 });
  if (url.pathname !== '/api/conversations') return json(res, {}, 404);
  received.push({
    account,
    query: Object.fromEntries(url.searchParams),
    ok: (items) => json(res, { items, next: null }),
    unavailable: () => json(res, { error: { code: 'fixture.unavailable', message: 'Fixture temporarily unavailable' } }, 503),
  });
}
async function nextRead(account, label) {
  for (let attempt = 0; attempt < 200 && !received.length; attempt++) await sleep(50);
  const read = received.shift();
  assert.ok(read, `Missing recent read: ${label}`);
  assert.equal(read.account, account, label);
  for (const [key, expected] of Object.entries({ limit: '5', order: 'desc', flat: 'true', scope: 'root' }))
    assert.equal(read.query[key], expected, `${label}: ${key}`);
  return read;
}
const before = ['a-keep', 'a-deleted', 'a-moved', 'a-four', 'a-five'];
const after = ['a-new', 'a-five', 'a-keep', 'a-extra', 'a-four'];
const afterEvents = ['a-five', 'a-extra', 'a-four'];
const privateRows = ['b-new', 'b-two'];
const items = (ids) => ids.map((id, index) => ({
  kind: 'session',
  parent: null,
  pinned: false,
  session: { id, name: `Fixture ${id}`, provider: 'fixture', revision: 1, updated_at: 1_700_000_000_000 - index },
  status: { phase: 'Idle', running: false, queue_count: 0, config: { model: 'fixture' } },
}));
const section = '.recent-sessions';
const skeleton = `${section} .chat-skeleton`;
const alert = `${section} [role="alert"]`;

await browserFixture(html, async ({ send, js, until, click }) => {
  const rowsAre = (ids, label) => until(`window.fixture && JSON.stringify(fixture.rows()) === ${JSON.stringify(JSON.stringify(ids))}`, label);
  const paint = () => js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  const noSkeleton = async (label) => {
    await paint();
    assert.equal(await js(`!!document.querySelector(${JSON.stringify(skeleton)})`), false, label);
  };
  const cold = async (label) => {
    const shell = `${section} [role="status"].chat-skeleton, ${section} [role="status"] .chat-skeleton`;
    await until(`!!document.querySelector(${JSON.stringify(shell)})`, `${label}: accessible loading skeleton`);
    const rounded = await js(`Array.from(document.querySelectorAll(${JSON.stringify(shell)})).some(el => {
      const box = el.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && parseFloat(getComputedStyle(el).borderTopLeftRadius) > 0;
    })`);
    assert.ok(rounded, `${label}: a visible, rounded loading placeholder`);
    assert.deepEqual(await js('fixture.rows()'), [], `${label}: no stale rows`);
  };
  const warm = async (ids, label) => {
    await rowsAre(ids, label);
    await noSkeleton(label);
    assert.deepEqual(await js('fixture.rows()'), ids, `${label}: rows remain visible while the network is held`);
  };
  const backHome = async () => {
    await click(`${section} .recent-all`);
    await until(`!document.querySelector(${JSON.stringify(section)})`, 'navigation actually unmounts RecentSessions');
    await js('fixture.home()');
  };
  const switchTo = (account) => js(`void fixture.switchAccount(${JSON.stringify(account)})`);

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  const initial = await nextRead('A', 'cold home');
  await cold('cold home held before first response');
  initial.ok(items(before));
  await warm(before, 'first response displays all five roots in response order');

  await js('fixture.resetSkeletonTrace()');
  await backHome();
  const failed = await nextRead('A', 'remount');
  await warm(before, 'remount shows all five cached roots before receiving network data');
  assert.equal(await js('fixture.sawSkeleton'), false, 'remount never flashes a loading skeleton');
  failed.unavailable();
  await until(`!!document.querySelector(${JSON.stringify(`${alert} button`)})`, 'server error offers explicit retry');
  await warm(before, '503 keeps the old rows visible');
  await click(`${alert} button`);
  const retry = await nextRead('A', 'user retry');
  await warm(before, 'retry keeps the old rows visible while waiting');
  await js('fixture.observed.length = 0');
  // The deleted row is absent from the new page; the moved row is no longer a root.
  retry.ok([...items(after.slice(0, 2)), { ...items(['a-moved'])[0], parent_id: 'new-parent' }, ...items(after.slice(2))]);
  await warm(after, 'fresh response replaces rather than merges the list; deleted and child rows disappear');
  assert.deepEqual(await js('fixture.observed'), [after], 'no intermediate combined or out-of-order list');
  assert.equal(await js(`document.querySelector(${JSON.stringify(alert)}) === null`), true, 'success clears the retry state');

  await send('Page.reload', { ignoreCache: true });
  const oldResponse = await nextRead('A', 'hard refresh');
  await warm(after, 'hard refresh restores the latest ordered response, not the first response');
  assert.equal(await js('fixture.sawSkeleton'), false, 'hard refresh with cache never flashes a loading skeleton');
  await js(`fixture.remove('a-keep'); fixture.adopt('a-new', 'another-parent')`);
  await warm(afterEvents, 'live deletion and relationship changes remove roots while network is pending');
  oldResponse.ok(items(after));
  const corrected = await nextRead('A', 'refresh after live membership changes');
  await warm(afterEvents, 'late old response cannot resurrect deleted or reparented rows');
  await backHome();
  const afterInvalidation = await nextRead('A', 'remount before membership refresh completes');
  await warm(afterEvents, 'a second mount cannot restore invalidated roots even before the authoritative response');
  corrected.ok(items(after));
  afterInvalidation.ok(items(afterEvents));
  await warm(afterEvents, 'authoritative result confirms new membership');

  await switchTo('B');
  const privateRead = await nextRead('B', 'same-server account B');
  await cold('new account has no A cache');
  assert.ok(await js('fixture.observed.every(rows => rows.length === 0)'), 'A rows never flash for B');
  privateRead.ok(items(privateRows));
  await warm(privateRows, 'B sees only its responses');

  await switchTo('A');
  const returnRead = await nextRead('A', 'switch back to A');
  await warm(afterEvents, 'switching back shows the latest A cache, never B or invalidated roots');
  assert.ok(await js('fixture.observed.every(rows => rows.every(id => id.startsWith("a-")))'), 'B rows never flash for A');
  returnRead.ok(items(afterEvents));
  console.log('RecentSessions: cold accessible skeleton, warm remount/reload, retry, ordered replacement, membership invalidation and account isolation passed');
}, { middleware });
