import type { PointValue } from '@backnet/shared';
import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../core';
import { migrate, openDatabase } from './database';
import { HistoryStore } from './history-store';
import { HistoryWriter, type TrendSettings } from './history-writer';
import { migrations } from './migrations';

const value = (
  pointId: string,
  ts: number,
  v: PointValue['value'],
  quality: PointValue['quality'] = 'good',
): PointValue => ({ pointId, ts, value: v, quality });

function setup(
  trended: [string, TrendSettings][] = [['a', {}]],
  options: { maxBuffer?: number; onError?: (e: unknown) => void } = {},
) {
  const db = openDatabase(':memory:');
  migrate(db, migrations);
  const store = new HistoryStore(db);
  const writer = new HistoryWriter(new Map(trended), { store, flushIntervalMs: 1000, ...options });
  return { store, writer };
}

describe('HistoryWriter', () => {
  it('buffers values and writes them on flush', () => {
    const { store, writer } = setup();
    writer.handle(value('a', 1000, 1));
    writer.handle(value('a', 2000, 2));
    expect(store.count()).toBe(0);
    expect(writer.pending).toBe(2);
    expect(writer.flush()).toBe(2);
    expect(store.count()).toBe(2);
    expect(writer.pending).toBe(0);
  });

  it('ignores points that are not trended', () => {
    const { store, writer } = setup();
    writer.handle(value('other', 1000, 1));
    writer.flush();
    expect(store.count()).toBe(0);
  });

  it('stores booleans as 0 and 1 and skips strings', () => {
    const { store, writer } = setup();
    writer.handle(value('a', 1000, true));
    writer.handle(value('a', 2000, false));
    writer.handle(value('a', 3000, 'text'));
    writer.flush();
    expect(store.query('a', 0, 10_000).map((r) => r.value)).toEqual([1, 0]);
  });

  it('limits the sampling rate when intervalSec is set, but always stores quality changes', () => {
    const { store, writer } = setup([['a', { intervalSec: 10 }]]);
    writer.handle(value('a', 0, 1));
    writer.handle(value('a', 5000, 2));
    writer.handle(value('a', 6000, 2, 'stale'));
    writer.handle(value('a', 10_000, 3, 'stale'));
    writer.handle(value('a', 16_000, 4, 'stale'));
    writer.flush();
    expect(store.query('a', 0, 100_000).map((r) => [r.ts, r.quality])).toEqual([
      [0, 'good'],
      [6000, 'stale'],
      [16_000, 'stale'],
    ]);
  });

  it('flushes periodically and on stop, and stops listening', () => {
    vi.useFakeTimers();
    try {
      const { store, writer } = setup();
      const bus = new EventBus<PointValue>();
      writer.start(bus);

      bus.publish(value('a', 1000, 1));
      expect(store.count()).toBe(0);
      vi.advanceTimersByTime(1000);
      expect(store.count()).toBe(1);

      bus.publish(value('a', 2000, 2));
      writer.stop();
      expect(store.count()).toBe(2);

      bus.publish(value('a', 3000, 3));
      writer.flush();
      expect(store.count()).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps data and reports the error when the store fails, then recovers', () => {
    const onError = vi.fn();
    const { store, writer } = setup([['a', {}]], { onError });
    const original = store.write.bind(store);
    let failing = true;
    vi.spyOn(store, 'write').mockImplementation((rows) => {
      if (failing) throw new Error('disk full');
      original(rows);
    });

    writer.handle(value('a', 1000, 1));
    expect(writer.flush()).toBe(0);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(writer.pending).toBe(1);

    failing = false;
    expect(writer.flush()).toBe(1);
    expect(store.count()).toBe(1);
  });

  it('drops the oldest samples when the buffer limit is exceeded', () => {
    const { store, writer } = setup([['a', {}]], { maxBuffer: 3 });
    for (let i = 1; i <= 5; i += 1) writer.handle(value('a', i * 1000, i));
    writer.flush();
    expect(store.query('a', 0, 100_000).map((r) => r.value)).toEqual([3, 4, 5]);
  });
});
