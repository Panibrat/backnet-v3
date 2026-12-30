import path from 'node:path';
import type { PointValue } from '@backnet/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadDevices } from '../../config/load-devices';
import { EventBus, PointRegistry } from '../../core';
import { MeterSimulator } from './meter-simulator';
import { ModbusDriver } from './modbus-driver';
import type { ModbusDeviceConfig } from './plan';

const exampleDir = path.resolve(import.meta.dirname, '../../../../../config.example-meter/devices');
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const stop of cleanup.splice(0)) await stop();
});

describe('config.example-meter with the meter simulator', () => {
  it('loads, and every point gets a good value from the simulator', async () => {
    const loaded = await loadDevices(exampleDir);
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.issues));
    const [loadedDevice] = loaded.devices;
    if (loadedDevice?.protocol !== 'modbus') throw new Error('expected a modbus device');
    expect(loadedDevice.connection.transport).toBe('rtu-over-tcp');
    expect(loadedDevice.points).toHaveLength(14);

    const simulator = new MeterSimulator({ unitId: loadedDevice.connection.unitId });
    const port = await simulator.start();
    cleanup.push(() => simulator.stop());

    const device: ModbusDeviceConfig = {
      ...loadedDevice,
      connection: { ...loadedDevice.connection, host: '127.0.0.1', port },
      polling: { ...loadedDevice.polling, intervalSec: 0.05 },
    };
    const registry = new PointRegistry([device], { bus: new EventBus<PointValue>() });
    const driver = new ModbusDriver(device, { registry });
    cleanup.push(() => Promise.resolve(driver.stop()));
    driver.start();

    await vi.waitFor(() => {
      const values = registry.snapshot();
      expect(values).toHaveLength(14);
      expect(values.every((value) => value.quality === 'good')).toBe(true);
    });

    const value = (id: string) => registry.getValue(`meter.${id}`)?.value;
    expect(Number(value('voltage-l1'))).toBeGreaterThan(220);
    expect(Number(value('voltage-l1'))).toBeLessThan(240);
    expect(Number(value('frequency'))).toBeGreaterThan(49.5);
    expect(Number(value('energy-total'))).toBeCloseTo(
      Number(value('energy-day')) + Number(value('energy-night')),
      2,
    );
    // Six requests instead of fourteen: neighbouring registers are read together.
    expect(new Set(simulator.server.requests.map((r) => r.address)).size).toBe(6);
  });
});
