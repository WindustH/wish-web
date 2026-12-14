import test from 'node:test';
import assert from 'node:assert/strict';
import { createSync } from '@wish-web/src/core/state/syncSlice.ts';
import type { SseOptions } from '@wish-web/src/core/api/sse.ts';
import type { SessionView } from '@wish-web/src/core/api/projections.ts';

test('stop closes the stream, cancels pending reads and ignores stale callbacks after restarting', async () => {
  const connections: SseOptions[] = [];
  const events: string[] = [];
  let closed = 0;
  let signal!: AbortSignal;
  let resolve!: (session: SessionView) => void;
  const sync = createSync({
    connect(options) {
      connections.push(options);
      return {
        pause() {},
        reconnectNow() {},
        close() {
          closed++;
        },
      };
    },
    url: (path) => 'https://fixture.test' + path,
    readSession: (_id, cancellation) => {
      signal = cancellation;
      return new Promise((done) => {
        resolve = done;
      });
    },
    emit: (topic: string, ..._payload: unknown[]) => {
      events.push(topic);
    },
  });
  const frame = (connection: SseOptions, value: unknown) =>
    connection.onFrame!({ data: JSON.stringify(value), event: '', id: '', retry: 0 });
  sync.start();
  sync.start();
  assert.equal(connections.length, 1);
  frame(connections[0]!, { type: 'session_changed', id: 'old' });
  sync.stop();
  assert.equal(closed, 1);
  assert.equal(signal.aborted, true);
  assert.equal(sync.state.value, 'reconnecting');
  sync.start();
  frame(connections[0]!, { type: 'snapshot' });
  resolve({ id: 'old' } as SessionView);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(events, []);
  frame(connections[1]!, { type: 'snapshot' });
  assert.deepEqual(events, ['sync.snapshot']);
  assert.equal(sync.snapshotRevision.value, 1);
  sync.stop();
});

test('background read failures stay silent, gone sessions are removed and invalid frames report once', async () => {
  let stream!: SseOptions;
  const events: string[] = [];
  const sync = createSync({
    connect(options) { stream = options; return { close() {}, pause() {}, reconnectNow() {} }; },
    url: (path) => path,
    readSession: async (id) => {
      throw Object.assign(new Error('read failed'), { status: id === 'gone' ? 410 : 502 });
    },
    emit: (event: string, ..._payload: unknown[]) => { events.push(event); },
  });
  const frame = (data: string) => stream.onFrame!({ data, event: 'wish', id: '', retry: 0 });
  sync.start();
  frame('');
  assert.equal(sync.protocolError.value, null);
  frame('{"type":"session_changed","id":"a"}');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(events, []);
  assert.equal(sync.protocolError.value, null);
  frame('{"type":"session_changed","id":"gone"}');
  frame('malformed');
  const firstFrameError: unknown = sync.protocolError.value;
  assert.ok(firstFrameError instanceof SyntaxError);
  frame('still malformed');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(events, ['tombstone.session']);
  assert.equal(sync.protocolError.value, firstFrameError);
  sync.stop();
  assert.equal(sync.protocolError.value, null);
});

test('only sustained foreground failure is announced and sleep resets the failure window', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  let stream!: SseOptions;
  let paused = 0, restarted = 0;
  const sync = createSync({
    connect(options) {
      stream = options;
      return { close() {}, pause() { paused++; }, reconnectNow() { restarted++; } };
    },
    url: (path) => path,
  });
  const emit = (state: 'open' | 'connecting' | 'reconnecting', err?: Error) =>
    stream.onState!({ state, attempt: 0, err, lastEventId: '' });
  const fail = () => emit('reconnecting', new TypeError('Failed to fetch'));
  try {
    sync.start();
    emit('open');
    fail();
    fail();
    t.mock.timers.tick(8_000);
    assert.equal(sync.state.value, 'reconnecting', 'elapsed time alone is insufficient');
    emit('open');
    fail();
    fail();
    fail();
    t.mock.timers.tick(2_000);
    assert.equal(sync.state.value, 'reconnecting', 'three quick failures stay quiet');
    sync.setVisible(false);
    fail();
    t.mock.timers.tick(60_000);
    sync.reconnectNow();
    assert.equal(paused, 1);
    assert.equal(restarted, 0);
    assert.equal(sync.state.value, 'reconnecting');
    sync.setVisible(true);
    sync.reconnectNow();
    assert.equal(restarted, 1);
    fail();
    fail();
    fail();
    t.mock.timers.tick(7_999);
    assert.equal(sync.state.value, 'reconnecting', 'time spent hidden does not count');
    t.mock.timers.tick(1);
    assert.equal(sync.state.value, 'disconnected');
    emit('open');
    assert.equal(sync.state.value, 'online');
  } finally {sync.stop();}
});

test('archive notifications carry exact IDs; malformed events take the snapshot recovery path', () => {
  let stream!: SseOptions;
  const events: unknown[][] = [];
  const sync = createSync({
    connect(options) { stream = options; return {close() {}, pause() {}, reconnectNow() {}}; },
    url: path => path,
    emit: (topic, ...args) => { events.push([topic, ...args]); },
  });
  const archive = (type: string, session_ids: unknown) => stream.onFrame!({event:'wish', id:'', retry:0,
    data: JSON.stringify({type, session_ids})});
  try {
    sync.start();
    for (const type of ['session_archived', 'folder_archived', 'archive_restored']) {
      events.length = 0;
      archive(type, []); archive(type, ['one','two']); archive(type, ['one',null]); archive(type, undefined);
      assert.deepEqual(events.map(([topic]) => topic), ['session.lifecycles','archives.changed','session.lifecycles','archives.changed',
        'sync.snapshot','archives.changed','sync.snapshot','archives.changed']);
      assert.deepEqual(events[0]?.[1], {ids: [], restored: type === 'archive_restored'});
      assert.deepEqual(events[2]?.[1], {ids: ['one','two'], restored: type === 'archive_restored'});
    }
  } finally {sync.stop();}
});
