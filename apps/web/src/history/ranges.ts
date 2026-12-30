const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const RANGES = [
  { id: '1h', ms: HOUR },
  { id: '6h', ms: 6 * HOUR },
  { id: '24h', ms: DAY },
  { id: '7d', ms: 7 * DAY },
  { id: '30d', ms: 30 * DAY },
] as const;

export type RangeId = (typeof RANGES)[number]['id'];
export const DEFAULT_RANGE: RangeId = '24h';

export const rangeMs = (id: RangeId): number => RANGES.find((range) => range.id === id)?.ms ?? DAY;
