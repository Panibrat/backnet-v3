import type { Quality } from '@backnet/shared';
import type { Db } from './database';

export interface HistoryRow {
  pointId: string;
  ts: number;
  value: number;
  quality: Quality;
}

export interface HistoryBucket {
  /** Start of the bucket, in ms. */
  ts: number;
  avg: number;
  min: number;
  max: number;
  count: number;
}

const QUALITY_TO_CODE: Record<Quality, number> = { good: 0, stale: 1, bad: 2, offline: 3 };
const CODE_TO_QUALITY: readonly Quality[] = ['good', 'stale', 'bad', 'offline'];

const MAX_BUCKETS = 10_000;

function qualityCode(quality: Quality): number {
  const code = (QUALITY_TO_CODE as Partial<Record<string, number>>)[quality];
  if (code === undefined) throw new RangeError(`unknown quality "${quality}"`);
  return code;
}

function assertRange(fromMs: number, toMs: number): void {
  if (!Number.isSafeInteger(fromMs) || !Number.isSafeInteger(toMs) || fromMs > toMs) {
    throw new RangeError('from and to must be integers (ms) with from <= to');
  }
}

/** Reads and writes the value history. All queries are parameterized. */
export class HistoryStore {
  private readonly insertStmt;
  private readonly rangeStmt;
  private readonly bucketStmt;
  private readonly pruneStmt;
  private readonly countStmt;
  private readonly insertMany;

  constructor(private readonly db: Db) {
    this.insertStmt = db.prepare(
      `INSERT INTO point_values (point_id, ts, value, quality) VALUES (?, ?, ?, ?)
       ON CONFLICT (point_id, ts) DO UPDATE SET value = excluded.value, quality = excluded.quality`,
    );
    this.rangeStmt = db.prepare(
      'SELECT point_id, ts, value, quality FROM point_values WHERE point_id = ? AND ts BETWEEN ? AND ? ORDER BY ts',
    );
    this.bucketStmt = db.prepare(
      `SELECT (ts - CAST(@from AS INTEGER)) / CAST(@bucketMs AS INTEGER) AS bucket,
              AVG(value) AS avg, MIN(value) AS min, MAX(value) AS max, COUNT(*) AS count
         FROM point_values
        WHERE point_id = @pointId AND ts BETWEEN @from AND @to
        GROUP BY bucket
        ORDER BY bucket`,
    );
    this.pruneStmt = db.prepare('DELETE FROM point_values WHERE point_id = ? AND ts < ?');
    this.countStmt = db.prepare('SELECT COUNT(*) AS count FROM point_values');

    this.insertMany = db.transaction((rows: readonly HistoryRow[]) => {
      for (const row of rows) {
        this.insertStmt.run(row.pointId, row.ts, row.value, qualityCode(row.quality));
      }
    });
  }

  /** Writes all rows in one transaction. A row with the same (pointId, ts) replaces the old one. */
  write(rows: readonly HistoryRow[]): void {
    if (rows.length > 0) this.insertMany(rows);
  }

  /** Raw rows of one point in [fromMs, toMs], oldest first. */
  query(pointId: string, fromMs: number, toMs: number): HistoryRow[] {
    assertRange(fromMs, toMs);
    const rows = this.rangeStmt.all(pointId, fromMs, toMs) as {
      point_id: string;
      ts: number;
      value: number;
      quality: number;
    }[];
    return rows.map((row) => ({
      pointId: row.point_id,
      ts: row.ts,
      value: row.value,
      quality: CODE_TO_QUALITY[row.quality] ?? 'bad',
    }));
  }

  /** Aggregates one point into fixed-size time buckets so charts never receive huge raw series. */
  queryBuckets(pointId: string, fromMs: number, toMs: number, bucketMs: number): HistoryBucket[] {
    assertRange(fromMs, toMs);
    if (!Number.isSafeInteger(bucketMs) || bucketMs <= 0) {
      throw new RangeError('bucketMs must be a positive integer');
    }
    if ((toMs - fromMs) / bucketMs > MAX_BUCKETS) {
      throw new RangeError(`too many buckets (max ${String(MAX_BUCKETS)})`);
    }
    const rows = this.bucketStmt.all({ pointId, from: fromMs, to: toMs, bucketMs }) as {
      bucket: number;
      avg: number;
      min: number;
      max: number;
      count: number;
    }[];
    return rows.map((row) => ({
      ts: fromMs + row.bucket * bucketMs,
      avg: row.avg,
      min: row.min,
      max: row.max,
      count: row.count,
    }));
  }

  /** Deletes rows of one point older than the given timestamp. Returns how many were removed. */
  prune(pointId: string, olderThanMs: number): number {
    return this.pruneStmt.run(pointId, olderThanMs).changes;
  }

  count(): number {
    const row = this.countStmt.get() as { count: number };
    return row.count;
  }
}
