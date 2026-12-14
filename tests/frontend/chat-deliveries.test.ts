import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shallowRef } from 'vue';
import { createChatDeliveries } from '@wish-web/src/core/state/chatDeliveries.ts';
import { ApiError } from '@wish-web/src/core/api/client.ts';
const deferred = () => { let resolve!: (value?: unknown) => void; const promise = new Promise<any>(r => { resolve = r; }); return { promise, resolve }; };
test('a late queue read cannot publish after switching sessions', async () => {
  const read = deferred(), sessionId = shallowRef('a');
  const state = createChatDeliveries({sessionId, options: () => ({}), scheduleRefresh() {}, requests:{
    deliveriesList: () => read.promise, moveQueuedInput: async () => {}, cancelQueuedInput: async () => {},
  }});
  const pending = state.refreshDeliveries(); state.reset(); sessionId.value = 'b';
  read.resolve({items:[{id:'a-only'}],has_more:false}); await pending;
  assert.deepEqual(state.deliveries.value, []);
});

test('queue removal rolls back transport failure and does not refill an already consumed input', async () => {
  const items = ['1', '2'].map(id => ({ id, state: 'queued' as const, mode: 'queue' as const, text: id, attachments: [] }));
  let reject!: (error: unknown) => void;
  let reads = 0;
  const moveFailure = new ApiError(409, 'request.conflict', 'target no longer queued', '', false);
  const state = createChatDeliveries({
    sessionId: shallowRef('a'),
    options: () => ({}), scheduleRefresh: () => {},
    requests: {
      deliveriesList: async () => { reads++; return { items, has_more: false }; },
      moveQueuedInput: async () => { throw moveFailure; },
      cancelQueuedInput: () => new Promise((_, fail) => { reject = fail; }),
    },
  });
  await state.refreshDeliveries();
  const removal = state.cancelQueued('1', { optimistic: true });
  assert.deepEqual(state.deliveries.value.map(item => item.id), ['2']);
  await state.refreshDeliveries();
  assert.deepEqual(state.deliveries.value.map(item => item.id), ['2']);
  reject(new TypeError('offline'));
  await assert.rejects(removal, /offline/);
  assert.deepEqual(state.deliveries.value.map(item => item.id), ['1', '2']);
  for (const code of ['request.conflict', 'session.archiving']) {
    const otherConflict = state.cancelQueued('1', { optimistic: true });
    reject(new ApiError(409, code, 'already consumed', '', false));
    await assert.rejects(otherConflict, ApiError);
    assert.deepEqual(state.deliveries.value.map(item => item.id), ['1', '2']);
  }
  const edit = state.cancelQueued('1');
  assert.deepEqual(state.deliveries.value.map(item => item.id), ['1', '2']);
  reject(new ApiError(409, 'input.delivery_consumed', 'Reworded diagnostic', '', false));
  assert.equal(await edit, false);
  assert.deepEqual(state.deliveries.value.map(item => item.id), ['2']);
  const repeat = state.cancelQueued('1');
  reject(new ApiError(409, 'input.delivery_consumed', 'No longer queued', '', false));
  assert.equal(await repeat, false);
  assert.deepEqual(state.deliveries.value.map(item => item.id), ['2']);
  assert.equal(reads, 2, 'cancellation settles from its own response');
  await assert.rejects(state.moveQueued('2', 'gone'), moveFailure);
  assert.equal(reads, 3, 'move with a stale target propagates and refreshes');
});
