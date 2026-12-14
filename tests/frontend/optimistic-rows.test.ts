import assert from 'node:assert/strict';
import test from 'node:test';
import { createOptimisticRows } from '@wish-web/src/core/state/optimisticRows.ts';

test('same-row writes settle in order without undoing newer local intent', async () => {
  let row = { id: 'x', pinned: false, name: 'Original' };
  const edits = createOptimisticRows<typeof row>();
  const writes: string[] = [];
  let failFirst!: (reason: Error) => void;
  const accept = (next: typeof row) => { row = next; };
  const first = edits.run(
    ['x'],
    (value) => ({ ...value, pinned: true }),
    () => new Promise<typeof row>((_, fail) => {
      writes.push('pin');
      failFirst = fail;
    }),
    accept,
  );
  const second = edits.run(
    ['x'],
    (value) => ({ ...value, pinned: false }),
    async () => { writes.push('unpin'); return { ...row, pinned: false }; },
    accept,
  );
  const rename = edits.run(
    ['x'],
    (value) => ({ ...value, name: 'Updated' }),
    async () => { writes.push('rename'); return { ...row, name: 'Updated' }; },
    accept,
  );
  assert.deepEqual(edits.project(row), { ...row, pinned: false, name: 'Updated' });
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(writes, ['pin']);
  failFirst(Error('offline'));
  await assert.rejects(first, /offline/);
  assert.deepEqual(edits.project(row), { ...row, pinned: false, name: 'Updated' });
  await Promise.all([second, rename]);
  assert.deepEqual(writes, ['pin', 'unpin', 'rename']);
  assert.equal(edits.project(row), row);
});
