/**
 * Ordered list of schema migrations. Append only: never edit an entry that
 * has already been released.
 */
export const migrations: readonly string[] = [
  // 1: history of point values.
  // WITHOUT ROWID + primary key (point_id, ts) makes range queries by point fast
  // and the table compact. quality: 0 good, 1 stale, 2 bad, 3 offline.
  `CREATE TABLE point_values (
     point_id TEXT NOT NULL,
     ts       INTEGER NOT NULL,
     value    REAL NOT NULL,
     quality  INTEGER NOT NULL DEFAULT 0 CHECK (quality BETWEEN 0 AND 3),
     PRIMARY KEY (point_id, ts)
   ) WITHOUT ROWID;`,

  // 2: users and server-side sessions.
  // routes is a JSON array of route (point group) ids the user may see.
  // Only a SHA-256 hash of the session token is stored, never the token itself.
  `CREATE TABLE users (
     id            INTEGER PRIMARY KEY,
     username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
     password_hash TEXT NOT NULL,
     is_admin      INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1)),
     can_write     INTEGER NOT NULL DEFAULT 0 CHECK (can_write IN (0, 1)),
     routes        TEXT NOT NULL DEFAULT '[]',
     disabled      INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)),
     created_at    INTEGER NOT NULL
   );
   CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY,
     user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
     created_at INTEGER NOT NULL,
     last_seen  INTEGER NOT NULL,
     expires_at INTEGER NOT NULL
   );
   CREATE INDEX sessions_user_id ON sessions (user_id);`,
];
