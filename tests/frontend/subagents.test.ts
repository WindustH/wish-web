import assert from 'node:assert/strict';
import test from 'node:test';
import { setBaseUrl } from '@wish-web/src/core/api/client.ts';
import { sessionChildren, sessionsList, sessionSetParent } from '@wish-web/src/core/api/endpoints.ts';
import { sessionView } from '@wish-web/src/core/api/projections.ts';
import { createSync } from '@wish-web/src/core/state/syncSlice.ts';
import { sessions } from '@wish-web/src/core/state/sessionsSlice.ts';
import { childLists, childRow } from '@wish-web/src/core/state/subagents.ts';
import { use } from '@wish-web/src/platform/index.ts';
import type { SseOptions } from '@wish-web/src/core/api/sse.ts';
const wire = (id: string, parent: string | null = null, running = false) => ({
  session: { id, name: id, parent_id: parent, updated_at: 1 },
  status: { running, config: { model: 'mock' } },
});
function memory() {
  const m = new Map<string, string>();
  use('storage', {
    get: (k) => m.get(k) ?? null,
    set: (k, v) => void m.set(k, v),
    remove: (k) => void m.delete(k),
    clear: () => m.clear(),
    keys: () => [...m.keys()],
  });
}

test('parent scopes and moves: root never adopts a child, direct lists honor tombstones, older detail reads cannot reinsert moved children', async (t) => {
  memory();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  setBaseUrl('http://127.0.0.1:1/api');
  let parent: string | null = 'p';
  const paths: string[] = [];
  let hold = false;
  let finish: (() => void) | undefined;
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, opts?: RequestInit) => {
    const u = new URL(String(input));
    paths.push(u.pathname + u.search);
    if (u.pathname.endsWith('/parent')) {
      parent = JSON.parse(String(opts?.body)).parent;
      return Response.json(wire('a', parent));
    }
    if (u.pathname.endsWith('/folders')) return Response.json([]);
    if (u.pathname.endsWith('/a')) {
      const old = wire('a', parent);
      if (hold) {
        hold = false;
        await new Promise<void>((r) => (finish = r));
      }
      return Response.json(old);
    }
    // Deliberately include out-of-scope records as if served from an old/mixed snapshot.
    return Response.json({ items: [wire('p'), wire('q'), wire('a', parent)], next: null, total: 3 });
  });
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  let stream!: SseOptions;
  const sync = createSync({
    connect: (o) => {
      stream = o;
      return { pause() {}, close() {}, reconnectNow() {} };
    },
  });
  const frame = (type: string, data: object) =>
    stream.onFrame!({ event: 'wish', data: JSON.stringify({ type, ...data }), id: '', retry: 0 });
  sync.start();
  try {
    assert.deepEqual(
      (await sessionsList()).items.map((r) => r.id),
      ['p', 'q'],
    );
    assert.equal((await sessionsList({ scope: 'all' })).items.length, 3);
    assert.deepEqual(
      (await sessionChildren('p', { start: 0, limit: 10 })).items.map((r) => r.id),
      ['a'],
    );
    assert.ok(paths.some((p) => p.includes('parent=p') && p.includes('limit=10')));
    await sessions.loadFirst();
    childLists.attach('p');
    await flush();
    assert.deepEqual(
      childLists.page.value.rows.map((r) => r.id),
      ['a'],
    );
    const move = async (to: string | null) => {
      const prev = parent;
      await sessionSetParent('a', to);
      frame('session_changed', { id: 'a', parent_id: to, previous_parent_id: prev });
      await flush();
    };
    hold = true;
    frame('session_changed', { id: 'a', parent_id: 'p' });
    await flush();
    assert.ok(finish);
    await move('q');
    finish();
    await flush();
    assert.equal(childLists.page.value.rows.length, 0);
    assert.ok(!sessions.items.value.some((r) => r.id === 'a'));
    childLists.attach('q');
    await flush();
    assert.equal(childLists.page.value.rows[0]?.id, 'a');
    await move(null);
    assert.equal(childLists.page.value.rows.length, 0);
    t.mock.timers.tick(1000);
    await flush();
    assert.ok(sessions.items.value.some((r) => r.id === 'a'));
    await move('q');
    assert.ok(!sessions.items.value.some((r) => r.id === 'a'));
    assert.equal(childLists.page.value.rows.length, 1);
    frame('session_deleted', { id: 'a', parent_id: 'q' });
    assert.equal(childLists.page.value.rows.length, 0);
    frame('snapshot', {});
    await flush();
    assert.equal(childLists.page.value.rows.length, 1, 'snapshot replaces the active child window');
    assert.equal(
      sessionView({ session: { id: 'legacy', created_by: 'not-a-parent' }, status: { config: {} } }).parent_id,
      null,
    );
  } finally {
    childLists.detach();
    sync.stop();
  }
});

test('a child row uses the same durable outcome projection as a conversation row', () => {
  const base = wire('x', 'p');
  const content = { last_run: { sequence: 17, outcome: 'completed' }, unseen_completion: { sequence: 17, token: 'opaque' } };
  const row = childRow(sessionView({ ...base, status: { ...base.status, ...content } }));
  assert.deepEqual(row.last_run, content.last_run);
  assert.deepEqual(row.unseen_completion, content.unseen_completion);
});
