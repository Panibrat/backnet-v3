import { createHash, randomBytes } from 'node:crypto';
import type { Db } from '../storage';
import type { User, UserStore } from './user-store';

const DAY_MS = 86_400_000;
export const SESSION_IDLE_MS = 30 * DAY_MS;
export const SESSION_ABSOLUTE_MS = 90 * DAY_MS;
/** How often an active session's expiry and last-seen time are refreshed (avoids a write per request). */
const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

interface SessionRow {
  user_id: number;
  created_at: number;
  last_seen: number;
  expires_at: number;
}

export interface ValidSession {
  user: User;
  tokenHash: string;
}

export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

/**
 * Server-side sessions. The browser holds a random opaque token; the database only
 * keeps its SHA-256 hash, so a leaked database cannot be used to log in.
 */
export class SessionStore {
  constructor(
    private readonly db: Db,
    private readonly users: UserStore,
    private readonly clock: () => number = Date.now,
  ) {}

  create(userId: number): { token: string; expiresAt: number } {
    const token = randomBytes(32).toString('base64url');
    const now = this.clock();
    const expiresAt = now + SESSION_IDLE_MS;
    this.db
      .prepare(
        'INSERT INTO sessions (token_hash, user_id, created_at, last_seen, expires_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(hashToken(token), userId, now, now, expiresAt);
    return { token, expiresAt };
  }

  /** Returns the session's user, or undefined if the token is unknown, expired or the user is disabled. */
  validate(token: string): ValidSession | undefined {
    const tokenHash = hashToken(token);
    const row = this.db
      .prepare(
        'SELECT user_id, created_at, last_seen, expires_at FROM sessions WHERE token_hash = ?',
      )
      .get(tokenHash) as SessionRow | undefined;
    if (row === undefined) return undefined;

    const now = this.clock();
    if (now >= row.expires_at) {
      this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      return undefined;
    }

    const user = this.users.findById(row.user_id);
    if (user === undefined || user.disabled) return undefined;

    if (now - row.last_seen >= TOUCH_INTERVAL_MS) {
      const expiresAt = Math.min(now + SESSION_IDLE_MS, row.created_at + SESSION_ABSOLUTE_MS);
      this.db
        .prepare('UPDATE sessions SET last_seen = ?, expires_at = ? WHERE token_hash = ?')
        .run(now, expiresAt, tokenHash);
    }
    return { user, tokenHash };
  }

  /** Checks a session by its hash (used to re-validate long-lived socket connections). */
  isValid(tokenHash: string): boolean {
    const row = this.db
      .prepare(
        'SELECT user_id, created_at, last_seen, expires_at FROM sessions WHERE token_hash = ?',
      )
      .get(tokenHash) as SessionRow | undefined;
    if (row === undefined || this.clock() >= row.expires_at) return false;
    const user = this.users.findById(row.user_id);
    return user !== undefined && !user.disabled;
  }

  revoke(token: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }

  revokeAllForUser(userId: number): number {
    return this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId).changes;
  }

  purgeExpired(): number {
    return this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(this.clock()).changes;
  }
}
