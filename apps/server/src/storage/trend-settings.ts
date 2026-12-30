import type { RegisteredPoint } from '../core';
import type { HistoryStore } from './history-store';
import type { TrendSettings } from './history-writer';

const DAY_MS = 86_400_000;

/** Points whose config has `trend.enabled`, with their sampling settings. */
export function trendedPoints(points: readonly RegisteredPoint[]): Map<string, TrendSettings> {
  const result = new Map<string, TrendSettings>();
  for (const point of points) {
    const trend = point.config.trend;
    if (trend?.enabled === true) result.set(point.id, { intervalSec: trend.intervalSec });
  }
  return result;
}

/** Deletes history older than each point's `trend.retentionDays`. Returns the number of rows removed. */
export function pruneHistory(
  store: HistoryStore,
  points: readonly RegisteredPoint[],
  now: number,
): number {
  let removed = 0;
  for (const point of points) {
    const trend = point.config.trend;
    if (trend?.enabled === true) {
      removed += store.prune(point.id, now - trend.retentionDays * DAY_MS);
    }
  }
  return removed;
}
