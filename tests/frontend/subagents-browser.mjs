// Real chat, composer, lists, confirmations and control-plane SSE. Only the server is mocked.
import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
const html = String.raw`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>@media(max-width:899px){.mock-list{display:none}}</style><div id="app"></div><script type="module">
import { computed, createApp, h, ref, KeepAlive } from 'vue';
import { createRouter, createMemoryHistory, RouterView } from 'vue-router';
import { TooltipProvider } from 'reka-ui';
import ChatPane from '/src/features/sessions/ChatPane.vue';
import { useCompletionSeen } from '/src/features/sessions/useCompletionSeen.ts';
import SessionListRow from '/src/features/sessions/SessionListRow.vue';
import DeleteDialog from '/src/features/sessions/DeleteSessionsDialog.vue';
import ArchiveDialog from '/src/features/sessions/ArchiveSessionsDialog.vue';
import { archiveRequest, confirmArchive } from '/src/features/sessions/sessionPackages.ts';
import DataView from '/src/features/data/DataView.vue';
import { chat } from '/src/core/state/chatSlice.ts';
import { sessions } from '/src/core/state/sessionsSlice.ts';
import { sync } from '/src/core/state/syncSlice.ts';
import { installBackgroundNotify } from '/src/domain/chat/notify.ts';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import { setBackLayers, createBackLayers } from '/src/ui/backLayers.ts';
import { closeOverlayKey } from '/src/ui/composables/overlay.ts';
import { i18n } from '/src/core/i18n/index.ts';
import '/src/styles/tokens.css';
import '/src/styles/base.css';
import '/src/styles/components.css';
import '/src/styles/features.css';
import '/src/styles/layout.css';
registerBrowserPlatform({ namespace: 'subagent-fixture', version: 1 });
setBackLayers(createBackLayers(window));
window.__BUILD_ID__ = 'fixture';
i18n.setLocale('en');
const tree = new Map(),
  archives = [],
  calls = [];
let stream;
function make(id, parent_id, name, running = false) {
  tree.set(id, { id, name, parent_id, running });
}
make('root', null, 'Lead');
function detail(id) {
  const row = tree.get(id);
  const direct = [...tree.values()].filter((r) => r.parent_id === id);
  const descendants = direct.reduce((sum, c) => sum + 1 + detail(c.id).children.descendants, 0);
  return {
    session: { ...row, updated_at: Date.now(), revision: 1, tools: {}, provider: 'mock', cwd: '/tmp' },
    status: { running: row.running, phase: row.paused?'Suspended':'Idle', config: { model: 'fixture', tools: [] }, metadata: {}, last_run: row.last_run, unseen_completion: row.unseen_completion },
    parent_id: row.parent_id,
    parent_name: tree.get(row.parent_id)?.name,
    depth: row.parent_id ? (tree.get(row.parent_id)?.parent_id ? 2 : 1) : 0,
    children: { total: direct.length, running: direct.filter((r) => r.running).length, attention: direct.filter(r=>r.paused).length, descendants },
  };
}
function event(type, id, parent_id, extra) {
  stream.enqueue(new TextEncoder().encode('data: ' + JSON.stringify({ type, id, parent_id, ...extra }) + '\n\n'));
}
function settle(id, outcome) {
  const row = tree.get(id);
  row.running = false;
  row.last_run = { sequence: (row.last_run?.sequence ?? 0) + 1, outcome };
  row.unseen_completion = outcome === 'completed' ? { sequence: row.last_run.sequence, token: id + row.last_run.sequence } : null;
  event('session_run_settled', id, row.parent_id, { last_run: row.last_run, unseen_completion: row.unseen_completion });
  event('session_changed', id, row.parent_id, { status: detail(id).status });
}
const original = fetch;
window.fetch = async (input, opts = {}) => {
  const url = new URL(String(input), location.href),
    path = url.pathname.slice(4),
    id = path.split('/')[2],
    q = url.searchParams;
  if (!url.pathname.startsWith('/api/')) return original(input, opts);
  calls.push([opts.method || 'GET', path, q.toString()]);
  if (path.endsWith('/events'))
    return new Response(
      new ReadableStream({
        start(c) {
          if (path === '/events') stream = c;
          opts.signal?.addEventListener('abort', () => {
            try {
              c.close();
            } catch {}
          });
        },
      }),
      { headers: { 'content-type': 'text/event-stream' } },
    );
  if (path === '/conversations' || path === '/sessions')
    return Response.json({
      items: [...tree.keys()]
        .map(detail)
        .filter((r) => r.parent_id === (q.get('parent') || null))
        .map((r) => ({
          ...r,
          kind: 'session',
          children: { total: r.children.total, running: r.children.running, attention: 0 },
        })),
      next: null,
    });
  if (path === '/archives') return Response.json({ items: archives, total: archives.length, next: null });
  if (path === '/storage/sessions') {
    const bytes = { total: 10, history: 10, attachments: 0, shell: 0 };
    return Response.json({
      bytes,
      sessions: [...tree.values()].map((row) => ({
        ...row,
        model: 'fixture',
        bytes,
        updated_at: 1,
        messages: { user: 0, assistant: 0, tool_calls: 0 },
      })),
    });
  }
  if (path.endsWith('/prune'))
    return Response.json({ sessions: [], skipped: [], bytes: { total: 0 }, messages: 0, files: 0 });
  if (path === '/storage') return Response.json(null);
  if (path.endsWith('/archive')) {
    const count = 1 + detail(id).children.descendants;
    archives.push({
      kind: 'session_group',
      included_sessions: count,
      archive_id: 'zip',
      name: 'Lead group',
      archived_at: 1,
      original_bytes: 10,
      archive_bytes: 5,
    });
    tree.clear();
    event('session_deleted', id, null);
    return Response.json(archives[0]);
  }
  if (path.endsWith('/interrupt')) {
    settle(id, 'interrupted');
    return Response.json({});
  }
  if (path.endsWith('/completion-seen')) {
    const marker = JSON.parse(opts.body);
    const row = tree.get(id);
    if (marker.sequence === row.last_run.sequence && marker.token === row.unseen_completion?.token) {
      row.unseen_completion = null;
      event('session_changed', id, row.parent_id, { status: detail(id).status });
    }
    return new Response(null, { status: 204 });
  }
  if (path === '/sessions/' + id)
    return tree.has(id) ? Response.json(detail(id)) : Response.json({ title: 'Not found' }, { status: 404 });
  if (path.endsWith('/usage')) return Response.json({statistics:{totals:{tokens:{}},model_attempts:0}});
  if(path.endsWith('/usage/series'))return Response.json({coverage:{stream_samples:0,attempts_with_usage:0,attempts_success:0,attempts_failed:0},sampling:{truncated:false},groups:[],query:{}});
  if(path.endsWith('/usage/daily'))return Response.json({days:[],buckets:[],query:{}});
  if (path.endsWith('/tasks')) return Response.json({ tasks: [] });
  if (path === '/folders') return Response.json([]);
  return Response.json({ items: [], next: null });
};
const empty = { render: () => null };
const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/s/:id', name: 'chat', component: ChatPane },
    { path: '/sessions', name: 'sessions', component: empty },
    { path: '/new', name: 'new-chat', component: empty },
    { path: '/data', name: 'data', component: DataView },
  ],
});
await router.push('/s/root');
const target = ref(null);
const app = createApp({
  setup() {
    useCompletionSeen(computed(() => router.currentRoute.value.name === 'chat' ? router.currentRoute.value.params.id : undefined), sync.snapshotRevision);
  },
  render: () =>
    h(TooltipProvider, {}, () =>
      h('main', { class: 'sessions-split', style: 'display:flex;width:100vw;height:100dvh' }, [
        h(
          'aside',
          { class: 'mock-list', style: 'max-width:180px' },
          sessions.items.value.map((row, index) =>
            h(SessionListRow, {
              key: row.id,
              row,
              index,
              active: row.id === 'root',
              onAction: (key) => {
                if (key === 'delete') target.value = row;
              },
            }),
          ),
        ),
        h(RouterView, {}, { default: ({ Component }) => h(KeepAlive, { include: 'DataView' }, () => Component) }),
        target.value
          ? h(DeleteDialog, {
              targets: [target.value],
              onClose: () => (target.value = null),
              onArchive: () => {
                confirmArchive([target.value]);
                target.value = null;
              },
            })
          : null,
        archiveRequest.value
          ? h(ArchiveDialog, { request: archiveRequest.value, onClose: () => (archiveRequest.value = null) })
          : null,
      ]),
    ),
});
app.provide(closeOverlayKey, () => router.back());
app.use(router).mount('#app');
installBackgroundNotify((id) => router.currentRoute.value.params.id === id);
sync.start();
await sessions.loadFirst();
window.fixture = {
  router,
  settle,
  i18n,
  tree,
  sessions,
  calls,
  chat,
  spawn() {
    make('child', 'root', 'Research', true);
    make('grand', 'child', 'Review');
    event('session_changed', 'child', 'root');
  },
  pauseSibling(){make('paused','root','Review notes');tree.get('paused').paused=true;event('session_changed','paused','root');},
  drop() {
    tree.delete('grand');
    tree.delete('child');
    event('session_deleted', 'child', 'root');
  },
  remove() {
    target.value = sessions.items.value[0];
  },
};
</script>`;
await browserFixture(html, async ({ js, until, send }) => {
  const query = (s) => `document.querySelector(${JSON.stringify(s)})`;
  const wait = (s, label) => until(`!!${query(s)}`, label);
  const click = (s) => js(query(s) + '.click()');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
  await wait('.composer-input', 'root composer');
  assert.equal(
    await js('!!document.querySelector(".chatbar button[aria-label^=Return]")'),
    false,
    'desktop root has no parent arrow',
  );
  await js(
    `let e=${query('.composer-input')};e.textContent='unsent parent draft';e.dispatchEvent(new Event('input',{bubbles:true}));fixture.spawn()`,
  );
  await until('fixture.sessions.items.value[0]?.children?.total===1', 'child count updated by SSE');
  assert.deepEqual(
    await js('[...document.querySelectorAll(".mock-list [data-session-id]")].map(e=>e.dataset.sessionId)'),
    ['root'],
  );
  await click('[data-sidebar-toggle][aria-expanded=false]');
  await wait('#session-sidebar .sp-new-btn', 'side pane opens');
  if (!(await js('!!document.querySelector(".launcher-row")'))) await click('.sp-new-btn');
  await wait('[data-pin-panel=subagents]', 'subagent launcher entry');
  await js(
    'document.querySelector("[data-pin-panel=subagents]").closest(".launcher-action").querySelector(".launcher-row").click()',
  );
  await wait('[data-child-id=child]', 'direct child appears');
  assert.equal(await js('!!document.querySelector("[data-child-id=grand]")'), false);
  const stop = '[data-child-id=child] [aria-label^=Stop]';
  const dialog = '.stop-subagent-dialog';
  const interrupts = () => js(`fixture.calls.filter(([method,p])=>method==='POST' && p.endsWith('/interrupt')).map(c=>c[1])`);
  await click(stop);
  await until(`document.activeElement===${query(dialog+' [data-initial-focus]')}`, 'cancel has initial focus');
  assert.ok(await js(`${query(dialog)}.textContent.includes('Research')`));
  assert.deepEqual(await interrupts(), []);
  await click(dialog+' [data-initial-focus]');
  await until(`!${query(dialog)}`, 'cancel dismisses without interrupting');
  await click(stop);
  await wait(dialog, 'stop asks every time');
  await js('fixture.settle("child", "completed")');
  await until(`!${query(dialog)} && !${query(stop)}`, 'settled child invalidates pending confirmation');
  assert.deepEqual(await interrupts(), []);
  await js('fixture.spawn()');
  await wait(stop, 'new child run');
  await click(stop);
  await wait(dialog+' .danger', 'new run requires its own confirmation');
  await js(`{const confirm=${query(dialog+' .danger')};confirm.click();confirm.click()}`);
  assert.deepEqual(await interrupts(), ['/sessions/child/interrupt']);
  await wait('[data-child-id=child] [data-glyph=stopped]', 'interrupted child has a solid stop square');
  assert.equal(await js('!!document.querySelector("[data-child-id=child] [data-glyph=completed]")'), false);
  await js('fixture.settle("child", "completed")');
  await wait('[data-child-id=child] [data-glyph=completed]', 'only a successful settlement is unread');
  await click('[data-child-id=child] [aria-label^="Subagent actions"]');
  const openConversation = `[...document.querySelectorAll('[role=menuitem]')].find(el => el.textContent.trim()==='Open conversation')`;
  await until(`!!${openConversation}`, 'child conversation action');
  await js(`${openConversation}.click()`);
  await wait('.chatbar button[aria-label="Return to #Lead"]', 'direct parent button');
  await click('.chatbar button[aria-label="Return to #Lead"]');
  await until(
    'document.querySelector(".composer-input")?.textContent==="unsent parent draft"',
    'draft survives explicit return',
  );
  await wait('[data-child-id=child]', 'tab restored');
  assert.equal(await js('!!document.querySelector("[data-child-id=child] [data-glyph=completed]")'), false);
  assert.equal(
    await js('fixture.calls.filter(([method,p])=>method==="POST" && p.endsWith("/completion-seen")).length'),
    1,
  );
  await js('fixture.router.push("/s/grand")');
  await wait('.chatbar button[aria-label="Return to #Research"]', 'nested subagent names its immediate parent');
  await click('.chatbar button[aria-label="Return to #Research"]');
  await until('fixture.router.currentRoute.value.params.id==="child"', 'explicit parent is not browser back');
  await js('fixture.router.push("/data")');
  await until(
    '[...document.querySelectorAll(".data-row")].some(el=>el.textContent.includes("Subagent · Lead"))',
    'storage resolves the parent name',
  );
  await js('fixture.router.push("/s/root")');
  await wait('[data-child-id=child]', 'parent restored from storage');
  await js('fixture.drop()');
  await until(
    'document.querySelector(".subagent-panel")?.textContent.includes("No subagents")',
    'last deletion leaves selected empty tab',
  );
  await js('fixture.spawn()');
  await wait('[data-child-id=child]', 'SSE inserts into visible tab');
  await until('fixture.sessions.items.value[0]?.children?.total===1', 'root listing refreshed for the delete guard');
  await js('fixture.remove()');
  await wait('.modal-card button.danger:disabled', 'parent deletion blocked');
  assert.match(await js('document.querySelector(".modal-card").textContent'), /1 subagent/);
  await click('.modal-card .btn.ghost');
  await until(
    'document.querySelector(".package-content")?.textContent.includes("Entire group: 3 sessions")',
    'group count includes grandchild and owner',
  );
  await click('.modal-card button.primary');
  await until('fixture.router.currentRoute.value.name==="sessions"', 'archived parent leaves the conversation');
  assert.equal(await js('fixture.calls.filter(([m,p])=>m==="POST" && p.endsWith("/archive")).length'), 1);
  await js('fixture.router.push("/data")');
  await wait('.data-ranking [aria-label^=Archived]', 'archive tab');
  await click('.data-ranking [aria-label^=Archived]');
  await until(
    'document.querySelector(".archives li")?.textContent.includes("Session group · Includes 3 sessions")',
    'archived ZIP counts all included sessions',
  );
  console.log(
    'Subagent scopes, counts, SSE, drafts, unread, direct return, delete guard, group ZIP and storage passed',
  );
});
