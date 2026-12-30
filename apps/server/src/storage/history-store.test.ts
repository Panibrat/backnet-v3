import { beforeEach, describe, expect, it } from 'vitest';
import { migrate, openDatabase } from './database';
import { HistoryStore, type HistoryRow } from './history-store';
import { migrations } from './migrations';

const row = (
  pointId: string,
  ts: number,
  value: number,
  quality: HistoryRow['quality'] = 'good',
) => ({
  pointId,
  ts,
  value,
  quality,
});

let store: HistoryStore;

beforeEach(() => {
  const db = openDatabase(':memory:');
  migrate(db, migrations);
  store = new HistoryStore(db);
});

describe('HistoryStore', () => {
  it('stores rows and returns a point range oldest first, inclusive of both ends', () => {
    store.write([row('a', 3000, 3), row('a', 1000, 1), row('a', 2000, 2), row('b', 2000, 99)]);
    const rows = store.query('a', 1000, 3000);
    expect(rows.map((r) => r.value)).toEqual([1, 2, 3]);
    expect(store.query('a', 1500, 2500).map((r) => r.value)).toEqual([2]);
  });

  it('keeps quality', () => {
    store.write([row('a', 1, 5, 'stale'), row('a', 2, 5, 'offline')]);
    expect(store.query('a', 0, 10).map((r) => r.quality)).toEqual(['stale', 'offline']);
  });

  it('replaces a row with the same point and timestamp', () => {
    store.write([row('a', 1000, 1)]);
    store.write([row('a', 1000, 2)]);
    expect(store.query('a', 0, 2000)).toHaveLength(1);
    expect(store.query('a', 0, 2000)[0]?.value).toBe(2);
  });

  it('treats a malicious point id as plain data (no SQL injection)', () => {
    store.write([row('a', 1000, 1)]);
    expect(store.query("a' OR '1'='1", 0, 2000)).toEqual([]);
    expect(store.query("a'; DROP TABLE point_values; --", 0, 2000)).toEqual([]);
    expect(store.count()).toBe(1);
  });

  it('rejects an invalid range', () => {
    expect(() => store.query('a', 10, 5)).toThrow(RangeError);
    expect(() => store.query('a', 0, Number.NaN)).toThrow(RangeError);
    expect(() => store.query('a', 0.5, 10)).toThrow(RangeError);
  });

  describe('queryBuckets', () => {
    it('aggregates into buckets with avg, min, max and count', () => {
      store.write([
        row('a', 0, 10),
        row('a', 4000, 20),
        row('a', 10_000, 30),
        row('a', 14_000, 50),
      ]);
      expect(store.queryBuckets('a', 0, 20_000, 10_000)).toEqual([
        { ts: 0, avg: 15, min: 10, max: 20, count: 2 },
        { ts: 10_000, avg: 40, min: 30, max: 50, count: 2 },
      ]);
    });

    it('skips empty buckets', () => {
      store.write([row('a', 0, 1), row('a', 30_000, 2)]);
      expect(store.queryBuckets('a', 0, 40_000, 10_000).map((b) => b.ts)).toEqual([0, 30_000]);
    });

    it('rejects a bad bucket size and too many buckets', () => {
      expect(() => store.queryBuckets('a', 0, 100, 0)).toThrow(RangeError);
      expect(() => store.queryBuckets('a', 0, 100, 1.5)).toThrow(RangeError);
      expect(() => store.queryBuckets('a', 0, 1_000_000_000, 1)).toThrow(/too many buckets/);
    });
  });

  it('prunes only the given point and only older rows', () => {
    store.write([row('a', 1000, 1), row('a', 5000, 2), row('b', 1000, 3)]);
    expect(store.prune('a', 3000)).toBe(1);
    expect(store.query('a', 0, 10_000).map((r) => r.value)).toEqual([2]);
    expect(store.query('b', 0, 10_000)).toHaveLength(1);
  });

  it('ignores an empty write', () => {
    store.write([]);
    expect(store.count()).toBe(0);
  });

  it('writes a batch atomically', () => {
    const bad = { ...row('a', 2, 2), quality: 'unknown' as never };
    expect(() => {
      store.write([row('a', 1, 1), bad]);
    }).toThrow();
    expect(store.count()).toBe(0);
  });
});
