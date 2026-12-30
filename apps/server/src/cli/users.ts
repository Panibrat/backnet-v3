import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { ValidationError, type SessionStore, type User, type UserStore } from '../auth';

export interface UsersCliDeps {
  users: UserStore;
  sessions: SessionStore;
  /** Reads a password without echoing it. */
  promptSecret: (question: string) => Promise<string>;
  out: (line: string) => void;
  generatePassword?: (() => string) | undefined;
}

const USAGE = `Usage: pnpm user <command> [options]

Commands:
  add <username> [--admin] [--write] [--routes a,b] [--generate]
  list
  set <username> [--admin|--no-admin] [--write|--no-write] [--routes a,b] [--disable|--enable]
  set-password <username> [--generate]
  revoke <username>        sign the user out everywhere

Passwords are asked interactively (hidden) or generated with --generate (shown once).
They are never accepted as command-line arguments.`;

const defaultGenerate = (): string => randomBytes(15).toString('base64url');

const parseRoutes = (value: string | undefined): string[] | undefined =>
  value === undefined ? undefined : value.split(',').filter((route) => route.trim() !== '');

function describe(user: User): string {
  const flags = [
    user.isAdmin ? 'admin' : undefined,
    user.canWrite ? 'write' : undefined,
    user.disabled ? 'DISABLED' : undefined,
  ].filter((flag) => flag !== undefined);
  const routes = user.isAdmin ? 'all' : user.routes.join(',') || '-';
  return `${user.username.padEnd(20)} ${flags.join(',').padEnd(18)} routes: ${routes}`;
}

async function chooseNewPassword(deps: UsersCliDeps, generate: boolean): Promise<string> {
  if (generate) return (deps.generatePassword ?? defaultGenerate)();
  const first = await deps.promptSecret('Password: ');
  const second = await deps.promptSecret('Repeat password: ');
  if (first !== second) throw new ValidationError('passwords do not match');
  return first;
}

function requireUser(deps: UsersCliDeps, username: string | undefined): User {
  if (username === undefined) throw new ValidationError('username is required');
  const found = deps.users.findByUsername(username);
  if (found === undefined) throw new ValidationError(`user "${username}" not found`);
  return found.user;
}

/** Runs one CLI command. Returns the process exit code. */
export async function runUsersCli(argv: readonly string[], deps: UsersCliDeps): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        admin: { type: 'boolean' },
        'no-admin': { type: 'boolean' },
        write: { type: 'boolean' },
        'no-write': { type: 'boolean' },
        disable: { type: 'boolean' },
        enable: { type: 'boolean' },
        routes: { type: 'string' },
        generate: { type: 'boolean' },
      },
    });
  } catch (error) {
    deps.out(error instanceof Error ? error.message : 'invalid arguments');
    deps.out(USAGE);
    return 2;
  }

  const [command, username] = parsed.positionals;
  const { values } = parsed;

  try {
    switch (command) {
      case 'add': {
        if (username === undefined) throw new ValidationError('username is required');
        const password = await chooseNewPassword(deps, values.generate === true);
        const user = await deps.users.create({
          username,
          password,
          isAdmin: values.admin,
          canWrite: values.write,
          routes: parseRoutes(values.routes),
        });
        deps.out(`created: ${describe(user)}`);
        if (values.generate === true) deps.out(`generated password (shown once): ${password}`);
        return 0;
      }

      case 'list': {
        const all = deps.users.list();
        if (all.length === 0) deps.out('no users');
        for (const user of all) deps.out(describe(user));
        return 0;
      }

      case 'set': {
        const user = requireUser(deps, username);
        const updated = deps.users.update(user.id, {
          isAdmin: values.admin === true ? true : values['no-admin'] === true ? false : undefined,
          canWrite: values.write === true ? true : values['no-write'] === true ? false : undefined,
          disabled: values.disable === true ? true : values.enable === true ? false : undefined,
          routes: parseRoutes(values.routes),
        });
        if (updated.disabled) deps.sessions.revokeAllForUser(updated.id);
        deps.out(`updated: ${describe(updated)}`);
        return 0;
      }

      case 'set-password': {
        const user = requireUser(deps, username);
        const password = await chooseNewPassword(deps, values.generate === true);
        await deps.users.setPassword(user.id, password);
        const closed = deps.sessions.revokeAllForUser(user.id);
        deps.out(`password changed for ${user.username}; ${String(closed)} session(s) closed`);
        if (values.generate === true) deps.out(`generated password (shown once): ${password}`);
        return 0;
      }

      case 'revoke': {
        const user = requireUser(deps, username);
        deps.out(`${String(deps.sessions.revokeAllForUser(user.id))} session(s) closed`);
        return 0;
      }

      default:
        deps.out(USAGE);
        return command === undefined ? 0 : 2;
    }
  } catch (error) {
    if (error instanceof ValidationError) {
      deps.out(`error: ${error.message}`);
      return 1;
    }
    throw error;
  }
}
