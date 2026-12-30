import type { Db } from '../storage';

export type AuditResult = 'pending' | 'ok' | 'rejected' | 'failed';

export interface AuditEntry {
  id: number;
  ts: number;
  userId: number | null;
  username: string;
  pointId: string;
  oldValue: unknown;
  newValue: unknown;
  result: AuditResult;
  reason: string | null;
  source: string;
  ip: string | null;
}

export interface AuditStart {
  user: { id: number; username: string };
  pointId: string;
  oldValue: unknown;
  newValue: unknown;
  source: string;
  ip: string | undefined;
}

export interface AuditQuery {
  limit?: number | undefined;
  /** Return entries older than this id (for paging). */
  beforeId?: number | undefined;
  pointId?: string | undefined;
}

interface AuditRow {
  id: number;
  ts: number;
  user_id: number | null;
  username: string;
  point_id: string;
  old_value: string | null;
  new_value: string;
  result: AuditResult;
  reason: string | null;
  source: string;
  ip: string | null;
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

const encode = (value: unknown): string | null =>
  value === undefined ? null : JSON.stringify(value);
const decode = (text: string | null): unknown => (text === null ? undefined : JSON.parse(text));

/**
 * Journal of every attempt to write to equipment. An attempt is recorded as `pending`
 * *before* anything is sent to a device, so a crash in the middle leaves a trace.
 */
export class AuditLog {
  constructor(
    private readonly db: Db,
    private readonly clock: () => number = Date.now,
  ) {}

  /** Records the start of an attempt and returns its id. Throws if the journal cannot be written. */
  begin(start: AuditStart): number {
    const result = this.db
      .prepare(
        `INSERT INTO audit_log (ts, user_id, username, point_id, old_value, new_value, result, source, ip)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      )
      .run(
        this.clock(),
        start.user.id,
        start.user.username,
        start.pointId,
        encode(start.oldValue),
        encode(start.newValue),
        start.source,
        start.ip ?? null,
      );
    return Number(result.lastInsertRowid);
  }

  finish(id: number, result: Exclude<AuditResult, 'pending'>, reason?: string): void {
    this.db
      .prepare('UPDATE audit_log SET result = ?, reason = ? WHERE id = ?')
      .run(result, reason ?? null, id);
  }

  /** Newest first. */
  list(query: AuditQuery = {}): AuditEntry[] {
    const limit = Math.min(Math.max(query.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
    const rows = this.db
      .prepare(
        `SELECT * FROM audit_log
          WHERE (@beforeId IS NULL OR id < @beforeId)
            AND (@pointId IS NULL OR point_id = @pointId)
          ORDER BY id DESC
          LIMIT @limit`,
      )
      .all({
        beforeId: query.beforeId ?? null,
        pointId: query.pointId ?? null,
        limit,
      }) as AuditRow[];

    return rows.map((row) => ({
      id: row.id,
      ts: row.ts,
      userId: row.user_id,
      username: row.username,
      pointId: row.point_id,
      oldValue: decode(row.old_value),
      newValue: decode(row.new_value),
      result: row.result,
      reason: row.reason,
      source: row.source,
      ip: row.ip,
    }));
  }
}
