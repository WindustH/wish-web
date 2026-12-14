import test from 'node:test';
import assert from 'node:assert/strict';
import { chartData } from '@wish-web/src/core/usage/normalize.ts';
import { i18n } from '@wish-web/src/core/i18n/index.ts';
import { fmtTokens } from '@wish-web/src/core/util/fmt.ts';
import type { UsageBucket, UsageSeriesResponse } from '@wish-web/src/core/usage/types.ts';
import { calendarOptions as calendarChart, lineOptions as lineChart } from '@wish-web/src/features/usage/chartOptions.ts';

// ECharts exposes extension-defined components as unknown. Narrow the actual chart
// options here, not in the production renderer.
class Element {
  textContent = '';
  style = { cssText: '' };
  children: Element[] = [];
  append(...children: Element[]) {
    this.children.push(...children);
  }
}

function installDocument() {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => new Element() },
  });
  return previous;
}

type Tooltip = { trigger: string; formatter: (value: unknown) => Element };
type Line = {
  series: { step: boolean; smooth: boolean; data: [number, number][] }[];
  yAxis: { name: string; axisLabel: { formatter: (count: number) => string } };
  tooltip: Tooltip;
};
function lineOptions(...args: Parameters<typeof lineChart>) {
  const options = lineChart(...args);
  assert.ok(Array.isArray(options.series) && options.series.length);
  assert.ok(options.yAxis && options.tooltip);
  return options as Line;
}

const hour = 3_600_000;
const from = Date.parse('2026-03-10T06:15:00Z');
const to = from + 2.5 * hour;
const bucket = (start_ms: number, total_tokens: number): UsageBucket => ({
  start_ms,
  total_tokens,
  input_tokens: total_tokens,
  output_tokens: 0,
  attempts: Number(total_tokens > 0),
  stream_samples: 0,
  stream_output_tokens: 0,
  stream_duration_ms: 0,
  tps: null,
});

function response(): UsageSeriesResponse {
  return {
    query: {
      from_ms: from,
      to_ms: to,
      window: 'custom',
      bucket: '1h',
      bucket_ms: hour,
    },
    sampling: {
      interval_ms: 1000,
      source: 'bytes',
      bytes_per_token: 4,
      displayed_samples: 1,
      sample_limit: 100,
      truncated: false,
    },
    coverage: {
      attempts_with_usage: 3,
      attempts_success: 2,
      attempts_failed: 1,
      stream_samples: 1,
    },
    groups: [
      {
        provider: 'first',
        model: 'model',
        samples: [
          {
            at_ms: from + 12_345,
            tps: 40,
            duration_ms: 500,
            output_tokens: 20,
            attempt_id: 'a',
          },
        ],
        window: { total_tokens: 15, tps: 40 },
        buckets: [bucket(from - hour, 1000), bucket(from, 10), bucket(from + 2 * hour, 5), bucket(to, 1000)],
      },
      {
        provider: 'second',
        model: 'model',
        samples: [],
        window: { total_tokens: 3, tps: null },
        buckets: [bucket(from, 0), bucket(from + hour, 3), bucket(from + 2 * hour, 0)],
      },
    ],
  };
}

test('each provider/model starts at zero and rises at bucket ends within the response range', () => {
  const source = response();
  const original = structuredClone(source);
  const { models } = chartData(source, 'UTC+00:00');
  assert.deepEqual(
    models.map((model) => model.cumulativeTokens),
    [
      [
        [from, 0],
        [from + hour, 10],
        [from + 2 * hour, 10],
        [to, 15],
      ],
      [
        [from, 0],
        [from + hour, 0],
        [from + 2 * hour, 3],
        [to, 3],
      ],
    ],
  );
  assert.deepEqual(
    models.map((model) => model.cumulativeTokens.at(-1)?.[1]),
    models.map((model) => model.tokens),
  );
  assert.deepEqual(
    models.map((model) => model.samples),
    original.groups.map((group) => group.samples),
  );
  assert.deepEqual(
    models.map((model) => model.tps),
    [40, null],
  );
  assert.deepEqual(source, original);
});

test('an exact final bucket boundary appears once and a new range starts over', () => {
  const source = response();
  source.query.from_ms += 2 * hour;
  source.query.to_ms = from + 3 * hour;
  source.groups = [source.groups[0]!];
  source.groups[0]!.window.total_tokens = 5;
  const { models } = chartData(source, 'UTC+00:00');
  assert.deepEqual(models[0]?.cumulativeTokens, [
    [from + 2 * hour, 0],
    [from + 3 * hour, 5],
  ]);
});

test('the cumulative chart interpolates every bucket point with a smooth monotonic PCHIP curve', (t) => {
  const previous = installDocument();
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  const points = chartData(response(), 'UTC+00:00').models[0]!.cumulativeTokens;
  const originalPoints = structuredClone(points);
  const style = {
    foreground: '#fff',
    muted: '#aaa',
    line: '#333',
    surface: '#222',
    font: 'sans-serif',
    colors: ['blue'],
    heat: [],
  };
  const options = lineOptions(
    [{ key: 'first/model', label: 'Model · First', points }],
    style,
    'en',
    'Token',
    'Cumulative tokens',
  );
  assert.equal(options.yAxis.name, 'Cumulative tokens');
  assert.equal(options.series[0].step, false);
  assert.equal(options.series[0].smooth, false);
  assert.deepEqual(points, originalPoints);
  const curve: [number, number][] = options.series[0].data;
  assert.ok(curve.length > points.length, 'expected subdivided PCHIP samples');
  const curveByTime = new Map(curve);
  for (const [at, total] of points) {
    assert.equal(curveByTime.get(at), total, `expected exact knot at ${at}`);
  }
  for (let i = 1; i < curve.length; i++) {
    assert.ok(curve[i]![0] > curve[i - 1]![0], `expected strictly increasing timestamps at ${i}`);
    assert.ok(curve[i]![1] >= curve[i - 1]![1] - 1e-9, `expected monotonic curve at ${i}`);
    assert.ok(curve[i]![1] >= 0 && curve[i]![1] <= 15);
  }
  assert.equal(options.tooltip.trigger, 'axis');
  for (const point of [points[0]!, points.at(-1)!]) {
    const tooltip: Element = options.tooltip.formatter([{ value: point, color: 'blue', seriesName: 'Model · First' }]);
    assert.equal(tooltip.children[0]?.textContent, `Cumulative tokens · ${new Date(point[0]).toLocaleString('en')}`);
    assert.equal(tooltip.children[1]?.children[1]?.textContent, 'Model · First');
    assert.equal(tooltip.children[1]?.children[2]?.textContent, `${point[1]} Token`);
  }
  const roundedTooltip: Element = options.tooltip.formatter([
    { value: [from + hour, 7.6], color: 'blue', seriesName: 'Model · First' },
  ]);
  assert.equal(roundedTooltip.children[1]?.children[2]?.textContent, '8 Token');

  // Rising series keep positive slopes through knots without overshoot or flat-tangent ripples.
  const risingPoints: [number, number][] = Array.from({ length: 12 }, (_, index) => [
    from + index * hour,
    index * index * 10,
  ]);
  const risingCurve: [number, number][] = lineOptions(
    [{ key: 'rising/model', label: 'Rising', points: risingPoints }],
    style,
    'en',
    'Token',
    'Cumulative tokens',
  ).series[0].data;
  const risingByTime = new Map(risingCurve);
  for (const [at, total] of risingPoints) {
    assert.equal(risingByTime.get(at), total);
  }
  for (let i = 1; i < risingCurve.length; i++) {
    assert.ok(risingCurve[i]![1] >= risingCurve[i - 1]![1] - 1e-9);
    assert.ok(risingCurve[i]![1] >= 0 && risingCurve[i]![1] <= risingPoints.at(-1)![1]);
  }
});

test('token displays use K/M/B/T notation across locales, chart axes, and tooltips', (t) => {
  const previous = installDocument();
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
    i18n.setLocale('zh');
  });

  for (const locale of ['zh', 'en'] as const) {
    i18n.setLocale(locale);
    assert.equal(fmtTokens(999), '999');
    assert.equal(fmtTokens(12_345), '12.3K');
    assert.equal(fmtTokens(235_929), '236K');
    assert.equal(fmtTokens(152_300_000), '152M');
    assert.equal(fmtTokens(1_154_000_000), '1.15B');
    assert.equal(fmtTokens(1_250_000_000_000), '1.25T');
  }

  const style = {
    foreground: '#fff',
    muted: '#aaa',
    line: '#333',
    surface: '#222',
    font: 'sans-serif',
    colors: ['blue'],
    heat: ['#111', '#222', '#333', '#444', '#555'],
  };
  const line = lineOptions(
    [
      {
        key: 'large/model',
        label: 'Model · Large',
        points: [
          [from, 0],
          [from + hour, 1_154_000_000],
        ],
      },
    ],
    style,
    'zh-CN',
    'Token',
    '累计 Token',
  );
  assert.equal(line.yAxis.axisLabel.formatter(1_200_000_000), '1.2B');
  assert.equal(line.yAxis.axisLabel.formatter(250_000_000), '250M');
  const lineTooltip: Element = line.tooltip.formatter([
    { value: [from + hour, 1_154_000_000], color: 'blue', seriesName: 'Model · Large' },
  ]);
  assert.equal(lineTooltip.children[1]?.children[2]?.textContent, '1.15B Token');

  const cal = calendarChart(
    {
      buckets: [{ start_ms: from, total_tokens: 152_340_819 }],
      bucketMs: hour,
      offsetMinutes: 480,
      endMs: from + hour,
    },
    style,
    'zh-CN',
    600,
  );
  const calTooltip = (cal.tooltip as Tooltip).formatter({ data: [0, 0, 152_340_819, 0, 4] });
  assert.equal(calTooltip.children[1]?.children[0]?.textContent, '152M');

  // Many models in one axis tooltip are sorted descending and capped to top 6 + 1 summary row.
  const manyParams = [
    { value: [from + hour, 10_000], color: '#1', seriesName: 'Small' },
    { value: [from + hour, 1_200_000_000], color: '#2', seriesName: 'Top 1' },
    { value: [from + hour, 650_000_000], color: '#3', seriesName: 'Top 2' },
    { value: [from + hour, 620_000_000], color: '#4', seriesName: 'Top 3' },
    { value: [from + hour, 515_000_000], color: '#5', seriesName: 'Top 4' },
    { value: [from + hour, 514_000_000], color: '#6', seriesName: 'Top 5' },
    { value: [from + hour, 320_000_000], color: '#7', seriesName: 'Top 6' },
    { value: [from + hour, 195_000_000], color: '#8', seriesName: 'Hidden A' },
    { value: [from + hour, 185_000_000], color: '#9', seriesName: 'Hidden B' },
    { value: [from + hour, 0], color: '#a', seriesName: 'Zero' },
  ];
  const cappedTooltip: Element = line.tooltip.formatter(manyParams);
  // 1 time header + 6 top models + 1 summary row = 8 children
  assert.equal(cappedTooltip.children.length, 8);
  assert.equal(cappedTooltip.children[1]?.children[1]?.textContent, 'Top 1');
  assert.equal(cappedTooltip.children[1]?.children[2]?.textContent, '1.2B Token');
  assert.equal(cappedTooltip.children[6]?.children[1]?.textContent, 'Top 6');
  assert.equal(cappedTooltip.children[7]?.children[1]?.textContent, '其余 4 个模型');
  assert.equal(cappedTooltip.children[7]?.children[2]?.textContent, '380M Token');
});
