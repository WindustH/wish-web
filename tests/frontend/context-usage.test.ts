import test from 'node:test';
import assert from 'node:assert/strict';
import { contextGauge } from '@wish-web/src/features/sessions/contextUsage.ts';

test('context-usage preserves its user-facing contract', async () => {
  // Context gauge mapping: the level follows the compaction trigger (or the
  // window without one), and missing numbers leave the gauge unknown.

  let gauge = contextGauge(50_000, 200_000, 262_144);
  assert.equal(gauge.level, 'low', 'a quarter of the trigger is green');
  assert.equal(gauge.ratio, 0.25, 'ratio is measured against the trigger');
  assert.equal(gauge.scale, 262_144, 'the bar spans the model window');

  assert.equal(contextGauge(120_000, 200_000, 262_144).level, 'mid', '60% of the trigger warns');
  assert.equal(contextGauge(170_000, 200_000, 262_144).level, 'high', '85% of the trigger turns red');
  assert.equal(contextGauge(210_000, 200_000, 262_144).level, 'high', 'past the trigger stays red');

  gauge = contextGauge(100_000, null, 200_000);
  assert.equal(gauge.ratio, 0.5, 'without compaction the window is the limit');
  assert.equal(gauge.level, 'low');

  gauge = contextGauge(100_000, 180_000, null);
  assert.equal(gauge.window, null, 'an unknown window stays unknown');
  assert.equal(gauge.scale, 200_000, 'the bar leaves room past the trigger');

  assert.equal(contextGauge(null, 200_000, 262_144).level, 'unknown', 'no measured call yet');
  assert.equal(contextGauge(undefined, undefined, undefined).level, 'unknown', 'older servers report nothing');
  assert.equal(contextGauge(5_000, 0, 0).ratio, null, 'zero limits are ignored');
});
