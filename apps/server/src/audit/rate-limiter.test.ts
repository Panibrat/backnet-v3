import { describe, expect, it } from 'vitest';
import { RateLimiter } from './rate-limiter';

function setup(max = 3, windowMs = 60_000) {
  let now = 0;
  const limiter = new RateLimiter({ max, windowMs, clock: () => now });
  return {
    limiter,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('RateLimiter', () => {
  it('allows up to max hits and then blocks with a retry time', () => {
    const { limiter } = setup();
    expect([1, 2, 3].map(() => limiter.hit('a').allowed)).toEqual([true, true, true]);
    expect(limiter.hit('a')).toEqual({ allowed: false, retryAfterSec: 60 });
  });

  it('counts keys independently', () => {
    const { limiter } = setup(1);
    expect(limiter.hit('a').allowed).toBe(true);
    expect(limiter.hit('b').allowed).toBe(true);
    expect(limiter.hit('a').allowed).toBe(false);
  });

  it('frees capacity as old hits leave the window', () => {
    const { limiter, advance } = setup(2);
    limiter.hit('a');
    advance(30_000);
    limiter.hit('a');
    expect(limiter.hit('a').allowed).toBe(false);
    advance(31_000);
    expect(limiter.hit('a').allowed).toBe(true);
  });

  it('does not count blocked attempts against the window', () => {
    const { limiter, advance } = setup(1);
    limiter.hit('a');
    for (let i = 0; i < 10; i += 1) limiter.hit('a');
    advance(60_001);
    expect(limiter.hit('a').allowed).toBe(true);
  });
});
