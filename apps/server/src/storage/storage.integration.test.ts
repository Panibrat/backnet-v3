import path from 'node:path';
import type { PointValue } from '@backnet/shared';
import { describe, expect, it, vi } from 'vitest';
import { loadDevices } from '../config/load-devices';
import { EventBus, PointRegistry } from '../core';
import { createDrivers } from '../drivers/create-drivers';
import { migrate, openDatabase } from './database';
import { HistoryStore } from './history-store';
import { HistoryWriter } from './history-writer';
import { migrations } from './migrations';
import { pruneHistory, trendedPoints } from './trend-settings';

describe('history storage with the example configuration', () => {
  it('records trended points from the simulator and prunes by retention', async () => {
    const loaded = await loadDevices(
      path.resolve(import.meta.dirname, '../../../../config.example/devices'),
    );
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.issues));

    vi.useFakeTimers();
    vi.setSystemTime(1_700_000_000_000);
    try {
      const bus = new EventBus<PointValue>();
      const registry = new PointRegistry(loaded.devices, { bus });
      const db = openDatabase(':memory:');
      migrate(db, migrations);
      const store = new HistoryStore(db);

      const trended = trendedPoints(registry.list());
      expect([...trended.keys()].sort()).toEqual(['sim.room-temp', 'sim.supply-temp']);

      const writer = new HistoryWriter(trended, { store });
      writer.start(bus);

      const { drivers } = createDrivers(loaded.devices, { registry });
      for (const driver of drivers) await driver.start();
      vi.advanceTimersByTime(60_000);
      for (const driver of drivers) await driver.stop();
      writer.stop();

      const now = Date.now();
      expect(store.query('sim.room-temp', 0, now).length).toBeGreaterThan(0);
      expect(store.query('sim.pump-running', 0, now)).toEqual([]);

      const days31 = 31 * 86_400_000;
      expect(pruneHistory(store, registry.list(), now + days31)).toBeGreaterThan(0);
      expect(store.count()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
