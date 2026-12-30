import { deviceConfig, type PointValue } from '@backnet/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventBus, PointRegistry } from '../../core';
import { FakeModbusServer } from './fake-modbus-server';
import { ModbusDriver, type DriverLogger } from './modbus-driver';
import type { ModbusDeviceConfig } from './plan';
import type { Transport } from './frames';

const servers: FakeModbusServer[] = [];
const drivers: ModbusDriver[] = [];

afterEach(async () => {
  for (const driver of drivers.splice(0)) await driver.stop();
  for (const server of servers.splice(0)) await server.close();
});

function meterConfig(port: number, transport: Transport, extra: object = {}): ModbusDeviceConfig {
  const parsed = deviceConfig.parse({
    id: 'meter',
    name: 'Meter',
    protocol: 'modbus',
    connection: { host: '127.0.0.1', port, unitId: 2, transport, timeoutMs: 200 },
    polling: { intervalSec: 0.03 },
    points: [
      {
        id: 'current-l1',
        name: 'I1',
        kind: 'sensor',
        source: { address: 2999, type: 'holding', dataType: 'float32' },
      },
      {
        id: 'current-l2',
        name: 'I2',
        kind: 'sensor',
        source: { address: 3001, type: 'holding', dataType: 'float32' },
      },
      {
        id: 'energy',
        name: 'Energy',
        kind: 'sensor',
        precision: 3,
        source: { address: 3203, type: 'holding', dataType: 'int64', scale: 0.001 },
      },
    ],
    ...extra,
  });
  if (parsed.protocol !== 'modbus') throw new Error('expected a modbus device');
  return parsed;
}

async function setup(transport: Transport, withServer = true) {
  const server = new FakeModbusServer({ transport, unitId: 2 });
  servers.push(server);
  server.setFloat32(2999, 1.5);
  server.setFloat32(3001, 2.25);
  server.setInt64(3203, 123_456n);
  const port = withServer ? await server.listen() : 1;
  const bus = new EventBus<PointValue>();
  const device = meterConfig(port, transport);
  const registry = new PointRegistry([device], { bus });
  const warnings: string[] = [];
  const logger: DriverLogger = {
    info: () => undefined,
    warn: (_fields, message) => warnings.push(message),
  };
  const driver = new ModbusDriver(device, {
    registry,
    logger,
    reconnect: { initialMs: 20, maxMs: 40 },
  });
  drivers.push(driver);
  return { server, registry, driver, warnings, port, device };
}

const quality = (registry: PointRegistry, id: string) => registry.getValue(`meter.${id}`)?.quality;

describe.each(['rtu-over-tcp', 'tcp'] as const)('ModbusDriver over %s', (transport) => {
  it('reads and scales values, merging neighbouring registers into one request', async () => {
    const { server, registry, driver } = await setup(transport);
    driver.start();

    await vi.waitFor(() => {
      expect(registry.getValue('meter.energy')?.value).toBe(123.456);
    });
    expect(registry.getValue('meter.current-l1')?.value).toBe(1.5);
    expect(registry.getValue('meter.current-l2')?.value).toBe(2.25);

    const addresses = server.requests.map((r) => `${String(r.address)}x${String(r.count)}`);
    expect(new Set(addresses)).toEqual(new Set(['2999x4', '3203x4']));
  });

  it('follows changes on the device', async () => {
    const { server, registry, driver } = await setup(transport);
    driver.start();
    await vi.waitFor(() => {
      expect(registry.getValue('meter.current-l1')?.value).toBe(1.5);
    });
    server.setFloat32(2999, 4.75);
    await vi.waitFor(() => {
      expect(registry.getValue('meter.current-l1')?.value).toBe(4.75);
    });
  });
});

describe('ModbusDriver failure handling', () => {
  it('marks points bad when the device refuses a block, and keeps reading the others', async () => {
    const { server, registry, driver, warnings } = await setup('rtu-over-tcp');
    for (const address of [3203, 3204, 3205, 3206]) server.registers.delete(address);
    driver.start();

    await vi.waitFor(() => {
      expect(registry.getValue('meter.current-l1')?.value).toBe(1.5);
    });
    server.setInt64(3203, 5n);
    await vi.waitFor(() => {
      expect(registry.getValue('meter.energy')?.value).toBe(0.005);
    });
    expect(warnings).toEqual(['modbus device refused to read a block']);

    for (const address of [3203, 3204, 3205, 3206]) server.registers.delete(address);
    await vi.waitFor(() => {
      expect(quality(registry, 'energy')).toBe('bad');
    });
    expect(quality(registry, 'current-l1')).toBe('good');
  });

  it('reports offline while the device is unreachable and recovers when it appears', async () => {
    // Find a free port, then leave it closed so the first connection attempts are refused.
    const probe = new FakeModbusServer({ transport: 'rtu-over-tcp', unitId: 2 });
    const port = await probe.listen();
    await probe.close();

    const bus = new EventBus<PointValue>();
    const device = meterConfig(port, 'rtu-over-tcp');
    const registry = new PointRegistry([device], { bus });
    const warnings: string[] = [];
    const driver = new ModbusDriver(device, {
      registry,
      logger: { info: () => undefined, warn: (_fields, message) => warnings.push(message) },
      reconnect: { initialMs: 20, maxMs: 40 },
    });
    drivers.push(driver);
    driver.start();
    await vi.waitFor(() => {
      expect(warnings).toEqual(['modbus device offline']);
    });

    const device2 = new FakeModbusServer({ transport: 'rtu-over-tcp', unitId: 2, port });
    servers.push(device2);
    device2.setFloat32(2999, 7.5);
    device2.setFloat32(3001, 1);
    device2.setInt64(3203, 1n);
    await device2.listen();

    await vi.waitFor(() => {
      expect(registry.getValue('meter.current-l1')?.value).toBe(7.5);
    });
    expect(warnings).toEqual(['modbus device offline']);
  });

  it('goes offline when the connection drops and comes back by itself', async () => {
    const { server, registry, driver } = await setup('rtu-over-tcp');
    driver.start();
    await vi.waitFor(() => {
      expect(quality(registry, 'current-l1')).toBe('good');
    });

    server.silent = true;
    server.dropConnections();
    await vi.waitFor(() => {
      expect(quality(registry, 'current-l1')).toBe('offline');
    });

    server.silent = false;
    await vi.waitFor(() => {
      expect(quality(registry, 'current-l1')).toBe('good');
    });
  });

  it('times out when the device stops answering, then recovers', async () => {
    const { server, registry, driver } = await setup('rtu-over-tcp');
    driver.start();
    await vi.waitFor(() => {
      expect(quality(registry, 'current-l1')).toBe('good');
    });

    server.silent = true;
    await vi.waitFor(() => {
      expect(quality(registry, 'current-l1')).toBe('offline');
    });
    server.silent = false;
    await vi.waitFor(() => {
      expect(quality(registry, 'current-l1')).toBe('good');
    });
  });
});

describe('ModbusDriver lifecycle', () => {
  it('start returns immediately even when the device is down', async () => {
    const { driver } = await setup('rtu-over-tcp', false);
    const started = Date.now();
    driver.start();
    expect(Date.now() - started).toBeLessThan(50);
  });

  it('stops polling after stop()', async () => {
    const { server, driver } = await setup('rtu-over-tcp');
    driver.start();
    await vi.waitFor(() => {
      expect(server.requests.length).toBeGreaterThan(0);
    });
    await driver.stop();
    const seen = server.requests.length;
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(server.requests.length).toBe(seen);
  });

  it('refuses to write', async () => {
    const { driver } = await setup('rtu-over-tcp');
    expect(await driver.write()).toMatchObject({ ok: false, reason: 'not-writable' });
  });

  it('rejects unsupported register types with a readable message', () => {
    const device = deviceConfig.parse({
      id: 'plc',
      name: 'PLC',
      protocol: 'modbus',
      connection: { host: '127.0.0.1' },
      points: [
        { id: 'run', name: 'Run', kind: 'binary_sensor', source: { address: 1, type: 'coil' } },
      ],
    });
    if (device.protocol !== 'modbus') throw new Error('expected a modbus device');
    const registry = new PointRegistry([device], { bus: new EventBus<PointValue>() });
    expect(() => new ModbusDriver(device, { registry })).toThrow(/point "run" uses coil/);
  });
});
