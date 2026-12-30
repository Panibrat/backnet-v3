export interface ThrottleResult {
  allowed: boolean;
  retryAfterSec: number;
}

export interface LoginThrottleOptions {
  maxFailures?: number | undefined;
  windowMs?: number | undefined;
  clock?: (() => number) | undefined;
}

const MAX_KEYS = 10_000;

/** Counts failed attempts per key (user name or IP) in a sliding window and blocks when there are too many. */
export class LoginThrottle {
  private readonly failures = new Map<string, number[]>();
  private readonly maxFailures: number;
  private readonly windowMs: number;
  private readonly clock: () => number;

  constructor(options: LoginThrottleOptions = {}) {
    this.maxFailures = options.maxFailures ?? 5;
    this.windowMs = options.windowMs ?? 15 * 60 * 1000;
    this.clock = options.clock ?? Date.now;
  }

  check(key: string): ThrottleResult {
    const recent = this.recent(key);
    if (recent.length < this.maxFailures) return { allowed: true, retryAfterSec: 0 };
    const oldest = recent[0] ?? this.clock();
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((oldest + this.windowMs - this.clock()) / 1000)),
    };
  }

  recordFailure(key: string): void {
    if (this.failures.size >= MAX_KEYS) this.prune();
    this.failures.set(key, [...this.recent(key), this.clock()]);
  }

  recordSuccess(key: string): void {
    this.failures.delete(key);
  }

  private recent(key: string): number[] {
    const cutoff = this.clock() - this.windowMs;
    const recent = (this.failures.get(key) ?? []).filter((time) => time > cutoff);
    if (recent.length === 0) this.failures.delete(key);
    else this.failures.set(key, recent);
    return recent;
  }

  private prune(): void {
    for (const key of [...this.failures.keys()]) this.recent(key);
  }
}
