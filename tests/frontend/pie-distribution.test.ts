import test from 'node:test';
import assert from 'node:assert/strict';
import { pieDistribution } from '@wish-web/src/features/usage/pieDistribution.ts';

test('pie-distribution preserves its user-facing contract', async () => {
  for (const weights of [[], [0], [100], [99, 1], [80, 19, 1], Array(100).fill(1), [999, ...Array(20).fill(0.05)]]) {
    const items = weights.map((value, i) => ({ name: String(i), value }));
    const slices = pieDistribution(items, 'Other');
    if (!slices.length) { assert(weights.every(value => !value)); continue; }
    assert(Math.abs(slices.reduce((sum, item) => sum + item.displayShare, 0) - 1) < 1e-10);
    assert(slices.every(item => item.displayShare >= .03 - 1e-10));
    assert(slices.reduce((sum, item) => sum + Math.abs(item.share - item.displayShare), 0) <= .10000000001);
    assert.equal(slices.reduce((sum, item) => sum + item.members.length, 0), weights.filter(value => value > 0).length);
    assert(Math.abs(slices.reduce((sum, item) => sum + item.value, 0) - weights.reduce((sum, value) => sum + value, 0)) < 1e-9);
  }
  const small = pieDistribution([{ name: 'A', value: 99 }, { name: 'B', value: 1 }], 'Other');
  assert.equal(small[1].displayShare, .03);
  assert.equal(small[1].share, .01);
  assert.equal(small[1].value, 1);
  assert(pieDistribution(Array.from({ length: 100 }, (_, i) => ({ name: String(i), value: 1 })), 'Other').some(item => item.members.length > 1));
});

test('a crowded legend shows the four largest models and their combined remainder', () => {
  const counts = [10, 17, 16, 18, 15, 14, 13];
  const items = counts.map(value => ({ name: String(value), value }));
  const slices = pieDistribution(items, 'Other');
  assert.deepEqual(slices.map(s => s.name), ['18','17','16','15','Other']);
  const remainder = slices.at(-1);
  assert(remainder);
  assert.deepEqual(remainder.members.map(s=>s.value), [14,13,10]);
  assert.equal(remainder.share, 37 / 103);
  assert.equal(pieDistribution(items.slice(0,5), 'Other').length, 5);
});
