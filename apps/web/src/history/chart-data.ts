import type { HistoryBucketDto } from '@backnet/shared';

export interface SeriesPoint {
  x: number;
  y: number | null;
}

export interface Series {
  avg: SeriesPoint[];
  min: SeriesPoint[];
  max: SeriesPoint[];
}

/** A hole longer than this many buckets is drawn as a gap instead of a straight line. */
const GAP_BUCKETS = 3;

/**
 * Turns server buckets into chart series. Where data is missing (device offline,
 * server stopped) a `null` is inserted so the line breaks instead of inventing values.
 */
export function toSeries(buckets: readonly HistoryBucketDto[], bucketMs: number): Series {
  const series: Series = { avg: [], min: [], max: [] };
  let previous: HistoryBucketDto | undefined;
  for (const bucket of buckets) {
    if (previous !== undefined && bucket.ts - previous.ts > GAP_BUCKETS * bucketMs) {
      const x = previous.ts + bucketMs;
      series.avg.push({ x, y: null });
      series.min.push({ x, y: null });
      series.max.push({ x, y: null });
    }
    series.avg.push({ x: bucket.ts, y: bucket.avg });
    series.min.push({ x: bucket.ts, y: bucket.min });
    series.max.push({ x: bucket.ts, y: bucket.max });
    previous = bucket;
  }
  return series;
}

export interface Summary {
  min: number;
  max: number;
  avg: number;
}

/** Overall min, max and sample-weighted average, or undefined without data. */
export function summarize(buckets: readonly HistoryBucketDto[]): Summary | undefined {
  let samples = 0;
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const bucket of buckets) {
    samples += bucket.count;
    sum += bucket.avg * bucket.count;
    min = Math.min(min, bucket.min);
    max = Math.max(max, bucket.max);
  }
  if (samples === 0) return undefined;
  return { min, max, avg: sum / samples };
}
