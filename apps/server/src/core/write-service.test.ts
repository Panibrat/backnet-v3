import { deviceConfig, type PointValue } from '@backnet/shared';
import { describe, expect, it, vi } from 'vitest';
import type { Driver } from './driver';
import { EventBus } from './event-bus';
import { PointRegistry } from './point-registry';
import { WriteService } from './write-service';

const device = deviceConfig.parse({
  id: 'sim',
  name: 'Simulator',
  protocol: 'virtual',
  points: [
    { id: 'sensor', name: 'Sensor', kind: 'sensor', source: { generator: 'constant', value: 1 } },
    {
      id: 'setpoint',
      name: 'Setpoint',
      kind: 'number',
      access: 'rw',
      min: 15,
      max: 25,
      source: { generator: 'writable', initial: 20 },
    },
    {
      id: 'lamp',
      name: 'Lamp',
      kind: 'switch',
      access: 'rw',
      source: { generator: 'writable', initial: false },
    },
  ],
});

function setup(options: { readOnly?: boolean; withDriver?: boolean } = {}) {
  const registry = new PointRegistry([device], { bus: new EventBus<PointValue>() });
  const write = vi.fn(() => Promise.resolve({ ok: true } as const));
  const driver: Driver = { deviceId: 'sim', start: vi.fn(), stop: vi.fn(), write };
  const service = new WriteService({
    registry,
    drivers: options.withDriver === false ? [] : [driver],
    readOnly: options.readOnly ?? false,
  });
  return { service, write };
}

describe('WriteService', () => {
  it('passes a valid write to the driver', async () => {
    const { service, write } = setup();
    expect(await service.write('sim.setpoint', 22)).toEqual({ ok: true });
    expect(write).toHaveBeenCalledWith('sim.setpoint', 22);
  });

  it('rejects everything in read-only mode', async () => {
    const { service, write } = setup({ readOnly: true });
    expect(await service.write('sim.setpoint', 22)).toMatchObject({
      ok: false,
      reason: 'read-only-mode',
    });
    expect(write).not.toHaveBeenCalled();
  });

  it('rejects an unknown point', async () => {
    const { service } = setup();
    expect(await service.write('sim.nope', 1)).toMatchObject({ reason: 'unknown-point' });
  });

  it('rejects a write to a read-only point', async () => {
    const { service, write } = setup();
    expect(await service.write('sim.sensor', 1)).toMatchObject({ reason: 'not-writable' });
    expect(write).not.toHaveBeenCalled();
  });

  it.each([14.9, 25.1, -100])('rejects an out-of-range number (%s)', async (value) => {
    const { service, write } = setup();
    expect(await service.write('sim.setpoint', value)).toMatchObject({ reason: 'out-of-range' });
    expect(write).not.toHaveBeenCalled();
  });

  it.each([15, 25])('accepts the range boundaries (%s)', async (value) => {
    const { service } = setup();
    expect(await service.write('sim.setpoint', value)).toEqual({ ok: true });
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, '20', true])(
    'rejects a non-finite or wrongly typed number (%s)',
    async (value) => {
      const { service, write } = setup();
      expect(await service.write('sim.setpoint', value)).toMatchObject({
        reason: 'invalid-value',
      });
      expect(write).not.toHaveBeenCalled();
    },
  );

  it('requires a boolean for a switch', async () => {
    const { service } = setup();
    expect(await service.write('sim.lamp', 1)).toMatchObject({ reason: 'invalid-value' });
    expect(await service.write('sim.lamp', true)).toEqual({ ok: true });
  });

  it('reports a missing driver', async () => {
    const { service } = setup({ withDriver: false });
    expect(await service.write('sim.setpoint', 20)).toMatchObject({ reason: 'no-driver' });
  });

  it('turns a throwing driver into a failed result', async () => {
    const registry = new PointRegistry([device], { bus: new EventBus<PointValue>() });
    const driver: Driver = {
      deviceId: 'sim',
      start: vi.fn(),
      stop: vi.fn(),
      write: () => Promise.reject(new Error('device unreachable')),
    };
    const service = new WriteService({ registry, drivers: [driver], readOnly: false });
    expect(await service.write('sim.setpoint', 20)).toEqual({
      ok: false,
      reason: 'driver-error',
      message: 'device unreachable',
    });
  });
});
