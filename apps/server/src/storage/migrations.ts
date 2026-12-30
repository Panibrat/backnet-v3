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
];
