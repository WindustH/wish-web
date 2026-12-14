import test from 'node:test';
import assert from 'node:assert/strict';
import { chatWorkIndicator } from '@wish-web/src/features/sessions/phaseIndicator.ts';

test('phase-indicator preserves its user-facing contract', async () => {
  // Phase → indicator mapping: one live row at a time, compacting never
  // promoted to a run, interrupted honest only with a queued backlog.
  assert.equal(chatWorkIndicator({ running: true, phase: 'compacting' }), 'compacting', 'the loop is paused while compacting — no output flows, show the specific status');
  assert.equal(chatWorkIndicator({ running: true, phase: 'running' }), 'run');
  assert.equal(chatWorkIndicator({ running: true, phase: 'interrupted', queue: 3 }), 'run');
  assert.equal(chatWorkIndicator({ running: false, phase: 'compacting' }), 'compacting', 'compacting shows its own indicator, not a fake run');
  assert.equal(chatWorkIndicator({ running: false, phase: 'compacting', queue: 2 }), 'compacting');
  assert.equal(chatWorkIndicator({ running: false, phase: 'interrupted', queue: 2 }), 'stoppedResume', 'interrupted with backlog stays honest');
  assert.equal(chatWorkIndicator({ running: false, phase: 'interrupted', queue: 0 }), null, 'interrupted without queue is quiet');
  assert.equal(chatWorkIndicator({ running: false, phase: 'interrupted' }), null);
  assert.equal(chatWorkIndicator({ running: false, phase: 'idle' }), null);
  assert.equal(chatWorkIndicator({ running: false, phase: 'running' }), null, 'authoritative running phase without a live stream stays quiet (dca1b4d)');
  assert.equal(chatWorkIndicator({ running: false, phase: 'queued' }), null);
  assert.equal(chatWorkIndicator({ running: null, phase: null, queue: null }), null, 'missing snapshot is quiet');
});
