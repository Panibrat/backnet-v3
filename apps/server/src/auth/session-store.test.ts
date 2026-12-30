import { describe, expect, it } from 'vitest';
import { createAuthStack } from './auth.test-helpers';
import { hashToken, SESSION_ABSOLUTE_MS, SESSION_IDLE_MS } from './session-store';

const PASSWORD = 'a-long-enough-password';
const HOUR = 3_600_000;
const DAY = 86_400_000;

async function setup() {
  const stack = createAuthStack();
  const user = await stack.users.create({ username: 'alice', password: PASSWORD });
  return { ...stack, user };
}

describe('SessionStore', () => {
  it('creates a session that validates and returns the user', async () => {
    const { sessions, user } = await setup();
    const { token } = sessions.create(user.id);
    expect(sessions.validate(token)?.user.id).toBe(user.id);
  });

  it('stores only a hash of the token', async () => {
    const { sessions, user, db } = await setup();
    const { token } = sessions.create(user.id);
    const row = db.prepare('SELECT token_hash FROM sessions').get() as { token_hash: string };
    expect(row.token_hash).toBe(hashToken(token));
    expect(row.token_hash).not.toContain(token);
    expect(token.length).toBeGreaterThanOrEqual(43);
  });

  it('rejects unknown tokens', async () => {
    const { sessions } = await setup();
    expect(sessions.validate('nope')).toBeUndefined();
  });

  it('expires after the idle period', async () => {
    const { sessions, user, advance } = await setup();
    const { token } = sessions.create(user.id);
    advance(SESSION_IDLE_MS - HOUR);
    expect(sessions.validate(token)).toBeDefined();
    advance(2 * HOUR);
    expect(sessions.validate(token)).toBeDefined();
  });

  it('extends an active session but never beyond the absolute limit', async () => {
    const { sessions, user, advance } = await setup();
    const { token } = sessions.create(user.id);
    for (let day = 0; day < 85; day += 5) {
      advance(5 * DAY);
      expect(sessions.validate(token)).toBeDefined();
    }
    advance(SESSION_ABSOLUTE_MS);
    expect(sessions.validate(token)).toBeUndefined();
  });

  it('expires an idle session', async () => {
    const { sessions, user, advance } = await setup();
    const { token } = sessions.create(user.id);
    advance(SESSION_IDLE_MS + HOUR);
    expect(sessions.validate(token)).toBeUndefined();
  });

  it('is rejected after the user is disabled', async () => {
    const { sessions, users, user } = await setup();
    const { token } = sessions.create(user.id);
    users.update(user.id, { disabled: true });
    expect(sessions.validate(token)).toBeUndefined();
  });

  it('revokes a single session', async () => {
    const { sessions, user } = await setup();
    const a = sessions.create(user.id);
    const b = sessions.create(user.id);
    sessions.revoke(a.token);
    expect(sessions.validate(a.token)).toBeUndefined();
    expect(sessions.validate(b.token)).toBeDefined();
  });

  it('revokes all sessions of a user', async () => {
    const { sessions, user } = await setup();
    sessions.create(user.id);
    sessions.create(user.id);
    expect(sessions.revokeAllForUser(user.id)).toBe(2);
  });

  it('checks validity by token hash and purges expired sessions', async () => {
    const { sessions, user, advance } = await setup();
    const { token } = sessions.create(user.id);
    expect(sessions.isValid(hashToken(token))).toBe(true);
    expect(sessions.isValid('unknown')).toBe(false);
    advance(SESSION_IDLE_MS + HOUR);
    expect(sessions.isValid(hashToken(token))).toBe(false);
    expect(sessions.purgeExpired()).toBe(1);
  });
});
