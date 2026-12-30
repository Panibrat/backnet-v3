import path from 'node:path';
import type { PointValue } from '@backnet/shared';
import { describe, expect, it } from 'vitest';
import { loadDevices } from '../config/load-devices';
import { EventBus, PointRegistry, WriteService } from '../core';
import { createDrivers } from './create-drivers';

describe('example configuration end to end', () => {
  it('loads, runs the simulator and accepts a valid write', async () => {
    const loaded = await loadDevices(
      path.resolve(import.meta.dirname, '../../../../config.example/devices'),
    );
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.issues));

    const bus = new EventBus<PointValue>();
    const registry = new PointRegistry(loaded.devices, { bus });
    const { drivers, skipped } = createDrivers(loaded.devices, { registry });
    expect(skipped).toEqual([]);

    for (const driver of drivers) await driver.start();
    try {
      expect(
        registry
          .snapshot()
          .map((v) => v.pointId)
          .sort(),
      ).toEqual(['sim.pump-running', 'sim.room-setpoint', 'sim.room-temp', 'sim.supply-temp']);

      const service = new WriteService({ registry, drivers, readOnly: false });
      expect(await service.write('sim.room-setpoint', 22)).toEqual({ ok: true });
      expect(registry.getValue('sim.room-setpoint')?.value).toBe(22);
      expect(await service.write('sim.room-setpoint', 40)).toMatchObject({
        reason: 'out-of-range',
      });
    } finally {
      for (const driver of drivers) await driver.stop();
    }
  });

  it('skips devices whose protocol has no driver yet', () => {
    const bus = new EventBus<PointValue>();
    const registry = new PointRegistry([], { bus });
    const { drivers, skipped } = createDrivers(
      [
        {
          id: 'meter',
          name: 'Meter',
          protocol: 'modbus',
          connection: { host: 'example.local', port: 502, unitId: 1 },
          polling: { intervalSec: 10, fastIntervalSec: 2 },
          points: [],
        },
      ],
      { registry },
    );
    expect(drivers).toEqual([]);
    expect(skipped).toEqual([{ deviceId: 'meter', protocol: 'modbus' }]);
  });
});
