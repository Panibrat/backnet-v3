import { describe, expect, it } from 'vitest';
import { assertSafeBinding, isLoopback, parseEnv } from './env';

describe('parseEnv', () => {
  it('uses safe defaults: loopback, read-only, no unauthenticated exposure', () => {
    const env = parseEnv({});
    expect(env).toMatchObject({
      HOST: '127.0.0.1',
      PORT: 3000,
      READ_ONLY: true,
      ALLOW_UNAUTHENTICATED: false,
    });
  });

  it('reads overrides', () => {
    const env = parseEnv({ PORT: '8080', READ_ONLY: 'false', LOG_LEVEL: 'debug' });
    expect(env).toMatchObject({ PORT: 8080, READ_ONLY: false, LOG_LEVEL: 'debug' });
  });

  it.each([{ PORT: 'abc' }, { PORT: '70000' }, { READ_ONLY: 'yes' }, { LOG_LEVEL: 'loud' }])(
    'rejects invalid values %j',
    (source) => {
      expect(() => parseEnv(source)).toThrow(/invalid environment/);
    },
  );
});

describe('assertSafeBinding', () => {
  it.each(['127.0.0.1', '::1', 'localhost'])('allows loopback %s', (host) => {
    expect(isLoopback(host)).toBe(true);
    expect(() => {
      assertSafeBinding(parseEnv({ HOST: host }));
    }).not.toThrow();
  });

  it('refuses a network address while the API has no authentication', () => {
    expect(() => {
      assertSafeBinding(parseEnv({ HOST: '0.0.0.0' }));
    }).toThrow(/no authentication/);
  });

  it('allows a network address with an explicit override', () => {
    expect(() => {
      assertSafeBinding(parseEnv({ HOST: '0.0.0.0', ALLOW_UNAUTHENTICATED: 'true' }));
    }).not.toThrow();
  });
});
