import {
  makePointId,
  type DeviceConfig,
  type PointConfig,
  type PointValue,
  type Quality,
} from '@backnet/shared';
import type { EventBus } from './event-bus';

type RawValue = PointValue['value'];

export interface RegisteredPoint {
  id: string;
  deviceId: string;
  protocol: DeviceConfig['protocol'];
  config: PointConfig;
}

export type UpdateResult = 'published' | 'suppressed' | 'unknown-point' | 'no-value';

export interface PointRegistryOptions {
  bus: EventBus<PointValue>;
  clock?: (() => number) | undefined;
  /** Used for points whose device has no polling interval (e.g. virtual). */
  defaultStaleAfterMs?: number | undefined;
}

interface PointState {
  point: RegisteredPoint;
  staleAfterMs: number;
  /** Last time the driver reported this point, even if the change was suppressed by the deadband. */
  lastSeen: number | undefined;
  current: PointValue | undefined;
}

const STALE_AFTER_POLLS = 3;
const DEFAULT_STALE_AFTER_MS = 60_000;

const roundTo = (value: number, precision: number | undefined): number =>
  precision === undefined ? value : Number(value.toFixed(precision));

const changedEnough = (
  previous: RawValue,
  next: RawValue,
  deadband: number | undefined,
): boolean => {
  if (typeof previous === 'number' && typeof next === 'number') {
    if (deadband === undefined || deadband === 0) return previous !== next;
    return Math.abs(next - previous) >= deadband;
  }
  return previous !== next;
};

export class PointRegistry {
  private readonly states = new Map<string, PointState>();
  private readonly bus: EventBus<PointValue>;
  private readonly clock: () => number;

  constructor(devices: readonly DeviceConfig[], options: PointRegistryOptions) {
    this.bus = options.bus;
    this.clock = options.clock ?? Date.now;
    const defaultStaleAfterMs = options.defaultStaleAfterMs ?? DEFAULT_STALE_AFTER_MS;

    for (const device of devices) {
      const staleAfterMs =
        device.protocol === 'virtual'
          ? defaultStaleAfterMs
          : device.polling.intervalSec * 1000 * STALE_AFTER_POLLS;

      for (const config of device.points) {
        const id = makePointId(device.id, config.id);
        this.states.set(id, {
          point: { id, deviceId: device.id, protocol: device.protocol, config },
          staleAfterMs,
          lastSeen: undefined,
          current: undefined,
        });
      }
    }
  }

  list(): RegisteredPoint[] {
    return [...this.states.values()].map((state) => state.point);
  }

  get(pointId: string): RegisteredPoint | undefined {
    return this.states.get(pointId)?.point;
  }

  getValue(pointId: string): PointValue | undefined {
    return this.states.get(pointId)?.current;
  }

  /** Current values of all points that have received at least one value. */
  snapshot(): PointValue[] {
    const values: PointValue[] = [];
    for (const state of this.states.values()) {
      if (state.current !== undefined) values.push(state.current);
    }
    return values;
  }

  /**
   * Called by drivers with a fresh reading. Publishes only if the value or its
   * quality changed by more than the point's deadband.
   */
  update(pointId: string, raw: RawValue, quality: Quality = 'good'): UpdateResult {
    const state = this.states.get(pointId);
    if (state === undefined) return 'unknown-point';

    const now = this.clock();
    state.lastSeen = now;

    const value = typeof raw === 'number' ? roundTo(raw, state.point.config.precision) : raw;
    const previous = state.current;
    if (
      previous !== undefined &&
      previous.quality === quality &&
      !changedEnough(previous.value, value, state.point.config.deadband)
    ) {
      return 'suppressed';
    }

    return this.publish(state, { pointId, value, ts: now, quality });
  }

  /** Marks the last known value as stale/bad/offline (e.g. the device stopped answering). */
  markQuality(pointId: string, quality: Quality): UpdateResult {
    const state = this.states.get(pointId);
    if (state === undefined) return 'unknown-point';
    const previous = state.current;
    if (previous === undefined) return 'no-value';
    if (previous.quality === quality) return 'suppressed';
    return this.publish(state, { ...previous, ts: this.clock(), quality });
  }

  /** Marks good values as stale if the driver has been silent for too long. Returns how many changed. */
  checkStale(): number {
    const now = this.clock();
    let changed = 0;
    for (const [pointId, state] of this.states) {
      if (
        state.current?.quality === 'good' &&
        state.lastSeen !== undefined &&
        now - state.lastSeen > state.staleAfterMs
      ) {
        this.markQuality(pointId, 'stale');
        changed += 1;
      }
    }
    return changed;
  }

  private publish(state: PointState, value: PointValue): 'published' {
    state.current = value;
    this.bus.publish(value);
    return 'published';
  }
}
