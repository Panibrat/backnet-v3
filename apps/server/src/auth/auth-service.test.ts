import { describe, expect, it } from 'vitest';
import { createAuthStack } from './auth.test-helpers';

const PASSWORD = 'a-long-enough-password';

async function setup() {
  const stack = createAuthStack();
  await stack.users.create({ username: 'alice', password: PASSWORD, canWrite: true });
  return stack;
}

describe('AuthService.login', () => {
  it('logs in with the right password and creates a working session', async () => {
    const { service, sessions } = await setup();
    const result = await service.login('Alice', PASSWORD, '10.0.0.1');
    if (!result.ok) throw new Error('login should succeed');
    expect(result.user.username).toBe('alice');
    expect(sessions.validate(result.token)?.user.id).toBe(result.user.id);
  });

  it('gives the same answer for a wrong password and an unknown user', async () => {
    const { service } = await setup();
    const wrong = await service.login('alice', 'wrong-password-123', '10.0.0.1');
    const unknown = await service.login('nobody', 'wrong-password-123', '10.0.0.2');
    expect(wrong).toEqual({ ok: false, reason: 'invalid' });
    expect(unknown).toEqual({ ok: false, reason: 'invalid' });
  });

  it('refuses a disabled user even with the right password', async () => {
    const { service, users } = await setup();
    const alice = users.findByUsername('alice');
    if (!alice) throw new Error('fixture');
    users.update(alice.user.id, { disabled: true });
    expect(await service.login('alice', PASSWORD, '10.0.0.1')).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it('blocks a user after 5 failures, even for the right password, then recovers', async () => {
    const { service, advance } = await setup();
    for (let i = 0; i < 5; i += 1) {
      await service.login('alice', 'wrong-password-123', `10.0.0.${String(i)}`);
    }
    const blocked = await service.login('alice', PASSWORD, '10.0.0.99');
    expect(blocked).toMatchObject({ ok: false, reason: 'throttled' });
    if (!blocked.ok && blocked.reason === 'throttled') {
      expect(blocked.retryAfterSec).toBeGreaterThan(0);
    }

    advance(16 * 60 * 1000);
    expect((await service.login('alice', PASSWORD, '10.0.0.99')).ok).toBe(true);
  });

  it('resets the failure counter after a successful login', async () => {
    const { service } = await setup();
    for (let i = 0; i < 4; i += 1) await service.login('alice', 'wrong-password-123', '10.0.0.1');
    expect((await service.login('alice', PASSWORD, '10.0.0.1')).ok).toBe(true);
    for (let i = 0; i < 4; i += 1) await service.login('alice', 'wrong-password-123', '10.0.0.1');
    expect((await service.login('alice', PASSWORD, '10.0.0.1')).ok).toBe(true);
  });

  it('blocks an address that tries many different users', async () => {
    const { service } = await setup();
    for (let i = 0; i < 20; i += 1) {
      await service.login(`guess${String(i)}`, 'wrong-password-123', '10.9.9.9');
    }
    expect(await service.login('alice', PASSWORD, '10.9.9.9')).toMatchObject({
      reason: 'throttled',
    });
    expect((await service.login('alice', PASSWORD, '10.0.0.1')).ok).toBe(true);
  });
});
