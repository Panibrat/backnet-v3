export interface RateLimiterOptions {
  max: number;
  windowMs: number;
  clock?: (() => number) | undefined;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSec: number;
}

const MAX_KEYS = 10_000;

/** Allows at most `max` hits per key within a sliding window. A hit is counted when it is checked. */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly max: number;
  private readonly windowMs: number;
  private readonly clock: () => number;

  constructor(options: RateLimiterOptions) {
    this.max = options.max;
    this.windowMs = options.windowMs;
    this.clock = options.clock ?? Date.now;
  }

  hit(key: string): RateLimitResult {
    if (this.hits.size >= MAX_KEYS) this.prune();
    const now = this.clock();
    const recent = this.recent(key, now);
    if (recent.length >= this.max) {
      const oldest = recent[0] ?? now;
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000)),
      };
    }
    this.hits.set(key, [...recent, now]);
    return { allowed: true, retryAfterSec: 0 };
  }

  private recent(key: string, now: number): number[] {
    const recent = (this.hits.get(key) ?? []).filter((time) => time > now - this.windowMs);
    if (recent.length === 0) this.hits.delete(key);
    else this.hits.set(key, recent);
    return recent;
  }

  private prune(): void {
    const now = this.clock();
    for (const key of [...this.hits.keys()]) this.recent(key, now);
  }
}
