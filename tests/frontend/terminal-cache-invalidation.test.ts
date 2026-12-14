import test from 'node:test';
import assert from 'node:assert/strict';
import { bus } from '@wish-web/src/core/bus.ts';
import type { CachedTerminalView } from '@wish-web/src/features/sessions/terminalLifetime.ts';

test('a session tombstone disposes only the removed session’s parked renderer, once', async () => {
  globalThis.window = new EventTarget() as Window & typeof globalThis;
  const { stashTerminalView, takeTerminalView } = await import('@wish-web/src/features/sessions/terminalLifetime.ts');
  const removed: string[] = [];
  const makeView = (session: string) =>
    ({
      session,
      engine: 'xterm',
      slot: { remove() {} },
      view: { dispose: () => removed.push(session) },
      callbacks: {},
    }) as unknown as CachedTerminalView;
  const other = makeView('other');
  stashTerminalView(makeView('removed'));
  stashTerminalView(other);
  bus.emit('tombstone.session', { id: 'removed' });
  bus.emit('tombstone.session', { id: 'removed', parent_id: 'parent' });
  assert.deepEqual(removed, ['removed']);
  assert.equal(takeTerminalView('removed', 'xterm'), undefined);
  assert.equal(takeTerminalView('other', 'xterm'), other);
});
