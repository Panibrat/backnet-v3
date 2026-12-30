import type { Driver, WriteResult, WriteValue } from './driver';
import type { PointRegistry, RegisteredPoint } from './point-registry';

export interface WriteServiceOptions {
  registry: PointRegistry;
  drivers: readonly Driver[];
  /** Global kill switch: when true, every write is rejected. */
  readOnly: boolean;
}

const fail = (
  reason: Extract<WriteResult, { ok: false }>['reason'],
  message: string,
): WriteResult => ({
  ok: false,
  reason,
  message,
});

function validateValue(point: RegisteredPoint, value: WriteValue): WriteResult {
  const { kind, min, max } = point.config;

  if (kind === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return fail('invalid-value', 'a finite number is required');
    }
    if ((min !== undefined && value < min) || (max !== undefined && value > max)) {
      return fail('out-of-range', `value must be between ${String(min)} and ${String(max)}`);
    }
  } else if (kind === 'switch') {
    if (typeof value !== 'boolean') return fail('invalid-value', 'a boolean is required');
  } else if (kind === 'select') {
    if (typeof value !== 'string') return fail('invalid-value', 'a string is required');
  }
  return { ok: true };
}

/**
 * The only entry point for writing to equipment. Checks the global read-only
 * switch, the point's access and the value range before a driver is called.
 */
export class WriteService {
  private readonly registry: PointRegistry;
  private readonly drivers: Map<string, Driver>;
  private readonly readOnly: boolean;

  constructor(options: WriteServiceOptions) {
    this.registry = options.registry;
    this.drivers = new Map(options.drivers.map((driver) => [driver.deviceId, driver]));
    this.readOnly = options.readOnly;
  }

  async write(pointId: string, value: WriteValue): Promise<WriteResult> {
    if (this.readOnly) return fail('read-only-mode', 'the server is in read-only mode');

    const point = this.registry.get(pointId);
    if (point === undefined) return fail('unknown-point', `unknown point "${pointId}"`);
    if (point.config.access !== 'rw') return fail('not-writable', 'the point is read-only');

    const validation = validateValue(point, value);
    if (!validation.ok) return validation;

    const driver = this.drivers.get(point.deviceId);
    if (driver === undefined) return fail('no-driver', 'no driver is running for this device');

    try {
      return await driver.write(pointId, value);
    } catch (error) {
      return fail('driver-error', error instanceof Error ? error.message : 'driver failed');
    }
  }
}
