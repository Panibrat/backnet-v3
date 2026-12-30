import { describe, expect, it } from 'vitest';
import { createAuthStack } from './auth.test-helpers';
import { ValidationError } from './user-store';

const PASSWORD = 'a-long-enough-password';

describe('UserStore', () => {
  it('creates a user with lower-cased username and defaults', async () => {
    const { users } = createAuthStack();
    const user = await users.create({ username: 'Oleksandr', password: PASSWORD });
    expect(user).toMatchObject({
      username: 'oleksandr',
      isAdmin: false,
      canWrite: false,
      routes: [],
      disabled: false,
    });
  });

  it('stores routes normalized and de-duplicated', async () => {
    const { users } = createAuthStack();
    const user = await users.create({
      username: 'mama',
      password: PASSWORD,
      routes: ['Heating', 'heating', 'climate'],
    });
    expect(user.routes).toEqual(['heating', 'climate']);
  });

  it.each(['ab', 'has space', '-leading', 'x'.repeat(33), "robert'); DROP TABLE users;--"])(
    'rejects the invalid username %j',
    async (username) => {
      const { users } = createAuthStack();
      await expect(users.create({ username, password: PASSWORD })).rejects.toThrow(ValidationError);
    },
  );

  it('rejects a short password', async () => {
    const { users } = createAuthStack();
    await expect(users.create({ username: 'alice', password: 'short' })).rejects.toThrow(
      /at least 10/,
    );
  });

  it('rejects an invalid route id', async () => {
    const { users } = createAuthStack();
    await expect(
      users.create({ username: 'alice', password: PASSWORD, routes: ['bad route!'] }),
    ).rejects.toThrow(/invalid route/);
  });

  it('rejects a duplicate username regardless of case', async () => {
    const { users } = createAuthStack();
    await users.create({ username: 'alice', password: PASSWORD });
    await expect(users.create({ username: 'ALICE', password: PASSWORD })).rejects.toThrow(
      /already exists/,
    );
  });

  it('never stores the password in clear text', async () => {
    const { users, db } = createAuthStack();
    await users.create({ username: 'alice', password: PASSWORD });
    const row = db.prepare('SELECT password_hash FROM users').get() as { password_hash: string };
    expect(row.password_hash).not.toContain(PASSWORD);
    expect(row.password_hash.startsWith('$argon2id$')).toBe(true);
  });

  it('finds users case-insensitively and does not expose the hash on User objects', async () => {
    const { users } = createAuthStack();
    const created = await users.create({ username: 'alice', password: PASSWORD });
    const found = users.findByUsername('ALICE');
    expect(found?.user.id).toBe(created.id);
    expect(found?.passwordHash).toBeTypeOf('string');
    expect(JSON.stringify(users.list())).not.toContain('argon2');
    expect(JSON.stringify(users.findById(created.id))).not.toContain('argon2');
  });

  it('updates flags and routes', async () => {
    const { users } = createAuthStack();
    const { id } = await users.create({ username: 'alice', password: PASSWORD });
    const updated = users.update(id, { canWrite: true, routes: ['Heating'], disabled: true });
    expect(updated).toMatchObject({
      canWrite: true,
      routes: ['heating'],
      disabled: true,
      isAdmin: false,
    });
  });

  it('changes a password and enforces the policy', async () => {
    const { users } = createAuthStack();
    const { id } = await users.create({ username: 'alice', password: PASSWORD });
    await expect(users.setPassword(id, 'short')).rejects.toThrow(ValidationError);
    await users.setPassword(id, 'another-long-password');
    expect(users.count()).toBe(1);
  });
});
