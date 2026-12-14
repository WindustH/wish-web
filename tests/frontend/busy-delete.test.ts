import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError, setBaseUrl } from '@wish-web/src/core/api/client.ts';
import { sessionDelete, sessionsBatchDelete } from '@wish-web/src/core/api/endpoints.ts';
import { classifyDeleteFailure } from '@wish-web/src/features/sessions/busyDeletion.ts';
const reason = 'The diagnostic wording is arbitrary';
const running = 'session.running_work';
test('deletion preserves busy details, and only explicit retries send force', async (t) => {
  const busy = [{ kind: 'terminal', id: 'pty-2', label: 'terminal' }];
  const calls: unknown[] = [];
  setBaseUrl('http://127.0.0.1:1/api');
  t.mock.method(globalThis, 'fetch', async (input: URL, opts: RequestInit) => {
    const url = new URL(input);
    calls.push([opts.method, url.pathname + url.search, opts.body && JSON.parse(String(opts.body))]);
    if (calls.length === 1)
      return Response.json(
        { error: { code: running, message: reason, details: { busy, busy_omitted: 0 } } },
        { status: 409 },
      );
    if (opts.method === 'DELETE') return new Response(null, { status: 204 });
    return Response.json({ succeeded: ['b'], failed: [] });
  });
  await assert.rejects(sessionDelete('a/b'), (e: unknown) => {
    assert.ok(e instanceof ApiError);
    assert.deepEqual(classifyDeleteFailure(e), {
      kind: 'busy',
      entries: busy,
      extra: 0,
    });
    return true;
  });
  await sessionDelete('a/b', undefined, true);
  await sessionsBatchDelete(['a', 'b']);
  await sessionsBatchDelete(['b'], undefined, true);
  assert.deepEqual(calls, [
    ['DELETE', '/api/sessions/a%2Fb', undefined],
    ['DELETE', '/api/sessions/a%2Fb?force=true', undefined],
    ['POST', '/api/sessions/batch-delete', { ids: ['a', 'b'] }],
    ['POST', '/api/sessions/batch-delete', { ids: ['b'], force: true }],
  ]);
});
test('only a coded, well-formed busy conflict offers force; count uses busy_omitted, never label', () => {
  const busy = Array.from({ length: 32 }, (_, i) => ({
    kind: 'task',
    id: String(i),
    label: i === 31 ? 'command +999 more' : 'command',
  }));
  assert.deepEqual(classifyDeleteFailure({ status: 409, code: running, details: { busy, busy_omitted: 2 } }), {
    kind: 'busy',
    entries: busy.slice(0, 3),
    extra: 31,
  });
  for (const details of [
    { busy },
    { busy, busy_omitted: -1 },
    { busy, busy_omitted: 0.5 },
    { busy: [...busy, null], busy_omitted: 1 },
    { busy: [], busy_omitted: 1 },
  ]) {
    assert.deepEqual(classifyDeleteFailure({ status: 409, code: running, details }), { kind: 'other' });
  }
  const error = 'session has running work; stop it before deleting';
  for (const [status, code, kind] of [
    [409, 'session.has_subagents', 'group'],
    [409, 'session.not_settled', 'other'],
    [409, 'server.conflict', 'other'],
    [409, undefined, 'other'],
    [403, running, 'other'],
  ] as const) {
    const response = { status, code, error, details: { busy, busy_omitted: 2 } };
    assert.deepEqual(classifyDeleteFailure(response), { kind });
  }
});
