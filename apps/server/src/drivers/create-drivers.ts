import type { DeviceConfig } from '@backnet/shared';
import type { Driver, PointRegistry } from '../core';
import { ModbusDriver, type DriverLogger } from './modbus';
import { SimulatorDriver } from './simulator/simulator-driver';

export interface SkippedDevice {
  deviceId: string;
  protocol: DeviceConfig['protocol'];
}

export interface CreateDriversOptions {
  registry: PointRegistry;
  clock?: (() => number) | undefined;
  logger?: DriverLogger | undefined;
}

/** Creates a driver for every device whose protocol is implemented; reports the rest. */
export function createDrivers(
  devices: readonly DeviceConfig[],
  options: CreateDriversOptions,
): { drivers: Driver[]; skipped: SkippedDevice[] } {
  const drivers: Driver[] = [];
  const skipped: SkippedDevice[] = [];

  for (const device of devices) {
    if (device.protocol === 'virtual') {
      drivers.push(
        new SimulatorDriver(device, { registry: options.registry, clock: options.clock }),
      );
    } else if (device.protocol === 'modbus') {
      drivers.push(
        new ModbusDriver(device, { registry: options.registry, logger: options.logger }),
      );
    } else {
      skipped.push({ deviceId: device.id, protocol: device.protocol });
    }
  }
  return { drivers, skipped };
}
