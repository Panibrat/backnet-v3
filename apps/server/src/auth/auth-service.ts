import { LoginThrottle } from './login-throttle';
import { dummyHash, verifyPassword } from './password';
import type { SessionStore } from './session-store';
import { normalizeUsername, type User, type UserStore } from './user-store';

export type LoginResult =
  | { ok: true; user: User; token: string; expiresAt: number }
  | { ok: false; reason: 'invalid' }
  | { ok: false; reason: 'throttled'; retryAfterSec: number };

export interface AuthServiceOptions {
  users: UserStore;
  sessions: SessionStore;
  userThrottle?: LoginThrottle | undefined;
  ipThrottle?: LoginThrottle | undefined;
}

export class AuthService {
  private readonly users: UserStore;
  private readonly sessions: SessionStore;
  private readonly userThrottle: LoginThrottle;
  private readonly ipThrottle: LoginThrottle;

  constructor(options: AuthServiceOptions) {
    this.users = options.users;
    this.sessions = options.sessions;
    this.userThrottle = options.userThrottle ?? new LoginThrottle({ maxFailures: 5 });
    this.ipThrottle = options.ipThrottle ?? new LoginThrottle({ maxFailures: 20 });
  }

  async login(username: string, password: string, ip: string): Promise<LoginResult> {
    const userKey = `user:${normalizeUsername(username)}`;
    const ipKey = `ip:${ip}`;

    for (const throttle of [this.userThrottle, this.ipThrottle]) {
      const key = throttle === this.userThrottle ? userKey : ipKey;
      const state = throttle.check(key);
      if (!state.allowed)
        return { ok: false, reason: 'throttled', retryAfterSec: state.retryAfterSec };
    }

    const found = this.users.findByUsername(username);
    // Always spend the same time on a hash check, so a missing user is indistinguishable from a wrong password.
    const passwordOk = await verifyPassword(found?.passwordHash ?? (await dummyHash()), password);

    if (found === undefined || found.user.disabled || !passwordOk) {
      this.userThrottle.recordFailure(userKey);
      this.ipThrottle.recordFailure(ipKey);
      return { ok: false, reason: 'invalid' };
    }

    this.userThrottle.recordSuccess(userKey);
    const session = this.sessions.create(found.user.id);
    return { ok: true, user: found.user, ...session };
  }
}
