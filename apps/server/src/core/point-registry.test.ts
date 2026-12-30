import { deviceConfig, type PointValue } from '@backnet/shared';
import { describe, expect, it, vi } from 'vitest';
import { EventBus } from './event-bus';
import { PointRegistry } from './point-registry';
import { startStaleMonitor } from './stale-monitor';

const simulator = deviceConfig.parse({
  id: 'sim',
  name: 'Simulator',
  protocol: 'virtual',
  points: [
    {
      id: 'temp',
      name: 'Temperature',
      kind: 'sensor',
      deadband: 0.5,
      precision: 1,
      source: { generator: 'constant', value: 0 },
    },
    {
      id: 'pump',
      name: 'Pump',
      kind: 'binary_sensor',
      source: { generator: 'toggle', periodSec: 10 },
    },
  ],
});

const meter = deviceConfig.parse({
  id: 'meter',
  name: 'Meter',
  protocol: 'modbus',
  connection: { host: 'example.local' },
  polling: { intervalSec: 10 },
  points: [
    { id: 'energy', name: 'Energy', kind: 'sensor', source: { address: 1, type: 'holding' } },
  ],
});

function setup(devices = [simulator, meter]) {
  let now = 1_000_000;
  const bus = new EventBus<PointValue>();
  const events: PointValue[] = [];
  bus.subscribe((event) => events.push(event));
  const registry = new PointRegistry(devices, {
    bus,
    clock: () => now,
    defaultStaleAfterMs: 60_000,
  });
  return {
    registry,
    events,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('PointRegistry', () => {
  it('registers points under device-prefixed ids', () => {
    const { registry } = setup();
    expect(registry.list().map((p) => p.id)).toEqual(['sim.temp', 'sim.pump', 'meter.energy']);
    expect(registry.get('sim.temp')?.deviceId).toBe('sim');
  });

  it('ignores updates for unknown points', () => {
    const { registry, events } = setup();
    expect(registry.update('sim.nope', 1)).toBe('unknown-point');
    expect(events).toHaveLength(0);
  });

  it('publishes the first value', () => {
    const { registry, events } = setup();
    expect(registry.update('sim.temp', 20)).toBe('published');
    expect(events).toEqual([{ pointId: 'sim.temp', value: 20, ts: 1_000_000, quality: 'good' }]);
    expect(registry.snapshot()).toHaveLength(1);
  });

  it('suppresses changes smaller than the deadband and publishes larger ones', () => {
    const { registry, events } = setup();
    registry.update('sim.temp', 20);
    expect(registry.update('sim.temp', 20.3)).toBe('suppressed');
    expect(registry.update('sim.temp', 20.5)).toBe('published');
    expect(events.map((e) => e.value)).toEqual([20, 20.5]);
  });

  it('publishes a slow drift once it accumulates past the deadband', () => {
    const { registry, events } = setup();
    registry.update('sim.temp', 20);
    registry.update('sim.temp', 20.2);
    registry.update('sim.temp', 20.4);
    registry.update('sim.temp', 20.6);
    expect(events.map((e) => e.value)).toEqual([20, 20.6]);
  });

  it('rounds numeric values to the configured precision', () => {
    const { registry } = setup();
    registry.update('sim.temp', 20.123456);
    expect(registry.getValue('sim.temp')?.value).toBe(20.1);
  });

  it('publishes a boolean only when it changes', () => {
    const { registry, events } = setup();
    registry.update('sim.pump', false);
    registry.update('sim.pump', false);
    registry.update('sim.pump', true);
    expect(events.map((e) => e.value)).toEqual([false, true]);
  });

  it('publishes again when quality changes even if the value does not', () => {
    const { registry, events } = setup();
    registry.update('sim.temp', 20);
    expect(registry.markQuality('sim.temp', 'offline')).toBe('published');
    expect(registry.markQuality('sim.temp', 'offline')).toBe('suppressed');
    expect(registry.update('sim.temp', 20)).toBe('published');
    expect(events.map((e) => e.quality)).toEqual(['good', 'offline', 'good']);
  });

  it('cannot mark quality for a point that never had a value', () => {
    const { registry } = setup();
    expect(registry.markQuality('sim.temp', 'offline')).toBe('no-value');
  });

  describe('staleness', () => {
    it('marks a silent point stale after the default timeout', () => {
      const { registry, events, advance } = setup();
      registry.update('sim.temp', 20);
      advance(59_000);
      expect(registry.checkStale()).toBe(0);
      advance(2_000);
      expect(registry.checkStale()).toBe(1);
      expect(events.at(-1)).toMatchObject({ pointId: 'sim.temp', value: 20, quality: 'stale' });
    });

    it('uses three polling intervals for polled devices', () => {
      const { registry, advance } = setup();
      registry.update('meter.energy', 5);
      advance(29_000);
      expect(registry.checkStale()).toBe(0);
      advance(2_000);
      expect(registry.checkStale()).toBe(1);
    });

    it('does not mark a point stale while updates arrive inside the deadband', () => {
      const { registry, advance } = setup();
      registry.update('sim.temp', 20);
      advance(50_000);
      registry.update('sim.temp', 20.1);
      advance(50_000);
      expect(registry.checkStale()).toBe(0);
    });

    it('returns to good on the next update', () => {
      const { registry, events, advance } = setup();
      registry.update('sim.temp', 20);
      advance(61_000);
      registry.checkStale();
      registry.update('sim.temp', 20);
      expect(events.map((e) => e.quality)).toEqual(['good', 'stale', 'good']);
    });
  });
});

describe('startStaleMonitor', () => {
  it('checks staleness periodically and can be stopped', () => {
    vi.useFakeTimers();
    try {
      const bus = new EventBus<PointValue>();
      const events: PointValue[] = [];
      bus.subscribe((event) => events.push(event));
      const registry = new PointRegistry([simulator], {
        bus,
        clock: () => Date.now(),
        defaultStaleAfterMs: 10_000,
      });
      const stop = startStaleMonitor(registry, 1_000);

      registry.update('sim.temp', 20);
      vi.advanceTimersByTime(12_000);
      expect(events.at(-1)?.quality).toBe('stale');

      stop();
      registry.update('sim.temp', 20);
      vi.advanceTimersByTime(60_000);
      expect(events.at(-1)?.quality).toBe('good');
    } finally {
      vi.useRealTimers();
    }
  });
});
