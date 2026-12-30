import Database from 'better-sqlite3';

export type Db = Database.Database;

/**
 * Opens a SQLite database tuned for a small always-on device:
 * WAL + synchronous=NORMAL keeps writes safe while doing far fewer disk syncs.
 */
export function openDatabase(file: string): Db {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  return db;
}

/**
 * Applies pending migrations in order. The number of applied migrations is
 * kept in `PRAGMA user_version`; each migration runs in its own transaction.
 * Never edit a released migration, add a new one.
 */
export function migrate(db: Db, migrations: readonly string[]): number {
  const applied = db.pragma('user_version', { simple: true });
  if (typeof applied !== 'number') throw new Error('cannot read schema version');
  if (applied > migrations.length) {
    throw new Error(
      `database schema version ${String(applied)} is newer than this server (${String(migrations.length)})`,
    );
  }

  for (let index = applied; index < migrations.length; index += 1) {
    const sql = migrations[index];
    if (sql === undefined) continue;
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${String(index + 1)}`);
    })();
  }
  return migrations.length - applied;
}
