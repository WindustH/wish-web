import test from 'node:test';
import assert from 'node:assert/strict';
import { lineOptions, type PlotSeries } from '@wish-web/src/features/usage/chartOptions.ts';
import type { SeriesOption } from 'echarts';

const style = { foreground: '#fff', muted: '#aaa', line: '#333', surface: '#222', font: 'sans-serif', colors: ['blue'], heat: [] };
const plot = (series: PlotSeries[]) => lineOptions(series, style, 'en', 'Token/s').series as SeriesOption[];

test('decode scatter removes extreme spikes without rewriting stored samples', () => {
  const points: PlotSeries['points'] = [[0, 40], [1, 41], [2, 42], [3, 43], [4, 44], [5, 10000], [6, null], [7, NaN]];
  const original = structuredClone(points);
  const [chart] = plot([{ key: 'decode', label: 'Decode', scatter: true, points }]);
  assert.equal(chart.type, 'scatter');
  assert.deepEqual(chart.data, original.slice(0, 5));
  assert.deepEqual(points, original);
});

test('ordinary usage lines preserve gaps and empty or single-sample plots remain valid', () => {
  const points: PlotSeries['points'] = [[1000, 2], [2000, null]];
  assert.deepEqual(plot([{ key: 'tokens', label: 'Tokens', points }])[0].data, points);
  assert.deepEqual(plot([{ key: 'empty', label: 'Empty', scatter: true, points: [] }])[0].data, []);
  assert.deepEqual(plot([{ key: 'one', label: 'One', scatter: true, points: [[1000, 42, 1000]] }])[0].data, [[1000, 42, 1000]]);
});

test('quota plots retain zero, reset and negative balances without clipping', () => {
  const points: PlotSeries['points'] = [[1, 2], [2, 0], [3, 100]];
  const raw = [{ key: 'quota', label: 'weekly', points }];
  const quota = lineOptions(raw, style, 'en', '%', undefined, 'percent');
  assert.equal((quota.yAxis as { max: number }).max, 100);
  assert.deepEqual((quota.series as SeriesOption[])[0].data, points);
  const balance = lineOptions(raw, style, 'en', 'USD', undefined, 'amount');
  assert.equal((balance.yAxis as { min: (v: {min: number}) => number }).min({min: -4}), -4);
});
