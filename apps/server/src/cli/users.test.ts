import { describe, expect, it } from 'vitest';
import { createAuthStack } from '../auth/auth.test-helpers';
import { runUsersCli } from './users';

const PASSWORD = 'a-long-enough-password';

function setup(secrets: string[] = []) {
  const stack = createAuthStack();
  const lines: string[] = [];
  const queue = [...secrets];
  const run = (...argv: string[]) =>
    runUsersCli(argv, {
      users: stack.users,
      sessions: stack.sessions,
      promptSecret: () => Promise.resolve(queue.shift() ?? ''),
      out: (line) => lines.push(line),
      generatePassword: () => 'generated-password-123',
    });
  return { ...stack, run, lines };
}

describe('users CLI', () => {
  it('adds a user with a prompted password and permissions', async () => {
    const { run, users, lines } = setup([PASSWORD, PASSWORD]);
    expect(await run('add', 'Oleksandr', '--admin', '--write', '--routes', 'heating,climate')).toBe(
      0,
    );
    expect(users.findByUsername('oleksandr')?.user).toMatchObject({
      isAdmin: true,
      canWrite: true,
      routes: ['heating', 'climate'],
    });
    expect(lines.join('\n')).toContain('created: oleksandr');
    expect(lines.join('\n')).not.toContain(PASSWORD);
  });

  it('refuses when the two passwords differ', async () => {
    const { run, users, lines } = setup([PASSWORD, 'something-else-123']);
    expect(await run('add', 'alice')).toBe(1);
    expect(users.count()).toBe(0);
    expect(lines.join('\n')).toContain('passwords do not match');
  });

  it('refuses a weak password', async () => {
    const { run, lines } = setup(['short', 'short']);
    expect(await run('add', 'alice')).toBe(1);
    expect(lines.join('\n')).toContain('at least 10');
  });

  it('generates a password and shows it once', async () => {
    const { run, lines, service } = setup();
    expect(await run('add', 'mama', '--generate')).toBe(0);
    expect(lines.join('\n')).toContain('generated password (shown once): generated-password-123');
    expect((await service.login('mama', 'generated-password-123', '10.0.0.1')).ok).toBe(true);
  });

  it('lists users with their rights', async () => {
    const { run, lines } = setup([PASSWORD, PASSWORD, PASSWORD, PASSWORD]);
    await run('add', 'admin1', '--admin');
    await run('add', 'viewer', '--routes', 'heating');
    lines.length = 0;
    expect(await run('list')).toBe(0);
    expect(lines[0]).toContain('admin1');
    expect(lines[0]).toContain('routes: all');
    expect(lines[1]).toContain('routes: heating');
  });

  it('changes flags and routes with set', async () => {
    const { run, users } = setup([PASSWORD, PASSWORD]);
    await run('add', 'alice');
    expect(await run('set', 'alice', '--write', '--routes', 'gate')).toBe(0);
    expect(users.findByUsername('alice')?.user).toMatchObject({ canWrite: true, routes: ['gate'] });
    expect(await run('set', 'alice', '--no-write')).toBe(0);
    expect(users.findByUsername('alice')?.user.canWrite).toBe(false);
  });

  it('disables a user and closes their sessions', async () => {
    const { run, service, sessions } = setup([PASSWORD, PASSWORD]);
    await run('add', 'alice');
    const login = await service.login('alice', PASSWORD, '10.0.0.1');
    if (!login.ok) throw new Error('login should succeed');
    expect(await run('set', 'alice', '--disable')).toBe(0);
    expect(sessions.validate(login.token)).toBeUndefined();
  });

  it('changes a password and signs the user out everywhere', async () => {
    const { run, service, sessions } = setup([
      PASSWORD,
      PASSWORD,
      'brand-new-password-1',
      'brand-new-password-1',
    ]);
    await run('add', 'alice');
    const login = await service.login('alice', PASSWORD, '10.0.0.1');
    if (!login.ok) throw new Error('login should succeed');
    expect(await run('set-password', 'alice')).toBe(0);
    expect(sessions.validate(login.token)).toBeUndefined();
    expect((await service.login('alice', PASSWORD, '10.0.0.2')).ok).toBe(false);
    expect((await service.login('alice', 'brand-new-password-1', '10.0.0.3')).ok).toBe(true);
  });

  it('revokes sessions', async () => {
    const { run, service, sessions, lines } = setup([PASSWORD, PASSWORD]);
    await run('add', 'alice');
    const login = await service.login('alice', PASSWORD, '10.0.0.1');
    if (!login.ok) throw new Error('login should succeed');
    expect(await run('revoke', 'alice')).toBe(0);
    expect(sessions.validate(login.token)).toBeUndefined();
    expect(lines.at(-1)).toBe('1 session(s) closed');
  });

  it('reports an unknown user and an unknown command', async () => {
    const { run, lines } = setup();
    expect(await run('revoke', 'ghost')).toBe(1);
    expect(lines.at(-1)).toContain('not found');
    expect(await run('explode')).toBe(2);
  });

  it('rejects an unknown option instead of accepting a password argument', async () => {
    const { run, lines } = setup();
    expect(await run('add', 'alice', '--password', PASSWORD)).toBe(2);
    expect(lines.join('\n')).not.toContain(`created`);
  });
});
