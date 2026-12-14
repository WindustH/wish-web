import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { rangeBounds, usageQueries } from '@wish-web/src/core/usage/windows.ts';

function localZone(t: TestContext, zone: string) {
  const previous = process.env.TZ;
  process.env.TZ = zone;
  t.after(() => {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  });
}

test('custom series matches local overview bounds across DST; the heatmap keeps its fixed offset', (t) => {
  localZone(t, 'America/New_York');
  const range = {
    period: 'custom',
    start: '2026-03-07',
    end: '2026-03-09',
  } as const;
  const now = Date.parse('2026-03-20T12:00:00Z');
  const { series, daily } = usageQueries(range, now, -240);
  assert.deepEqual(rangeBounds(range, now), {
    from_ms: Date.parse('2026-03-07T05:00:00Z'),
    to_ms: Date.parse('2026-03-10T04:00:00Z'),
  });
  assert.deepEqual(series, {
    window: 'custom',
    bucket: '6h',
    ...rangeBounds(range, now),
  });
  assert.deepEqual(daily, {
    days: 3,
    end_date: '2026-03-09',
    tz_offset_minutes: -240,
  });
});

test('custom series ending today uses a partial final bucket, not a future hour', (t) => {
  localZone(t, 'Asia/Kathmandu');
  const now = Date.parse('2026-03-10T06:25:32.500Z');
  const { series } = usageQueries({ period: 'custom', start: '2026-03-10', end: '2026-03-10' }, now);
  assert.deepEqual(series, {
    window: 'custom',
    bucket: '1h',
    from_ms: Date.parse('2026-03-09T18:15:00Z'),
    to_ms: now + 1,
  });
});
