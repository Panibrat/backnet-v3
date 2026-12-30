import { describe, expect, it } from 'vitest';
import { deviceConfig, makePointId } from './device-config';

const sensor = {
  id: 't1',
  name: 'Temp',
  kind: 'sensor',
  source: { generator: 'constant', value: 1 },
};

const virtual = (points: unknown[]) => ({ id: 'sim', name: 'Sim', protocol: 'virtual', points });

describe('deviceConfig', () => {
  it('applies defaults', () => {
    const parsed = deviceConfig.parse(virtual([sensor]));
    expect(parsed.points[0]?.access).toBe('r');
  });

  it('parses a modbus device with connection defaults', () => {
    const parsed = deviceConfig.parse({
      id: 'meter',
      name: 'Meter',
      protocol: 'modbus',
      connection: { host: 'example.local' },
      points: [
        {
          id: 'energy',
          name: 'Energy',
          kind: 'sensor',
          source: { address: 100, type: 'holding' },
        },
      ],
    });
    expect(parsed.protocol).toBe('modbus');
    if (parsed.protocol === 'modbus') {
      expect(parsed.connection.port).toBe(502);
      expect(parsed.polling.intervalSec).toBe(10);
    }
  });

  describe('modbus transport and 64-bit values', () => {
    const modbus = (connection: object, dataType = 'uint16') => ({
      id: 'meter',
      name: 'Meter',
      protocol: 'modbus',
      connection: { host: 'example.local', ...connection },
      points: [
        {
          id: 'energy',
          name: 'Energy',
          kind: 'sensor',
          source: { address: 3203, type: 'holding', dataType },
        },
      ],
    });

    it('defaults to Modbus TCP with a 3 s timeout and no register gaps', () => {
      const parsed = deviceConfig.parse(modbus({}));
      if (parsed.protocol !== 'modbus') throw new Error('expected modbus');
      expect(parsed.connection).toMatchObject({
        transport: 'tcp',
        timeoutMs: 3000,
        maxGapRegisters: 0,
      });
    });

    it('accepts RTU over TCP and 64-bit integers', () => {
      const parsed = deviceConfig.parse(modbus({ transport: 'rtu-over-tcp' }, 'int64'));
      if (parsed.protocol !== 'modbus') throw new Error('expected modbus');
      expect(parsed.connection.transport).toBe('rtu-over-tcp');
      expect(parsed.points[0]?.source.dataType).toBe('int64');
    });

    it.each([
      ['an unknown transport', { transport: 'serial' }],
      ['a timeout that is too short', { timeoutMs: 10 }],
      ['a gap that is too large', { maxGapRegisters: 500 }],
    ])('rejects %s', (_name, connection) => {
      expect(deviceConfig.safeParse(modbus(connection)).success).toBe(false);
    });
  });

  it('rejects a writable number point without min and max', () => {
    const result = deviceConfig.safeParse(
      virtual([
        {
          id: 'sp',
          name: 'Setpoint',
          kind: 'number',
          access: 'rw',
          source: { generator: 'writable', initial: 20 },
        },
      ]),
    );
    expect(result.success).toBe(false);
  });

  it('rejects min greater than max', () => {
    const result = deviceConfig.safeParse(virtual([{ ...sensor, min: 10, max: 5 }]));
    expect(result.success).toBe(false);
  });

  it('rejects a writable binary_sensor', () => {
    const result = deviceConfig.safeParse(
      virtual([{ ...sensor, kind: 'binary_sensor', access: 'rw' }]),
    );
    expect(result.success).toBe(false);
  });

  it('rejects duplicate point ids within a device', () => {
    const result = deviceConfig.safeParse(virtual([sensor, sensor]));
    expect(result.success).toBe(false);
  });

  it('rejects an invalid identifier', () => {
    const result = deviceConfig.safeParse(virtual([{ ...sensor, id: 'bad id!' }]));
    expect(result.success).toBe(false);
  });

  it('rejects a source that does not match the device protocol', () => {
    const result = deviceConfig.safeParse({
      id: 'nae',
      name: 'Controller',
      protocol: 'bacnet',
      connection: { host: 'example.local' },
      points: [{ ...sensor, source: { generator: 'constant', value: 1 } }],
    });
    expect(result.success).toBe(false);
  });
});

describe('makePointId', () => {
  it('joins device and point ids', () => {
    expect(makePointId('sim', 'room-temp')).toBe('sim.room-temp');
  });
});
