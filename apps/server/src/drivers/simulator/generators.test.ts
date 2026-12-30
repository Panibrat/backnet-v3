import { describe, expect, it } from 'vitest';
import { createGenerator } from './generators';

const noRandom = () => 0.5;

describe('createGenerator', () => {
  it('constant returns its value', () => {
    expect(createGenerator({ generator: 'constant', value: 7 }, noRandom)(123)).toBe(7);
  });

  it('sine starts in the middle and reaches max and min at quarter periods', () => {
    const gen = createGenerator({ generator: 'sine', min: 10, max: 20, periodSec: 100 }, noRandom);
    expect(gen(0)).toBeCloseTo(15);
    expect(gen(25)).toBeCloseTo(20);
    expect(gen(75)).toBeCloseTo(10);
  });

  it('toggle flips every period', () => {
    const gen = createGenerator({ generator: 'toggle', periodSec: 10 }, noRandom);
    expect([gen(0), gen(9), gen(10), gen(19), gen(20)]).toEqual([false, false, true, true, false]);
  });

  it('random-walk moves by at most one step and stays within bounds', () => {
    const values = [0.0, 1.0, 0.0, 1.0, 0.0, 1.0];
    let i = 0;
    const gen = createGenerator(
      { generator: 'random-walk', start: 5, step: 2, min: 4, max: 6 },
      () => values[i++ % values.length] ?? 0,
    );
    const walk = Array.from({ length: 6 }, () => gen(0));
    for (const value of walk) {
      expect(value).toBeGreaterThanOrEqual(4);
      expect(value).toBeLessThanOrEqual(6);
    }
    expect(walk[0]).toBe(4);
  });

  it('writable yields its initial value', () => {
    expect(createGenerator({ generator: 'writable', initial: false }, noRandom)(0)).toBe(false);
  });
});
