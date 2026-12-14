import assert from 'node:assert/strict';
import test from 'node:test';
import { readRunStatus, sessionView } from '@wish-web/src/core/api/projections.ts';
import { createRunAttention } from '@wish-web/src/core/state/runAttention.ts';
import { sessionStatusGlyph } from '@wish-web/src/features/sessions/sessionWorkStatus.ts';

const result = (sequence: number, token: string) => ({
  last_run: { sequence, outcome: 'completed' as const },
  unseen_completion: { sequence, token },
});

test('mobile ACK wins over a late desktop list response; only the next result can be unread', () => {
  const state = createRunAttention(() => 'instance');
  const old = result(90, 'opaque-a');
  const next = result(101, 'opaque-b');
  const delayedList = state.read();
  state.read()('s', old); // first complete read from a new device
  assert.equal(state.unread('s'), true);
  state.view('s');
  assert.equal(state.unread('s'), false);
  state.view(undefined);
  assert.equal(state.unread('s'), true, 'foreground alone is not a durable ACK');
  state.merge('s', readRunStatus({ last_run: old.last_run }));
  assert.equal(state.unread('s'), true, 'partial SSE omitting the marker does not clear');
  state.merge('s', readRunStatus({ last_run: old.last_run, unseen_completion: null }));
  delayedList('s', old);
  assert.equal(state.unread('s'), false);
  assert.equal(state.record('s', next.last_run, next.unseen_completion), true);
  state.acknowledged('s', old.unseen_completion);
  assert.equal(state.status('s').unseen_completion?.token, 'opaque-b');
  state.read()('s', sessionView({ session: { id: 's' }, status: { last_run: next.last_run, config: {} } }));
  assert.equal(state.unread('s'), false, 'a complete read without the marker clears its run');
  state.read()('s', next);
  assert.equal(state.unread('s'), false);
});

test('same ID restored at a lower sequence after targeted retirement or a reconnect gap', () => {
  let scope = 'first';
  const state = createRunAttention(() => scope);
  const before = result(100, 'archive-old');
  const restored = result(12, 'restored-new');
  assert.equal(state.record('s', before.last_run, before.unseen_completion), true);
  assert.equal(state.record('unchanged', before.last_run, before.unseen_completion), true);
  const oldRead = state.read();
  state.forget('s');
  oldRead('s', before);
  assert.deepEqual(state.status('s'), {});
  assert.equal(state.record('s', restored.last_run, restored.unseen_completion), true);
  assert.equal(state.record('unchanged', before.last_run, before.unseen_completion), false);
  state.acknowledged('s', before.unseen_completion);
  assert.equal(state.unread('s'), true);
  const beforeGap = state.read();
  state.reset();
  beforeGap('s', before);
  assert.deepEqual(state.status('s'), {});
  state.read()('s', { ...restored, unseen_completion: null });
  assert.equal(state.unread('s'), false);
  const beforeScopeSwitch = state.read();
  scope = 'second';
  beforeScopeSwitch('s', before);
  assert.deepEqual(state.status('s'), {});
});

test('phases do not invent completions or interruptions', () => {
  const glyph = (phase: 'idle' | 'suspended' | 'running' | 'compacting', outcome?: 'completed' | 'interrupted' | 'failed') =>
    sessionStatusGlyph({ phase, outcome });
  assert.equal(glyph('idle'), 'idle');
  assert.equal(glyph('suspended'), 'paused');
  assert.equal(glyph('suspended', 'interrupted'), 'stopped');
  assert.equal(glyph('idle', 'failed'), 'failed');
  assert.equal(glyph('compacting', 'completed'), 'compact');
  assert.equal(glyph('running', 'completed'), 'working');
  assert.equal(glyph('idle', 'completed'), 'idle');
  assert.equal(sessionStatusGlyph({phase:'idle',outcome:'completed',unseenCompletion:true}), 'completed');
});
