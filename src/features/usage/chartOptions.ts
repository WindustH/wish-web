import type { PieSlice } from './pieDistribution.ts';
import type { EChartsCoreOption } from 'echarts/core';
import { compactNumber, fmtTokens } from '../../core/util/fmt.ts';
export interface PlotSeries {
  key: string;
  label: string;
  colorIndex?: number;
  scatter?: boolean;
  points: [number, number | null, number?][];
}
export interface ChartStyle {
  foreground: string;
  muted: string;
  line: string;
  surface: string;
  font: string;
  colors: string[];
  heat: string[];
}
// Recompute each model's ±2σ band after clipping so extreme spikes cannot
// mask smaller outliers. Bound the passes; never modify source/aggregate data.
function filterTpsOutliers(points: PlotSeries['points']): PlotSeries['points'] {
  let kept = points.filter((point) => point[1] !== null && Number.isFinite(point[1]));
  for (let pass = 0; pass < 8 && kept.length >= 3; pass++) {
    let mean = 0;
    let squaredDeviation = 0;
    kept.forEach((point, index) => {
      const value = point[1]!;
      const delta = value - mean;
      mean += delta / (index + 1);
      squaredDeviation += delta * (value - mean);
    });
    if (squaredDeviation === 0) break;
    const radius = 2 * Math.sqrt(Math.max(0, squaredDeviation / kept.length));
    const next = kept.filter((point) => Math.abs(point[1]! - mean) <= radius);
    if (!next.length || next.length === kept.length) break;
    kept = next;
  }
  return kept;
}
function endpointSlope(h0: number, h1: number, d0: number, d1: number): number {
  if (d0 === 0) return 0;
  let slope = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
  if (slope > 0 !== d0 > 0) return 0;
  if (Math.abs(slope) > Math.abs(3 * d0)) slope = 3 * d0;
  return slope;
}
// Fritsch-Carlson monotonic piecewise cubic Hermite interpolation (PCHIP).
// Passes through every bucket point exactly while keeping a C1 smooth, non-decreasing curve
// without overshoot or ECharts smoothMonotone horizontal-tangent ripples.
function interpolateCumulativeTokens(points: PlotSeries['points']): PlotSeries['points'] {
  const n = points.length;
  if (n <= 2) return points;
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const y = points[i]![1];
    if (y == null || !Number.isFinite(y)) return points;
    xs[i] = points[i]![0];
    ys[i] = y;
  }
  const h = new Float64Array(n - 1);
  const delta = new Float64Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    const dx = xs[i + 1]! - xs[i]!;
    if (!(dx > 0)) return points;
    h[i] = dx;
    delta[i] = (ys[i + 1]! - ys[i]!) / dx;
  }
  const slopes = new Float64Array(n);
  for (let i = 1; i < n - 1; i++) {
    const d0 = delta[i - 1]!;
    const d1 = delta[i]!;
    if (d0 === 0 || d1 === 0 || d0 > 0 !== d1 > 0) {
      slopes[i] = 0;
    } else {
      const w1 = 2 * h[i]! + h[i - 1]!;
      const w2 = h[i]! + 2 * h[i - 1]!;
      slopes[i] = (w1 + w2) / (w1 / d0 + w2 / d1);
    }
  }
  slopes[0] = endpointSlope(h[0]!, h[1]!, delta[0]!, delta[1]!);
  slopes[n - 1] = endpointSlope(h[n - 2]!, h[n - 3]!, delta[n - 2]!, delta[n - 3]!);

  const substeps = Math.min(16, Math.max(1, Math.ceil(180 / (n - 1))));
  const fitted: PlotSeries['points'] = [];
  for (let i = 0; i < n - 1; i++) {
    const x0 = xs[i]!;
    const y0 = ys[i]!;
    const y1 = ys[i + 1]!;
    const hi = h[i]!;
    const m0 = slopes[i]!;
    const m1 = slopes[i + 1]!;
    const lo = Math.min(y0, y1);
    const hiY = Math.max(y0, y1);
    fitted.push([x0, y0]);
    for (let s = 1; s < substeps; s++) {
      const t = s / substeps;
      const t2 = t * t;
      const t3 = t2 * t;
      const value =
        (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * hi * m0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * hi * m1;
      fitted.push([x0 + hi * t, Math.min(hiY, Math.max(lo, value))]);
    }
  }
  fitted.push([xs[n - 1]!, ys[n - 1]!]);
  return fitted;
}
export function lineOptions(
  series: PlotSeries[],
  style: ChartStyle,
  locale: string,
  unit: string,
  cumulativeLabel?: string,
  gauge?: 'percent' | 'amount',
): EChartsCoreOption {
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: gauge ? 4 : 2 });
  const times = series.flatMap((item) => item.points.map((point) => point[0]));
  const span = times.length
    ? times.reduce((a, b) => Math.max(a, b), -Infinity) - times.reduce((a, b) => Math.min(a, b), Infinity)
    : 0;
  const formatTokenValue = !gauge && (!!cumulativeLabel || unit === 'Token');
  const axisTime = new Intl.DateTimeFormat(locale, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...(span < 3_600_000 ? { second: '2-digit' as const } : {}),
  });
  return {
    animation: true,
    animationDuration: 0,
    animationDurationUpdate: 260,
    animationEasingUpdate: 'cubicOut',
    textStyle: { fontFamily: style.font, color: style.foreground },
    grid: { left: 8, right: 18, top: 24, bottom: 8, containLabel: true },
    // HTML rather than richText: canvas text is measured with a different font
    // than it renders with, so the box came out narrower than its text.
    tooltip: {
      trigger: series.some((item) => item.scatter) ? 'item' : 'axis',
      confine: true,
      renderMode: 'html',
      backgroundColor: style.surface,
      borderColor: style.line,
      padding: [10, 12],
      borderRadius: 8,
      extraCssText:
        'max-width:calc(100% - 24px);max-height:calc(100% - 16px);overflow:hidden;white-space:normal;box-sizing:border-box;pointer-events:none;',
      textStyle: { color: style.foreground, fontFamily: style.font, fontSize: 12 },
      formatter: (params: any) => {
        const actual = (Array.isArray(params) ? params : [params]).filter((point: any) => !point.data?.virtual);
        if (!actual.length) return '';
        const sorted = [...actual].sort((a: any, b: any) => {
          const av = a.value?.[1];
          const bv = b.value?.[1];
          if (av == null && bv == null) return 0;
          if (av == null) return 1;
          if (bv == null) return -1;
          return bv - av;
        });
        const maxRows = 7;
        let visible = sorted;
        let hidden: any[] = [];
        if (sorted.length > maxRows) {
          const active = formatTokenValue ? sorted.filter((point: any) => (point.value?.[1] ?? 0) > 0) : sorted;
          visible = (active.length ? active : sorted).slice(0, maxRows - 1);
          const shown = new Set(visible);
          hidden = sorted.filter((point: any) => !shown.has(point));
        }
        const content = document.createElement('div');
        const time = document.createElement('div');
        const at = new Date(actual[0].value[0]).toLocaleString(locale);
        time.textContent = cumulativeLabel ? `${cumulativeLabel} · ${at}` : at;
        time.style.cssText = `font-size:11px;line-height:1.5;color:${style.muted};margin-bottom:4px;`;
        content.append(time);
        for (const point of visible) {
          const row = document.createElement('div');
          row.style.cssText =
            'display:flex;align-items:center;gap:6px;line-height:1.5;font-variant-numeric:tabular-nums;';
          const dot = document.createElement('span');
          dot.style.cssText = `width:8px;height:8px;border-radius:50%;flex:none;background:${point.color};`;
          const name = document.createElement('span');
          name.textContent = point.seriesName;
          name.style.cssText = 'min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:220px;';
          const value = document.createElement('strong');
          value.textContent =
            point.value[1] == null
              ? '—'
              : `${formatTokenValue ? fmtTokens(point.value[1]) : format.format(point.value[1])} ${unit}`;
          value.style.cssText = 'margin-left:auto;padding-left:12px;font-weight:600;white-space:nowrap;';
          row.append(dot, name, value);
          content.append(row);
        }
        if (hidden.length) {
          const row = document.createElement('div');
          row.style.cssText = `display:flex;align-items:center;gap:6px;line-height:1.5;margin-top:3px;padding-top:3px;border-top:1px solid ${style.line};color:${style.muted};font-variant-numeric:tabular-nums;`;
          const dot = document.createElement('span');
          dot.style.cssText = `width:8px;height:8px;border-radius:50%;flex:none;background:${style.muted};opacity:0.45;`;
          const name = document.createElement('span');
          name.textContent = locale.toLowerCase().startsWith('zh')
            ? `其余 ${hidden.length} 个模型`
            : `+${hidden.length} more`;
          name.style.cssText = 'min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
          row.append(dot, name);
          if (formatTokenValue) {
            const total = hidden.reduce((sum: number, point: any) => sum + (Number(point.value?.[1]) || 0), 0);
            const value = document.createElement('strong');
            value.textContent = `${fmtTokens(total)} ${unit}`;
            value.style.cssText = 'margin-left:auto;padding-left:12px;font-weight:500;white-space:nowrap;';
            row.append(value);
          }
          content.append(row);
        }
        return content;
      },
      axisPointer: { type: 'line', lineStyle: { color: style.muted, type: 'dashed' } },
    },
    xAxis: {
      type: 'time',
      boundaryGap: false,
      axisLine: { lineStyle: { color: style.line } },
      axisTick: { show: false },
      axisLabel: {
        color: style.muted,
        hideOverlap: true,
        formatter: (value: number) => axisTime.format(value),
      },
      splitNumber: 4,
    },
    yAxis: {
      type: 'value',
      min: gauge === 'amount' ? ({ min }: { min: number }) => Math.min(0, min) : 0,
      max: gauge === 'percent' ? 100 : null,
      name: cumulativeLabel ?? unit,
      nameTextStyle: { color: style.muted, align: 'left' },
      axisLabel: {
        color: style.muted,
        formatter: (value: number) => compactNumber(value),
      },
      splitLine: { lineStyle: { color: style.line } },
    },
    series: series.map((item, index) => {
      const cumulative = !!cumulativeLabel && !item.scatter;
      return {
        id: item.key,
        name: item.label,
        type: item.scatter ? 'scatter' : 'line',
        data: item.scatter
          ? filterTpsOutliers(item.points)
          : cumulative
            ? interpolateCumulativeTokens(item.points)
            : item.points,
        step: false,
        smooth: false,
        connectNulls: false,
        showSymbol: !cumulativeLabel || !!item.scatter,
        symbol: 'circle',
        symbolSize: gauge ? (item.points.length > 120 ? 2 : 6) : item.scatter ? 5 : 4,
        lineStyle: { width: 2 },
        itemStyle: {
          color: style.colors[(item.colorIndex ?? index) % style.colors.length],
          opacity: item.scatter ? 0.7 : 1,
        },
        emphasis: { focus: 'series' },
      };
    }),
  };
}
export interface HeatData {
  buckets: { start_ms: number; total_tokens: number }[];
  bucketMs: number;
  offsetMinutes: number;
  endMs: number;
}
export function calendarLayout(count: number, width: number) {
  const available = Math.max(1, width - 4);
  const rows = 7;
  const columns = Math.max(1, Math.ceil(count / rows));
  const cell = Math.max(1, Math.floor(available / columns));
  return { columns, rows, cell, width: columns * cell, height: rows * cell, canvasHeight: rows * cell + 32 };
}
// Rank only visible, nonempty intervals. Tied amounts share the middle rank of their run.
function heatRanks(buckets: HeatData['buckets']) {
  const sorted = buckets
    .map((bucket) => bucket.total_tokens)
    .filter((value) => value > 0)
    .sort((a, b) => a - b);
  const ranks = new Map<number, number>();
  for (let first = 0; first < sorted.length;) {
    const value = sorted[first]!;
    let end = first + 1;
    while (end < sorted.length && sorted[end] === value) end++;
    const midpoint = (first + end - 1) / 2;
    const level =
      end === sorted.length ? 4 : first === 0 ? 1 : Math.min(4, 1 + Math.floor((4 * midpoint) / (sorted.length - 1)));
    ranks.set(value, level);
    first = end;
  }
  return ranks;
}
export function calendarOptions(heat: HeatData, style: ChartStyle, locale: string, width = 800): EChartsCoreOption {
  const layout = calendarLayout(heat.buckets.length, width);
  const { rows, columns } = layout;
  const ranks = heatRanks(heat.buckets);
  const dateFormat = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', month: 'numeric', day: 'numeric' });
  const timeFormat = new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const date = (at: number, time = false) => (time ? timeFormat : dateFormat).format(at + heat.offsetMinutes * 60_000);
  const clockFormat = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', hour: '2-digit', minute: '2-digit' });
  const showClock = heat.buckets.length * heat.bucketMs <= 86_400_000;
  const labelCount = Math.max(1, Math.min(5, Math.floor(width / (showClock ? 96 : 54))));
  const interval = heat.bucketMs !== 86_400_000;
  return {
    animation: true,
    animationDuration: 0,
    animationDurationUpdate: 260,
    animationEasingUpdate: 'cubicOut',
    textStyle: { fontFamily: style.font, color: style.foreground },
    grid: { top: 30, left: (width - layout.width) / 2, width: layout.width, height: layout.height },
    tooltip: {
      confine: true,
      renderMode: 'html',
      backgroundColor: style.surface,
      borderColor: style.line,
      padding: [10, 12],
      borderRadius: 8,
      extraCssText: 'max-width:calc(100% - 24px);white-space:normal;box-sizing:border-box;pointer-events:none;',
      textStyle: { color: style.foreground, fontFamily: style.font, fontSize: 12 },
      formatter: (params: any) => {
        const bucket = heat.buckets[params.data[3]]!;
        const end = Math.min(bucket.start_ms + heat.bucketMs, heat.endMs);
        const endLabel =
          date(end) === date(bucket.start_ms) ? clockFormat.format(end + heat.offsetMinutes * 60_000) : date(end, true);
        const range = date(bucket.start_ms, interval) + (interval ? ' – ' + endLabel : '');
        const content = document.createElement('div');
        const period = document.createElement('div');
        period.textContent = range;
        period.style.cssText = `font-size:11px;line-height:1.5;color:${style.muted};margin-bottom:5px;`;
        const amount = document.createElement('div');
        amount.style.cssText = 'display:flex;align-items:baseline;gap:6px;font-variant-numeric:tabular-nums;';
        const value = document.createElement('strong');
        value.textContent = fmtTokens(bucket.total_tokens);
        value.style.cssText = 'font-size:18px;font-weight:600;line-height:1.4;';
        const unit = document.createElement('span');
        unit.textContent = 'Token';
        unit.style.cssText = `font-size:11px;color:${style.muted};`;
        amount.append(value, unit);
        content.append(period, amount);
        return content;
      },
    },
    xAxis: {
      type: 'category',
      position: 'top',
      data: Array.from({ length: columns }, (_, i) => i),
      axisLine: { show: false },
      axisTick: { show: false },
      splitArea: { show: false },
      axisLabel: {
        color: style.muted,
        fontSize: 10,
        hideOverlap: true,
        interval: Math.max(0, Math.ceil(columns / labelCount) - 1),
        formatter: (column: string) => {
          const bucket = heat.buckets[Number(column) * rows];
          return bucket ? date(bucket.start_ms, showClock) : '';
        },
      },
    },
    yAxis: { type: 'category', inverse: true, data: Array.from({ length: rows }, (_, i) => i), show: false },
    visualMap: {
      show: false,
      dimension: 4,
      type: 'piecewise',
      pieces: style.heat.map((color, value) => ({ value, color })),
    },
    series: [
      {
        type: 'heatmap',
        data: heat.buckets.map((bucket, index) => [
          Math.floor(index / rows),
          index % rows,
          bucket.total_tokens,
          index,
          ranks.get(bucket.total_tokens) ?? 0,
        ]),
        itemStyle: { borderColor: style.surface, borderWidth: 2, borderRadius: 3 },
        emphasis: { itemStyle: { borderColor: style.foreground, borderWidth: 1 } },
      },
    ],
  };
}

export function pieOptions(items: PieSlice[], style: ChartStyle): EChartsCoreOption {
  return {
    // No pie animation at all: every stats refresh rebuilds the slice list,
    // which replays an expand tween even when the shares barely moved.
    // Lines and the heatmap keep their update transitions.
    animation: false,
    color: style.colors,
    // The hovered slice is described in the donut's hole by the page, so no
    // floating tooltip lands on the legend beside it.
    tooltip: { show: false },
    // A donut with separated, softly rounded slices; the card places the total
    // in the hole. Hovering lifts a slice and dims the rest.
    series: [
      {
        type: 'pie',
        radius: ['60%', '92%'],
        padAngle: 1.5,
        minAngle: 3,
        stillShowZeroSum: false,
        label: { show: false },
        labelLine: { show: false },
        itemStyle: { borderColor: style.surface, borderWidth: 1, borderRadius: 4 },
        emphasis: { scale: true, scaleSize: 4, focus: 'self' },
        blur: { itemStyle: { opacity: 0.35 } },
        data: items.map((item) => ({
          name: item.name,
          itemStyle: {
            color: item.colorIndex == null ? style.muted : style.colors[item.colorIndex % style.colors.length],
          },
          value: item.displayShare,
          tokens: item.value,
          share: item.share,
          members: item.members,
        })),
      },
    ],
  };
}
