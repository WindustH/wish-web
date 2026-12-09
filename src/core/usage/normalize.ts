import type { CumulativeTokenPoint, UsageBucket, UsageChartData, UsageSeriesResponse } from './types.ts';

/** The backend counts each bucket over [start, end), relative to the selected window. */
function cumulativeTokenPoints(
  buckets: UsageBucket[],
  { from_ms, to_ms, bucket_ms }: UsageSeriesResponse['query'],
): CumulativeTokenPoint[] {
  const tokensByStart = new Map(buckets.map((bucket) => [bucket.start_ms, bucket.total_tokens]));
  const points: CumulativeTokenPoint[] = [[from_ms, 0]];
  let total = 0;
  // Empty buckets hold the previous total. The last bucket can be shorter than bucket_ms.
  for (let start = from_ms; bucket_ms > 0 && start < to_ms; start += bucket_ms) {
    total += tokensByStart.get(start) ?? 0;
    points.push([Math.min(start + bucket_ms, to_ms), total]);
  }
  return points;
}

/** Preserve the backend’s TPS samples and aggregates unchanged. */
export function chartData(response: UsageSeriesResponse, timezone: string): UsageChartData {
  return {
    samples: response.coverage.stream_samples,
    truncated: response.sampling.truncated,
    attempts: response.coverage.attempts_with_usage,
    timezone,
    models: response.groups.map((group) => ({
      provider: group.provider,
      model: group.model,
      samples: group.samples,
      tokens: group.window.total_tokens,
      tps: group.window.tps,
      cumulativeTokens: cumulativeTokenPoints(group.buckets, response.query),
    })),
  };
}
