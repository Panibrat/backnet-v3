import { describe, expect, it } from 'vitest';
import { pointValue } from './point-value';

describe('pointValue', () => {
  it('accepts a valid value', () => {
    const parsed = pointValue.parse({
      pointId: 'sim.temp-1',
      value: 21.5,
      ts: 1_700_000_000_000,
      quality: 'good',
    });
    expect(parsed.quality).toBe('good');
  });

  it('rejects an unknown quality', () => {
    const result = pointValue.safeParse({
      pointId: 'sim.temp-1',
      value: 1,
      ts: 1,
      quality: 'great',
    });
    expect(result.success).toBe(false);
  });

  it('rejects a negative timestamp', () => {
    const result = pointValue.safeParse({
      pointId: 'sim.temp-1',
      value: 1,
      ts: -1,
      quality: 'good',
    });
    expect(result.success).toBe(false);
  });
});
