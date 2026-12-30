import { makePointId, type DeviceConfig } from '@backnet/shared';
import type { Driver, PointRegistry, WriteResult, WriteValue } from '../../core';
import { createGenerator, type Generator } from './generators';

export type VirtualDeviceConfig = Extract<DeviceConfig, { protocol: 'virtual' }>;

export interface SimulatorOptions {
  registry: PointRegistry;
  clock?: (() => number) | undefined;
  random?: (() => number) | undefined;
  tickMs?: number | undefined;
}

/** A fake device that produces live-looking values, so the whole system can run without hardware. */
export class SimulatorDriver implements Driver {
  readonly deviceId: string;
  private readonly registry: PointRegistry;
  private readonly clock: () => number;
  private readonly tickMs: number;
  private readonly generators = new Map<string, Generator>();
  private readonly writableValues = new Map<string, WriteValue>();
  private startedAt = 0;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(device: VirtualDeviceConfig, options: SimulatorOptions) {
    this.deviceId = device.id;
    this.registry = options.registry;
    this.clock = options.clock ?? Date.now;
    this.tickMs = options.tickMs ?? 1000;
    const random = options.random ?? Math.random;

    for (const point of device.points) {
      const pointId = makePointId(device.id, point.id);
      if (point.source.generator === 'writable') {
        this.writableValues.set(pointId, point.source.initial);
      } else {
        this.generators.set(pointId, createGenerator(point.source, random));
      }
    }
  }

  start(): void {
    if (this.timer !== undefined) return;
    this.startedAt = this.clock();
    this.tick();
    this.timer = setInterval(() => {
      this.tick();
    }, this.tickMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer === undefined) return;
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Reports every point once. Unchanged values refresh freshness without publishing. */
  tick(): void {
    const elapsedSec = (this.clock() - this.startedAt) / 1000;
    for (const [pointId, generator] of this.generators) {
      this.registry.update(pointId, generator(elapsedSec));
    }
    for (const [pointId, value] of this.writableValues) {
      this.registry.update(pointId, value);
    }
  }

  write(pointId: string, value: WriteValue): Promise<WriteResult> {
    if (!this.writableValues.has(pointId)) {
      return Promise.resolve({
        ok: false,
        reason: 'not-writable',
        message: 'the simulated point is not writable',
      });
    }
    this.writableValues.set(pointId, value);
    this.registry.update(pointId, value);
    return Promise.resolve({ ok: true });
  }
}
