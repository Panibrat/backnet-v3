import { describe, expect, it } from 'vitest';
import { isLoopback, parseEnv } from './env';

describe('parseEnv', () => {
  it('uses safe defaults: loopback and read-only', () => {
    const env = parseEnv({});
    expect(env).toMatchObject({
      HOST: '127.0.0.1',
      PORT: 3000,
      READ_ONLY: true,
      COOKIE_SECURE: false,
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

describe('isLoopback', () => {
  it.each(['127.0.0.1', '::1', 'localhost'])('recognises %s', (host) => {
    expect(isLoopback(host)).toBe(true);
  });

  it.each(['0.0.0.0', '192.0.2.10', 'example.local'])('does not treat %s as loopback', (host) => {
    expect(isLoopback(host)).toBe(false);
  });
});
