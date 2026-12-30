import { describe, expect, it } from 'vitest';
import { summarize, toSeries } from './chart-data';

const bucket = (ts: number, avg: number, count = 1, min = avg, max = avg) => ({
  ts,
  avg,
  min,
  max,
  count,
});

describe('toSeries', () => {
  it('keeps continuous data unbroken', () => {
    const series = toSeries([bucket(0, 1), bucket(1000, 2), bucket(2000, 3)], 1000);
    expect(series.avg).toEqual([
      { x: 0, y: 1 },
      { x: 1000, y: 2 },
      { x: 2000, y: 3 },
    ]);
  });

  it('breaks the line where data is missing for more than three buckets', () => {
    const series = toSeries([bucket(0, 1), bucket(10_000, 2)], 1000);
    expect(series.avg).toEqual([
      { x: 0, y: 1 },
      { x: 1000, y: null },
      { x: 10_000, y: 2 },
    ]);
    expect(series.min[1]).toEqual({ x: 1000, y: null });
    expect(series.max[1]).toEqual({ x: 1000, y: null });
  });

  it('tolerates a gap of exactly three buckets', () => {
    const series = toSeries([bucket(0, 1), bucket(3000, 2)], 1000);
    expect(series.avg).toHaveLength(2);
  });

  it('returns empty series for no data', () => {
    expect(toSeries([], 1000)).toEqual({ avg: [], min: [], max: [] });
  });
});

describe('summarize', () => {
  it('weights the average by sample count and keeps the extremes', () => {
    const summary = summarize([bucket(0, 10, 1, 8, 12), bucket(1000, 20, 3, 15, 25)]);
    expect(summary).toEqual({ min: 8, max: 25, avg: 17.5 });
  });

  it('returns undefined without data', () => {
    expect(summarize([])).toBeUndefined();
  });
});
