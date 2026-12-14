import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
const html = String.raw`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div><script type="module">
import { createApp, h, ref } from 'vue';
import { createRouter, createMemoryHistory } from 'vue-router';
import { TooltipProvider } from 'reka-ui';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import { sessions } from '/src/core/state/sessionsSlice.ts';
import { useToasts } from '/src/ui/toast.ts';
import Single from '/src/features/sessions/SessionListAction.vue';
import Batch from '/src/features/sessions/DeleteSessionsDialog.vue';
import Busy from '/src/features/sessions/BusyDeleteDialog.vue';
import { busyDeletePrompts } from '/src/features/sessions/busyDeletion.ts';
import '/src/styles/tokens.css';
import '/src/styles/base.css';
import '/src/styles/components.css';
registerBrowserPlatform({ namespace: 'busy-test', version: 1 });
const calls = [],
  live = new Set(['working', 'other', 'idle', 'old', 'group', 'unknown']),
  fs = { hold: false };
const details = {
  busy: Array.from({length:32}, (_,i) => {const kind=['run','task','terminal','browser'][i%4]; return {kind,id:String(i),label:kind+' work +9001 more'};}),
  busy_omitted: 2,
};
const reason = 'session has running work; stop it before deleting';
const realFetch = window.fetch;
window.fetch = async (input, opts = {}) => {
  const u = new URL(String(input), location.href);
  if (!u.pathname.startsWith('/api/')) return realFetch(input, opts);
  if (u.pathname.endsWith('/folders')) return Response.json([]);
  if (u.pathname.endsWith('/conversations'))
    return Response.json({
      items: [...live].map((id) => ({
        kind: 'session',
        session: { id, name: id, updated_at: 0 },
        status: { config: {}, running: false },
      })),
      next: null,
    });
  const batch = u.pathname.endsWith('/batch-delete');
  const body = JSON.parse(opts.body || '{}');
  const ids = batch ? body.ids : [u.pathname.split('/').pop()];
  const force = batch ? body.force === true : u.searchParams.get('force') === 'true';
  calls.push({ batch, ids, force });
  if (fs.hold)
    await new Promise(
      (r) =>
        (fs.release = () => {
          fs.hold = false;
          r();
        }),
    );
  const succeeded = [],
    failed = [];
  for (const id of ids) {
    const code = id === 'group' ? 'session.has_subagents' : id === 'unknown' ? 'unknown.conflict'
      : !force && ['working', 'other'].includes(id) ? 'session.running_work'
      : force && id === 'other' ? 'session.not_settled' : null;
    if (code) failed.push({ id, status:409, code, error: code==='unknown.conflict' ? reason : 'Reworded diagnostic', details });
    else {
      succeeded.push(id);
      live.delete(id);
    }
  }
  if (batch) return Response.json({ succeeded, failed });
  if (failed.length)
    return Response.json({ error: { code: failed[0].code, message: failed[0].error, details: failed[0].details } }, { status: 409 });
  return new Response(null, { status: 204 });
};
const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/s/:id', component: { render: () => null } },
    { path: '/sessions', component: { render: () => null } },
  ],
});
await router.push('/s/working');
await sessions.loadFirst();
const dialog = ref(null),
  toasts = useToasts();
function close() {
  dialog.value = null;
}
createApp({
  render: () =>
    h(TooltipProvider, {}, () => [
      h(
        'section',
        sessions.items.value.map((row) =>
          h('button', { 'data-row': row.id, onClick: () => (dialog.value = { single: row }) }, row.name),
        ),
      ),
      h(
        'button',
        { id: 'batch', onClick: () => (dialog.value = { batch: sessions.items.value.filter((r) => r.id !== 'old') }) },
        'Bulk delete',
      ),
      dialog.value?.single
        ? h(Single, { kind: 'delete', target: dialog.value.single, onClose: close })
        : dialog.value?.batch
          ? h(Batch, { targets: dialog.value.batch, onClose: close, onDeleted: close })
          : null,
      busyDeletePrompts.value[0] ? h(Busy, { prompt: busyDeletePrompts.value[0] }) : null,
      ...toasts.value.map((t) => h('p', { class: 'result' }, t.text)),
    ]),
})
  .use(router)
  .mount('#app');
window.fixture = { calls, fs, router, live, sessions };
</script>`;
await browserFixture(html, async ({ js, until }) => {
  const click = (s) => js(`document.querySelector(${JSON.stringify(s)}).click()`);
  const wait = (s) => until(`!!document.querySelector(${JSON.stringify(s)})`, s);
  const confirm = '.modal-card button.danger',
    busy = '.busy-delete-dialog';
  async function start(selector) {
    await click(selector);
    await wait(confirm);
    await click(confirm);
  }
  await js('fixture.fs.hold=true');
  await start('[data-row=working]');
  await until('!!fixture.fs.release && !document.querySelector("[data-row=working]")', 'optimistic pending removal');
  await js('fixture.fs.release()');
  await wait(busy);
  await wait('[data-row=working]');
  assert.equal(
    await js('fixture.router.currentRoute.value.path'),
    '/s/working',
    'a refused deletion leaves the conversation open',
  );
  assert.equal(await js('document.querySelectorAll(".busy-entry").length'), 3);
  assert.match(await js('document.querySelector(".busy-sessions").textContent'), /terminal work/);
  assert.match(await js('document.querySelector(".busy-sessions small").textContent'), /另有 31 项/);
  await click(busy + ' button.ghost');
  await until('!document.querySelector(".busy-delete-dialog")', 'cancel returns');
  assert.equal(await js('fixture.calls.length'), 1);
  await start('[data-row=working]');
  await wait(busy);
  await click(busy + ' button.danger');
  await until(
    'fixture.router.currentRoute.value.path==="/sessions" && !fixture.live.has("working")',
    'force succeeds before navigation',
  );
  await js('fixture.live.add("working");fixture.sessions.refresh()');
  await wait('[data-row=working]');
  await start('#batch');
  await wait(busy);
  assert.ok(
    await js(
      '!document.querySelector("[data-row=idle]") && !!document.querySelector("[data-row=working]") && !!document.querySelector("[data-row=other]")',
    ),
  );
  assert.match(await js('document.querySelector(".busy-delete-dialog .modal-flow-title").textContent'), /2/);
  assert.match(await js('document.querySelector(".busy-delete-dialog").textContent'),/已删除 1 个会话/);
  await js('fixture.fs.hold=true');
  await click(busy + ' button.danger');
  await until('!document.querySelector("[data-row=other]")', 'force retry optimistic');
  await js('fixture.fs.release()');
  await wait('[data-row=other]');
  assert.deepEqual(await js('fixture.calls.at(-1).ids.slice().sort()'), ['other', 'working']);
  assert.equal(await js('fixture.calls.at(-1).force'), true);
  await until(
    '[...document.querySelectorAll(".result")].some(e=>e.textContent.includes("未能及时停止"))',
    'timeout leaves row and retry guidance',
  );
  await start('[data-row=unknown]');
  await wait('[data-row=unknown]');
  assert.equal(await js('!!document.querySelector(".busy-delete-dialog")'), false, 'old wording cannot grant force');
  await start('[data-row=old]');
  await until('!fixture.live.has("old")', 'legacy success');
  assert.equal(await js('!!document.querySelector(".busy-delete-dialog")'), false);
  assert.equal(await js('fixture.calls.at(-1).force'), false);
  console.log(
    'Busy deletion: optimistic rollback, cancel, confirmed force, batch partial success, timeout and unknown conflict passed',
  );
});
