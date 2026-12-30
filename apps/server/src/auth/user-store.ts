import type { Db } from '../storage';
import { hashPassword, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from './password';

export class ValidationError extends Error {}

export interface User {
  id: number;
  username: string;
  isAdmin: boolean;
  canWrite: boolean;
  /** Route ids (point groups) the user may see. Admins see everything. */
  routes: string[];
  disabled: boolean;
  createdAt: number;
}

export interface UserCredentials {
  user: User;
  passwordHash: string;
}

export interface NewUser {
  username: string;
  password: string;
  isAdmin?: boolean | undefined;
  canWrite?: boolean | undefined;
  routes?: readonly string[] | undefined;
}

export interface UserPatch {
  isAdmin?: boolean | undefined;
  canWrite?: boolean | undefined;
  routes?: readonly string[] | undefined;
  disabled?: boolean | undefined;
}

interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  is_admin: number;
  can_write: number;
  routes: string;
  disabled: number;
  created_at: number;
}

const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const ROUTE = /^[a-z0-9][a-z0-9_-]*$/;

export const normalizeUsername = (username: string): string => username.trim().toLowerCase();

function normalizeRoutes(routes: readonly string[]): string[] {
  const normalized = routes.map((route) => route.trim().toLowerCase());
  for (const route of normalized) {
    if (!ROUTE.test(route)) throw new ValidationError(`invalid route id "${route}"`);
  }
  return [...new Set(normalized)];
}

function assertPassword(password: string): void {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new ValidationError(
      `password must be at least ${String(MIN_PASSWORD_LENGTH)} characters`,
    );
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new ValidationError(`password must be at most ${String(MAX_PASSWORD_LENGTH)} characters`);
  }
}

function toUser(row: UserRow): User {
  return {
    id: row.id,
    username: row.username,
    isAdmin: row.is_admin === 1,
    canWrite: row.can_write === 1,
    routes: JSON.parse(row.routes) as string[],
    disabled: row.disabled === 1,
    createdAt: row.created_at,
  };
}

export class UserStore {
  constructor(
    private readonly db: Db,
    private readonly clock: () => number = Date.now,
  ) {}

  async create(input: NewUser): Promise<User> {
    const username = normalizeUsername(input.username);
    if (!USERNAME.test(username)) {
      throw new ValidationError(
        'username must be 3-32 characters: letters, digits, ".", "_" or "-", starting with a letter or digit',
      );
    }
    assertPassword(input.password);
    const routes = normalizeRoutes(input.routes ?? []);
    if (this.findByUsername(username) !== undefined) {
      throw new ValidationError(`user "${username}" already exists`);
    }

    const passwordHash = await hashPassword(input.password);
    const result = this.db
      .prepare(
        `INSERT INTO users (username, password_hash, is_admin, can_write, routes, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        username,
        passwordHash,
        input.isAdmin === true ? 1 : 0,
        input.canWrite === true ? 1 : 0,
        JSON.stringify(routes),
        this.clock(),
      );
    return this.requireById(Number(result.lastInsertRowid));
  }

  findByUsername(username: string): UserCredentials | undefined {
    const row = this.db
      .prepare('SELECT * FROM users WHERE username = ?')
      .get(normalizeUsername(username)) as UserRow | undefined;
    return row === undefined ? undefined : { user: toUser(row), passwordHash: row.password_hash };
  }

  findById(id: number): User | undefined {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
    return row === undefined ? undefined : toUser(row);
  }

  list(): User[] {
    const rows = this.db.prepare('SELECT * FROM users ORDER BY username').all() as UserRow[];
    return rows.map(toUser);
  }

  count(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
    return row.count;
  }

  update(id: number, patch: UserPatch): User {
    const current = this.requireById(id);
    const next = {
      isAdmin: patch.isAdmin ?? current.isAdmin,
      canWrite: patch.canWrite ?? current.canWrite,
      routes: patch.routes === undefined ? current.routes : normalizeRoutes(patch.routes),
      disabled: patch.disabled ?? current.disabled,
    };
    this.db
      .prepare(
        'UPDATE users SET is_admin = ?, can_write = ?, routes = ?, disabled = ? WHERE id = ?',
      )
      .run(
        next.isAdmin ? 1 : 0,
        next.canWrite ? 1 : 0,
        JSON.stringify(next.routes),
        next.disabled ? 1 : 0,
        id,
      );
    return this.requireById(id);
  }

  async setPassword(id: number, password: string): Promise<void> {
    this.requireById(id);
    assertPassword(password);
    const passwordHash = await hashPassword(password);
    this.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, id);
  }

  private requireById(id: number): User {
    const user = this.findById(id);
    if (user === undefined) throw new ValidationError(`user #${String(id)} not found`);
    return user;
  }
}
