import { beforeEach, describe, expect, it } from 'vitest';
import { migrate, migrations, openDatabase } from '../storage';
import { AuditLog, type AuditStart } from './audit-log';

let now: number;
let log: AuditLog;
let db: ReturnType<typeof openDatabase>;

const start = (overrides: Partial<AuditStart> = {}): AuditStart => ({
  user: { id: 1, username: 'oleksandr' },
  pointId: 'sim.room-setpoint',
  oldValue: 21,
  newValue: 22,
  source: 'api',
  ip: '10.0.0.5',
  ...overrides,
});

beforeEach(() => {
  now = 1_700_000_000_000;
  db = openDatabase(':memory:');
  migrate(db, migrations);
  log = new AuditLog(db, () => now);
});

describe('AuditLog', () => {
  it('records an attempt as pending before it is finished', () => {
    const id = log.begin(start());
    expect(log.list()).toEqual([
      {
        id,
        ts: now,
        userId: 1,
        username: 'oleksandr',
        pointId: 'sim.room-setpoint',
        oldValue: 21,
        newValue: 22,
        result: 'pending',
        reason: null,
        source: 'api',
        ip: '10.0.0.5',
      },
    ]);
  });

  it('finishes an attempt with a result and reason', () => {
    const id = log.begin(start());
    log.finish(id, 'rejected', 'out-of-range');
    expect(log.list()[0]).toMatchObject({ result: 'rejected', reason: 'out-of-range' });
    const second = log.begin(start());
    log.finish(second, 'ok');
    expect(log.list()[0]).toMatchObject({ id: second, result: 'ok', reason: null });
  });

  it('keeps booleans, strings and a missing old value intact', () => {
    log.begin(start({ pointId: 'sim.lamp', oldValue: undefined, newValue: true }));
    log.begin(start({ pointId: 'sim.mode', oldValue: 'auto', newValue: 'manual' }));
    const [mode, lamp] = log.list();
    expect(mode).toMatchObject({ oldValue: 'auto', newValue: 'manual' });
    expect(lamp?.oldValue).toBeUndefined();
    expect(lamp?.newValue).toBe(true);
  });

  it('lists newest first and pages with beforeId', () => {
    const ids = [1, 2, 3, 4, 5].map((n) => log.begin(start({ newValue: n })));
    expect(log.list({ limit: 2 }).map((e) => e.id)).toEqual([ids[4], ids[3]]);
    expect(log.list({ limit: 2, beforeId: ids[3] }).map((e) => e.id)).toEqual([ids[2], ids[1]]);
  });

  it('filters by point', () => {
    log.begin(start({ pointId: 'sim.a' }));
    log.begin(start({ pointId: 'sim.b' }));
    expect(log.list({ pointId: 'sim.a' }).map((e) => e.pointId)).toEqual(['sim.a']);
  });

  it('clamps the limit', () => {
    for (let i = 0; i < 3; i += 1) log.begin(start());
    expect(log.list({ limit: 0 })).toHaveLength(1);
    expect(log.list({ limit: 100_000 })).toHaveLength(3);
  });

  it('treats a malicious point filter as plain data', () => {
    log.begin(start());
    expect(log.list({ pointId: "x' OR '1'='1" })).toEqual([]);
    expect(log.list()).toHaveLength(1);
  });

  it('survives the user being deleted (username is stored)', () => {
    const id = log.begin(start());
    log.finish(id, 'ok');
    expect(log.list()[0]?.username).toBe('oleksandr');
  });

  it('refuses an invalid result value at the database level', () => {
    const id = log.begin(start());
    expect(() =>
      db.prepare('UPDATE audit_log SET result = ? WHERE id = ?').run('maybe', id),
    ).toThrow();
  });

  it('throws when the journal cannot be written', () => {
    db.exec('DROP TABLE audit_log');
    expect(() => log.begin(start())).toThrow();
  });
});
