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
