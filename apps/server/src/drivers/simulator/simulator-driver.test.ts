import { deviceConfig, type PointValue } from '@backnet/shared';
import { describe, expect, it, vi } from 'vitest';
import { EventBus, PointRegistry } from '../../core';
import { SimulatorDriver, type VirtualDeviceConfig } from './simulator-driver';

const parsed = deviceConfig.parse({
  id: 'sim',
  name: 'Simulator',
  protocol: 'virtual',
  points: [
    {
      id: 'temp',
      name: 'Temperature',
      kind: 'sensor',
      source: { generator: 'sine', min: 10, max: 20, periodSec: 100 },
    },
    {
      id: 'setpoint',
      name: 'Setpoint',
      kind: 'number',
      access: 'rw',
      min: 15,
      max: 25,
      source: { generator: 'writable', initial: 21 },
    },
  ],
});
if (parsed.protocol !== 'virtual') throw new Error('test fixture must be a virtual device');
const device: VirtualDeviceConfig = parsed;

function setup() {
  let now = 0;
  const bus = new EventBus<PointValue>();
  const events: PointValue[] = [];
  bus.subscribe((event) => events.push(event));
  const registry = new PointRegistry([device], { bus, clock: () => now });
  const driver = new SimulatorDriver(device, { registry, clock: () => now, tickMs: 1000 });
  return {
    driver,
    registry,
    events,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('SimulatorDriver', () => {
  it('reports every point as soon as it starts', () => {
    const { driver, registry } = setup();
    driver.start();
    driver.stop();
    expect(registry.getValue('sim.temp')?.value).toBeCloseTo(15);
    expect(registry.getValue('sim.setpoint')?.value).toBe(21);
  });

  it('updates generated values on every tick', () => {
    const { driver, registry, advance } = setup();
    driver.start();
    advance(25_000);
    driver.tick();
    expect(registry.getValue('sim.temp')?.value).toBeCloseTo(20);
    driver.stop();
  });

  it('accepts a write to a writable point and publishes it', async () => {
    const { driver, registry, events } = setup();
    driver.start();
    const result = await driver.write('sim.setpoint', 23);
    expect(result).toEqual({ ok: true });
    expect(registry.getValue('sim.setpoint')?.value).toBe(23);
    expect(events.at(-1)).toMatchObject({ pointId: 'sim.setpoint', value: 23 });
    driver.tick();
    expect(registry.getValue('sim.setpoint')?.value).toBe(23);
    driver.stop();
  });

  it('rejects a write to a generated point', async () => {
    const { driver } = setup();
    driver.start();
    const result = await driver.write('sim.temp', 1);
    expect(result).toMatchObject({ ok: false, reason: 'not-writable' });
    driver.stop();
  });

  it('keeps ticking on a timer until stopped', () => {
    vi.useFakeTimers();
    try {
      let now = 0;
      const bus = new EventBus<PointValue>();
      const registry = new PointRegistry([device], { bus, clock: () => now });
      const driver = new SimulatorDriver(device, { registry, clock: () => now, tickMs: 1000 });
      const tick = vi.spyOn(driver, 'tick');

      driver.start();
      expect(tick).toHaveBeenCalledTimes(1);
      now = 3000;
      vi.advanceTimersByTime(3000);
      expect(tick).toHaveBeenCalledTimes(4);

      driver.stop();
      vi.advanceTimersByTime(5000);
      expect(tick).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });
});
