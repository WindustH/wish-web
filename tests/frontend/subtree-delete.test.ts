import assert from 'node:assert/strict';
import test from 'node:test';
import { validDeletePreview } from '@wish-web/src/features/sessions/subtreeDeletion.ts';
import { setBaseUrl } from '@wish-web/src/core/api/client.ts';
import { sessionDeletePreview, sessionDeleteSubtree } from '@wish-web/src/core/api/endpoints.ts';
const p = {
  root_id: 'branch/a',
  name: 'Branch',
  revision: ' r=+/~&#? ',
  included_sessions: 2,
  busy: [],
  busy_omitted: 0,
};
test('a subtree preview must describe this exact root and a valid scope before confirmation', () => {
  assert.ok(validDeletePreview(p, p.root_id));
  for (const v of [
    { ...p, root_id: 'other' },
    { ...p, revision: ' ' },
    { ...p, included_sessions: 0 },
    { ...p, included_sessions: 1.5 },
    { ...p, busy_omitted: undefined },
    { ...p, busy_omitted: -3 },
  ])
    assert.ok(!validDeletePreview(v, p.root_id));
  assert.ok(
    !validDeletePreview({ ...p, busy: [{ kind: 'task', id: 't', label: 'work', session_name: 'Child' }] }, p.root_id),
  );
});
test('DELETE sends the opaque preview revision unchanged for the selected id, without force or archive', async (t) => {
  setBaseUrl('http://127.0.0.1:1/api');
  const calls: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (u: URL, o: RequestInit) => {
    calls.push(new URL(u));
    return o.method === 'GET' ? Response.json(p) : new Response(null, { status: 204 });
  });
  const preview = await sessionDeletePreview(p.root_id);
  await sessionDeleteSubtree(preview);
  assert.equal(calls[0]?.pathname, '/api/sessions/branch%2Fa/delete-preview');
  assert.equal(calls[1]?.pathname, '/api/sessions/branch%2Fa');
  assert.deepEqual(Object.fromEntries(calls[1]!.searchParams), { recursive: 'true', revision: p.revision });
});
