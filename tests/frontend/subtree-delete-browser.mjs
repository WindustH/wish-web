// A real Subagents row menu and both delete dialogs. All destructive requests end in this fixture.
import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
const html = String.raw`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div><script type="module">
import { createApp, h, ref } from 'vue';
import { createRouter, createMemoryHistory } from 'vue-router';
import { TooltipProvider } from 'reka-ui';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import Panel from '/src/features/sessions/SessionSubagents.vue';
import Single from '/src/features/sessions/SessionListAction.vue';
import Tree from '/src/features/sessions/TreeDeleteDialog.vue';
import Busy from '/src/features/sessions/BusyDeleteDialog.vue';
import { treeDeleteRequest } from '/src/features/sessions/subtreeDeletion.ts';
import { busyDeletePrompts } from '/src/features/sessions/busyDeletion.ts';
import { bus } from '/src/core/bus.ts';
import { i18n } from '/src/core/i18n/index.ts';
import '/src/styles/tokens.css';
import '/src/styles/base.css';
import '/src/styles/components.css';
registerBrowserPlatform({ namespace: 'tree-delete', version: 1 });
i18n.setLocale('en');
const ids = new Map([
  ['parent', null],
  ['chosen', 'parent'],
  ['sibling', 'parent'],
  ['grand', 'chosen'],
]);
const calls = [];
const state = { busy: false, legacy: false, scope: 'parent', hideChildren: false };
const name = (id) => (id === 'chosen' ? 'Chosen child' : id === 'grand' ? 'Busy grandchild' : id);
const children = (id) => [...ids.keys()].filter((k) => ids.get(k) === id);
const members = (id) => [id, ...children(id).flatMap(members)];
const rev = (id) => ' v/+&?#=' + JSON.stringify(members(id));
const observed = (id) =>
  state.busy && members(id).includes('grand')
    ? [{ session_id: 'grand', session_name: name('grand'), kind: 'task', id: 'cmd', label: 'sleep 60' }]
    : [];
const problem = (code, details=null, status = 409) => Response.json({ error: { code, message:'Reworded backend detail', details } }, { status });
const native = fetch;
window.fetch = async (input, opts = {}) => {
  const u = new URL(String(input), location.href);
  if (!u.pathname.startsWith('/api/')) return native(input, opts);
  const id = decodeURIComponent(u.pathname.split('/')[3] || ''),
    q = u.searchParams;
  calls.push({ path: u.pathname, method: opts.method, q: Object.fromEntries(q) });
  if (u.pathname.endsWith('/delete-preview'))
    return state.legacy || !ids.has(id)
      ? problem('request.not_found', null, 404)
      : Response.json({
          root_id: id,
          name: name(id),
          included_sessions: members(id).length,
          revision: rev(id),
          busy: observed(id),
          busy_omitted: observed(id).length ? 2 : 0,
        });
  if (opts.method === 'DELETE') {
    if (q.has('force')) throw Error('unexpected force');
    if (q.has('recursive')) {
      if (!ids.has(id) || q.get('revision') !== rev(id))
        return problem('session.tree_changed');
      if (observed(id).length)
        return problem('session.running_work', { busy: observed(id), busy_omitted: 3 });
    } else if (children(id).length) return problem('session.has_subagents');
    for (const gone of members(id).reverse()) {
      const parent_id = ids.get(gone);
      ids.delete(gone);
      bus.emit('tombstone.session', { id: gone, parent_id });
    }
    return new Response(null, { status: 204 });
  }
  if (u.pathname === '/api/sessions')
    return Response.json({
      items: children(q.get('parent')).map((k) => ({
        session: { id: k, name: name(k), parent_id: ids.get(k), revision: 1, updated_at: 1 },
        status: { config: { model: 'fixture' }, running: false },
        children: { total: state.hideChildren ? 0 : children(k).length, running: 0, attention: 0 },
      })),
      next: null,
    });
  if (u.pathname === '/api/folders') return Response.json([]);
  return Response.json({ items: [], next: null });
};
const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/s/:id', name: 'chat', component: { render: () => null } }],
});
await router.push('/s/parent');
const target = ref(null);
createApp({
  render: () =>
    h(TooltipProvider, {}, () => [
      h(Panel, { session: 'parent' }),
      h(
        'button',
        {
          id: 'delete-root',
          onClick: () =>
            (target.value = {
              id: 'parent',
              kind: 'session',
              name: 'parent',
              children: { total: children('parent').length },
            }),
        },
        'Delete parent',
      ),
      target.value ? h(Single, { kind: 'delete', target: target.value, onClose: () => (target.value = null) }) : null,
      treeDeleteRequest.value
        ? h(Tree, { request: treeDeleteRequest.value, onClose: () => (treeDeleteRequest.value = null) })
        : null,
      busyDeletePrompts.value[0] ? h(Busy, { prompt: busyDeletePrompts.value[0] }) : null,
    ]),
})
  .use(router)
  .mount('#app');
window.fixture = { ids, calls, state, rev, refresh: () => bus.emit('sync.snapshot') };
</script>`;
await browserFixture(html, async ({ js, until, click }) => {
  const T = '.tree-delete-dialog';
  const wait = async (selector) => until(`!!document.querySelector(${JSON.stringify(selector)})`, selector);
  const deletes = () => js(`fixture.calls.filter(c=>c.method==='DELETE')`);
  async function open(id) {
    await click('[data-child-id="' + id + '"] button[aria-haspopup=menu]');
    await wait('.menu-pop .menu-danger');
    await js('document.querySelector(".menu-pop .menu-danger").click()');
  }
  const ready = () => wait(T + ' button.danger:not(:disabled)');
  const refresh = () => click(T + ' .modal-actions button:last-child');
  await wait('[data-child-id=chosen]');
  await js('fixture.state.busy=true');
  await open('chosen');
  await wait('.member-list');
  assert.match(await js('document.querySelector(".member-list").textContent'), /Busy grandchild.*sleep 60/);
  assert.match(await js('document.querySelector(".tree-delete-dialog").textContent'), /\+2 more/);
  assert.equal((await deletes()).length, 0);
  await js('fixture.state.busy=false');
  await refresh();
  await ready();
  assert.match(
    await js('document.querySelector(".tree-delete-dialog").textContent'),
    /Chosen child.*Descendants: 1.*Total including this session: 2.*cannot be undone/s,
  );
  await js('fixture.state.busy=true');
  await click(T + ' button.danger');
  await wait('.member-list');
  assert.match(await js('document.querySelector(".tree-delete-dialog").textContent'), /\+3 more/);
  assert.ok(
    await js(
      `!document.querySelector('.busy-delete-dialog,.tree-delete-dialog button.danger') && fixture.ids.size===4`,
    ),
  );
  await js('fixture.state.busy=false');
  await refresh();
  await ready();
  const revision = await js('fixture.rev("chosen")');
  await js('fixture.ids.delete("grand");fixture.ids.set("replacement","chosen")');
  await click(T + ' button.danger');
  await until(
    `document.querySelector('.tree-delete-dialog [role=alert]')?.textContent.includes('Review again before deleting')`,
    'stale scope',
  );
  assert.equal((await deletes()).length, 2);
  assert.ok(await js(`!document.querySelector('.tree-delete-dialog button.danger') && fixture.ids.size===4`));
  await refresh();
  await ready();
  assert.equal((await deletes()).length, 2, 'review does not submit');
  await click(T + ' button.danger');
  await until(
    `!document.querySelector('.tree-delete-dialog') && !document.querySelector('[data-child-id=chosen]')`,
    'deleted only selected branch',
  );
  assert.deepEqual(await js('[...fixture.ids.keys()]'), ['parent', 'sibling']);
  const writes = await deletes();
  assert.deepEqual(
    writes.map((r) => r.path),
    Array(3).fill('/api/sessions/chosen'),
  );
  assert.deepEqual(
    writes.map((r) => r.q.revision),
    [revision, revision, ' v/+&?#=["chosen","replacement"]'],
  );
  await js('fixture.state.legacy=true');
  await click('#delete-root');
  await wait(T + ' [role=alert]');
  assert.equal((await deletes()).length, 3);
  assert.ok(await js(`!document.querySelector('.tree-delete-dialog button.danger')`));
  await click(T + ' button.ghost');
  // A row observed as a leaf grows a child between listing and deletion. The refusal must
  // open preview, never just resend with recursive=true or force=true.
  await open('sibling');
  await wait('#session-list-action');
  await js('fixture.ids.set("new","sibling");fixture.state.legacy=false');
  await click('button[form=session-list-action]');
  await ready();
  assert.equal((await deletes()).length, 4);
  assert.deepEqual((await deletes()).at(-1).q, {});
  await click(T + ' button.ghost');
  assert.ok(await js('fixture.ids.has("new") && fixture.ids.has("sibling")'));
  console.log(
    'Recursive deletion: busy grandchild before/after preview; equal-count replacement invalidates confirmation; parent and sibling survive; 404 and leaf race fail closed',
  );
});
