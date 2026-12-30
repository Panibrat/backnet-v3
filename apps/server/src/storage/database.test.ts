import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { migrate, openDatabase } from './database';
import { migrations } from './migrations';

describe('migrate', () => {
  it('applies all migrations to a new database', () => {
    const db = openDatabase(':memory:');
    expect(migrate(db, migrations)).toBe(migrations.length);
    expect(db.pragma('user_version', { simple: true })).toBe(migrations.length);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
    expect(tables).toContainEqual({ name: 'point_values' });
  });

  it('is idempotent', () => {
    const db = openDatabase(':memory:');
    migrate(db, migrations);
    expect(migrate(db, migrations)).toBe(0);
  });

  it('applies only the new migrations', () => {
    const db = openDatabase(':memory:');
    migrate(db, ['CREATE TABLE a (id INTEGER);']);
    expect(migrate(db, ['CREATE TABLE a (id INTEGER);', 'CREATE TABLE b (id INTEGER);'])).toBe(1);
  });

  it('rolls back a failing migration and keeps the previous version', () => {
    const db = openDatabase(':memory:');
    migrate(db, ['CREATE TABLE a (id INTEGER);']);
    expect(() =>
      migrate(db, ['CREATE TABLE a (id INTEGER);', 'CREATE TABLE b (id INTEGER); BROKEN SQL;']),
    ).toThrow();
    expect(db.pragma('user_version', { simple: true })).toBe(1);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE name = 'b'").all();
    expect(tables).toHaveLength(0);
  });

  it('refuses a database that is newer than the server', () => {
    const db = openDatabase(':memory:');
    migrate(db, ['CREATE TABLE a (id INTEGER);', 'CREATE TABLE b (id INTEGER);']);
    expect(() => migrate(db, ['CREATE TABLE a (id INTEGER);'])).toThrow(/newer than this server/);
  });
});

describe('openDatabase', () => {
  it('enables WAL for a file database', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'backnet-db-'));
    const db = openDatabase(path.join(dir, 'test.db'));
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    db.close();
  });
});
