import { migrate, migrations, openDatabase } from '../storage';
import { AuthService } from './auth-service';
import { LoginThrottle } from './login-throttle';
import { SessionStore } from './session-store';
import { UserStore } from './user-store';

/** Builds an in-memory auth stack with a controllable clock, for tests. */
export function createAuthStack(start = 1_700_000_000_000) {
  let now = start;
  const clock = () => now;
  const db = openDatabase(':memory:');
  migrate(db, migrations);
  const users = new UserStore(db, clock);
  const sessions = new SessionStore(db, users, clock);
  const service = new AuthService({
    users,
    sessions,
    userThrottle: new LoginThrottle({ maxFailures: 5, clock }),
    ipThrottle: new LoginThrottle({ maxFailures: 20, clock }),
  });
  return {
    db,
    users,
    sessions,
    service,
    advance: (ms: number) => {
      now += ms;
    },
  };
}
