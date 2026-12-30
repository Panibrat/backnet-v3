import type { PointValue, Quality } from '@backnet/shared';
import type { EventBus } from '../core';
import type { HistoryRow, HistoryStore } from './history-store';

export interface TrendSettings {
  /** If set, at most one sample per interval is stored (quality changes are always stored). */
  intervalSec?: number | undefined;
}

export interface HistoryWriterOptions {
  store: HistoryStore;
  /** How often buffered samples are written to disk. Batching spares SD cards and SSDs. */
  flushIntervalMs?: number | undefined;
  /** Upper bound of buffered samples; the oldest are dropped if the disk keeps failing. */
  maxBuffer?: number | undefined;
  onError?: ((error: unknown) => void) | undefined;
}

interface LastStored {
  ts: number;
  quality: Quality;
}

const DEFAULT_FLUSH_MS = 30_000;
const DEFAULT_MAX_BUFFER = 50_000;

/** Collects values of trended points from the event bus and writes them to the store in batches. */
export class HistoryWriter {
  private buffer: HistoryRow[] = [];
  private readonly lastStored = new Map<string, LastStored>();
  private readonly store: HistoryStore;
  private readonly flushIntervalMs: number;
  private readonly maxBuffer: number;
  private readonly onError: (error: unknown) => void;
  private timer: ReturnType<typeof setInterval> | undefined;
  private unsubscribe: (() => void) | undefined;

  constructor(
    private readonly trended: ReadonlyMap<string, TrendSettings>,
    options: HistoryWriterOptions,
  ) {
    this.store = options.store;
    this.flushIntervalMs = options.flushIntervalMs ?? DEFAULT_FLUSH_MS;
    this.maxBuffer = options.maxBuffer ?? DEFAULT_MAX_BUFFER;
    this.onError = options.onError ?? (() => undefined);
  }

  /** Subscribes to the bus and starts periodic flushing. */
  start(bus: EventBus<PointValue>): void {
    if (this.timer !== undefined) return;
    this.unsubscribe = bus.subscribe((value) => {
      this.handle(value);
    });
    this.timer = setInterval(() => {
      this.flush();
    }, this.flushIntervalMs);
    this.timer.unref();
  }

  /** Stops listening and writes whatever is still buffered. */
  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    this.flush();
  }

  handle(value: PointValue): void {
    const settings = this.trended.get(value.pointId);
    if (settings === undefined) return;

    const numeric = typeof value.value === 'boolean' ? Number(value.value) : value.value;
    if (typeof numeric !== 'number') return;

    const last = this.lastStored.get(value.pointId);
    if (
      settings.intervalSec !== undefined &&
      last !== undefined &&
      last.quality === value.quality &&
      value.ts - last.ts < settings.intervalSec * 1000
    ) {
      return;
    }

    this.lastStored.set(value.pointId, { ts: value.ts, quality: value.quality });
    this.buffer.push({
      pointId: value.pointId,
      ts: value.ts,
      value: numeric,
      quality: value.quality,
    });
    if (this.buffer.length > this.maxBuffer) {
      this.buffer = this.buffer.slice(-this.maxBuffer);
    }
  }

  /** Writes the buffer to the store. Returns how many samples were written. */
  flush(): number {
    if (this.buffer.length === 0) return 0;
    const batch = this.buffer;
    this.buffer = [];
    try {
      this.store.write(batch);
      return batch.length;
    } catch (error) {
      this.buffer = [...batch, ...this.buffer].slice(-this.maxBuffer);
      this.onError(error);
      return 0;
    }
  }

  get pending(): number {
    return this.buffer.length;
  }
}
