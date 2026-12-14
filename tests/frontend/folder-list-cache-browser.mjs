// Exercise the real folder list, platform storage and v1 clients without a backend.
import assert from 'node:assert/strict';
import { browserFixture, reloadFixture } from './browserFixture.mjs';

const html = `<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import { createApp, h } from 'vue';
import { createRouter, createMemoryHistory } from 'vue-router';
import { TooltipProvider } from 'reka-ui';
import { setAccessToken, setBaseUrl } from '/src/core/api/client.ts';
import { bus } from '/src/core/bus.ts';
import { sessions } from '/src/core/state/sessionsSlice.ts';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import SessionList from '/src/features/sessions/SessionList.vue';
import '/src/styles/tokens.css'; import '/src/styles/base.css'; import '/src/styles/components.css'; import '/src/styles/features.css';
registerBrowserPlatform({ namespace: 'folder-list-cache-test', version: 1 });
const folders = account => [
  { id: 'parent', name: account + ' parent', parent: null, pinned: false, created_at: 1 },
  { id: 'nested', name: account + ' nested', parent: 'parent', pinned: false, created_at: 2 },
];
const catalog = { delay: sessionStorage.getItem('holdCatalog') === 'yes', held: [] };
const requests = [];
window.fetch = (input, init) => {
  const url = new URL(input);
  const token = new Headers(init.headers).get('authorization');
  const account = token?.split(' ').at(-1);
  if (url.origin !== location.origin || !['a', 'b'].includes(account)) throw Error('Unexpected fixture request');
  if (url.pathname === '/api/folders') {
    if (catalog.delay) return new Promise(resolve => catalog.held.push(() => resolve(Response.json(folders(account)))));
    return Promise.resolve(Response.json(folders(account)));
  }
  if (url.pathname === '/api/conversations/move' && init.method === 'POST')
    return Promise.resolve(Response.json({}));
  if (url.pathname !== '/api/conversations') throw Error('Unexpected endpoint: ' + url.pathname);
  // Intentionally ignore abort in the fixture: an old response must not take over anyway.
  return new Promise(resolve => requests.push({
    account, query: Object.fromEntries(url.searchParams), signal: init.signal,
    deliver(items, next) { resolve(Response.json({ items, next })); },
    fail() { resolve(Response.json({ error: { code: 'test.failure', message: 'Fixture error' } }, { status: 503 })); },
  }));
};
function selectAccount(account) {
  sessionStorage.setItem('account', account);
  setBaseUrl(location.origin + '/api', 'fixture:' + account);
  setAccessToken(account);
}
selectAccount(sessionStorage.getItem('account') || 'a');
const router = createRouter({ history: createMemoryHistory(), routes: [
  { path: '/sessions/all', name:'all-sessions', component: { render: () => null } },
  { path: '/:pathMatch(.*)*', component: { render: () => null } },
] });
await router.push('/sessions/all');
const observed = [];
function visible() {
  return [...document.querySelectorAll('.sl-scroll [data-session-id], .sl-scroll [data-folder-id]')]
    .filter(el => !el.closest('[inert]')).map(el => el.dataset.sessionId || el.dataset.folderId);
}
new MutationObserver(() => {
  const ids = visible();
  if (JSON.stringify(ids) !== JSON.stringify(observed.at(-1))) observed.push(ids);
}).observe(document.querySelector('#app'), { childList: true, subtree: true });
createApp({ render: () => h(TooltipProvider, {}, () => h('div', { style: 'height:740px;width:390px;display:flex' }, [h(SessionList)])) }).use(router).mount('#app');
window.fixture = { sessions, catalog, folders, requests, visible, observed, selectAccount,
  remove: id => bus.emit('tombstone.session', { id }),
  archive: id => bus.emit('session.lifecycles', { ids:[id], restored:false }),
  childUpdate: id => bus.emit('upsert.session', { id, body:{ id, parent_id:'other-conversation' } }),
  path: () => Array.from(document.querySelectorAll('.sl-path button[data-drop-place]:not(.sl-path-root)'), el => el.textContent.trim()),
};
</script></body></html>`;

const session = (id, parent) => ({
  kind: 'session', parent, pinned: false,
  session: { id, name: id, revision: 1, updated_at: Date.now() },
  status: { phase: 'Idle', running: false, config: { model: 'fixture' }, metadata: {} },
});
const folder = (account, id, parent) => ({
  kind: 'folder', folder: { id, name: `${account} ${id}`, parent, pinned: false, created_at: 1 },
});
const view = '#app .sl-scroll';
const skeleton = `${view} .sl-skeleton[role="status"] .chat-skeleton`;
const settled = 'window.fixture && !fixture.sessions.loading.value';
const frame = 'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))';

await browserFixture(html, async ({ send, js, until, click }) => {
  let nextIndex = 0;
  const call = (source) => js(`fixture.${source}`);
  const read = async (account, { place, query, tag, cursor = '0' } = {}) => {
    const index = nextIndex++;
    await until(`window.fixture && fixture.requests.length > ${index}`, `request ${index} for ${place || query || tag || 'root'}`);
    const actual = await call(`requests[${index}].query`);
    assert.deepEqual(actual, {
      limit: '30', order: 'desc', start: cursor, scope: query || tag ? 'all' : 'root',
      ...(place && { folder: place }), ...(query && { query }), ...(tag && { tag }),
    });
    assert.equal(await call(`requests[${index}].account`), account);
    return {
      reply: (rows, next = null) => call(`requests[${index}].deliver(${JSON.stringify(rows)},${JSON.stringify(next)})`),
      fail: () => call(`requests[${index}].fail()`),
      aborted: () => call(`requests[${index}].signal.aborted`),
    };
  };
  const shows = (ids, message) => until(`window.fixture && JSON.stringify(fixture.visible()) === ${JSON.stringify(JSON.stringify(ids))}`, message);
  const warm = async (ids, path, message) => {
    await shows(ids, message);
    await js(frame);
    assert.deepEqual(await call('path()'), path, `${message}: breadcrumb`);
    assert.equal(await js(`!!document.querySelector(${JSON.stringify(skeleton)})`), false, `${message}: no skeleton`);
  };
  const cold = (label) => until(`!!document.querySelector(${JSON.stringify(skeleton)})`, label);
  const enter = (id) => click(`${view} [data-folder-id="${id}"] .sl-row`);
  const open = (id) => call(`sessions.open(${JSON.stringify(id)})`);
  const row = id => session(id, 'parent');
  const nest = folder('a', 'nested', 'parent');
  const firstPage = [nest, ...['a-keep', 'a-delete', 'a-archive', 'a-move'].map(row)];
  const preview = ['nested', 'a-keep', 'a-delete', 'a-archive', 'a-move'];

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const root = await read('a');
  await cold('cold root skeleton');
  await root.reply([folder('a', 'parent', null)]);
  await shows(['parent'], 'root renders folder');
  await enter('parent');
  const parent = await read('a', { place: 'parent' });
  await cold('first visit to a directory has a skeleton');
  await parent.reply(firstPage, 'fresh-cursor');
  await warm(preview, ['a parent'], 'fresh parent listing');
  await js('void fixture.sessions.loadMore()');
  const pageTwo = await read('a', { place: 'parent', cursor: 'fresh-cursor' });
  await pageTwo.reply([row('a-keep'), row('a-page-two')]);
  await shows([...preview, 'a-page-two'], 'fresh cursor appends, deduplicating the overlap');

  await enter('nested');
  const stale = await read('a', { place: 'nested' });
  await cold('cold nested folder');
  await click('.sl-up');
  const warmParent = await read('a', { place: 'parent' });
  await warm(preview, ['a parent'], 'return restores the same folder first page while revalidating');
  assert.equal(await call('sessions.loadMore()'), false, 'a cached preview does not authorize old pagination');
  assert.equal(await stale.aborted(), true, 'changing folder aborts old request');
  await stale.reply([session('stale-child', 'nested')]);
  await call(`childUpdate('unrelated-child')`);
  assert.equal(await warmParent.aborted(), false, 'an unrelated child update does not pre-empt the active read');
  await warmParent.fail();
  await until(`!!document.querySelector('${view} [role="alert"] button')`, 'refresh failure offers retry');
  await warm(preview, ['a parent'], '503 keeps rows and path');
  await click(`${view} [role="alert"] button`);
  const retry = await read('a', { place: 'parent' });
  await retry.reply([nest, row('a-move'), row('a-keep'), row('a-new'), row('a-delete'), row('a-archive')]);
  const updated = ['nested', 'a-move', 'a-keep', 'a-new', 'a-delete', 'a-archive'];
  await warm(updated, ['a parent'], 'retry replaces all rows in server order');

  await call(`sessions.setQuery('words')`);
  const search = await read('a', { query: 'words' });
  await cold('search cannot borrow the folder preview');
  await search.reply([session('search-only', 'nested')]);
  await warm(['search-only'], [], 'search is global');
  await call(`sessions.setTagFilter('star')`);
  const tag = await read('a', { query: 'words', tag: 'star' });
  await tag.reply([session('tag-only', null)]);
  await shows(['tag-only'], 'tag search is global and independent');
  await js(`fixture.sessions.setQuery(''); fixture.sessions.setTagFilter('')`);
  const unfiltered = await read('a', { place: 'parent' });
  await warm(updated, ['a parent'], 'clearing filters restores the unfiltered preview, not search results');
  await js(`fixture.remove('a-delete'); fixture.archive('a-archive'); void fixture.sessions.move(['a-move'], null)`);
  const moved = await read('a', { place: 'parent' });
  const remaining = ['nested', 'a-keep', 'a-new'];
  await warm(remaining, ['a parent'], 'known delete/archive/move remove rows immediately');
  assert.equal(await unfiltered.aborted(), true);
  await open('nested');
  const nested = await read('a', { place: 'nested' });
  await nested.reply([session('nested-old', 'nested')]);
  await warm(['nested-old'], ['a parent', 'a nested'], 'nested folder saves its own rows and path');
  await open('parent');
  const afterRemoval = await read('a', { place: 'parent' });
  await warm(remaining, ['a parent'], 'off-screen cache cannot resurrect known removals before fresh response');
  await moved.reply(firstPage);
  await afterRemoval.reply([nest, row('a-keep'), row('a-new')]);
  await until(settled, 'authoritative parent read completed');
  await open('nested');
  const beforeReload = await read('a', { place: 'nested' });
  await warm(['nested-old'], ['a parent', 'a nested'], 'warm nested visit');
  await beforeReload.reply([session('nested-old', 'nested')]);
  await until(settled, 'nested visit settles before reload');

  await js(`sessionStorage.setItem('holdCatalog', 'yes')`);
  await reloadFixture({send, js, until});
  nextIndex = 0;
  const reloaded = await read('a', { place: 'nested' });
  await warm(['nested-old'], ['a parent', 'a nested'], 'reload restores nested rows and breadcrumbs even with both APIs held');
  assert.equal(await call('catalog.held.length'), 1);
  await js(`fixture.catalog.delay = false; fixture.catalog.held.shift()(); sessionStorage.removeItem('holdCatalog')`);
  await reloaded.reply([]);
  await until(`document.querySelector('${view} .sl-state.hint') && (${settled})`, 'authoritative empty response replaces the stale preview');
  await shows([], 'empty result contains no stale rows');

  await js('void fixture.sessions.refresh()');
  const oldAccount = await read('a', { place: 'nested' });
  await js('fixture.observed.length = 0; fixture.selectAccount("b")');
  const bRoot = await read('b');
  await cold('same-server account B is cold');
  assert.equal(await oldAccount.aborted(), true, 'switching accounts aborts the previous request');
  await oldAccount.reply([session('a-late-account', 'nested')]);
  await bRoot.reply([folder('b', 'parent', null)]);
  await shows(['parent'], 'B root');
  await enter('parent');
  const bParent = await read('b', { place: 'parent' });
  await cold('account B cannot read A preview under the same folder ID');
  assert.ok(await call(`observed.every(ids => !ids.some(id => id.startsWith('a-') || id === 'nested-old'))`));
  await bParent.reply([row('b-private')]);
  await warm(['b-private'], ['b parent'], 'B gets only its rows and path');

  await js('fixture.observed.length = 0; fixture.selectAccount("a")');
  const backA = await read('a', { place: 'nested' });
  await warm([], ['a parent', 'a nested'], 'switch back restores A known-empty folder without a skeleton');
  assert.ok(await call('observed.every(ids => !ids.includes("b-private"))'), 'account B never flashes after switching back');
  await backA.reply([]);
  await until(settled, 'final reconciliation completes');
  console.log('Folder list cache: hydration, paths, pagination, filters, stale responses, invalidations and account isolation passed');
});
