import { z } from 'zod';

export const pointKind = z.enum(['sensor', 'binary_sensor', 'switch', 'number', 'select']);
export type PointKind = z.infer<typeof pointKind>;

export const pointAccess = z.enum(['r', 'rw']);
export type PointAccess = z.infer<typeof pointAccess>;

const identifier = z
  .string()
  .regex(
    /^[a-z0-9][a-z0-9_-]*$/i,
    'use letters, digits, "_" or "-", starting with a letter or digit',
  );

export const trendConfig = z.object({
  enabled: z.boolean().default(true),
  intervalSec: z.number().positive().optional(),
  retentionDays: z.number().int().positive().default(30),
  color: z.string().optional(),
});

const pointCommon = {
  id: identifier,
  name: z.string().min(1),
  description: z.string().optional(),
  kind: pointKind,
  access: pointAccess.default('r'),
  unit: z.string().optional(),
  precision: z.number().int().min(0).max(6).optional(),
  deadband: z.number().nonnegative().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  group: identifier.optional(),
  zone: identifier.optional(),
  trend: trendConfig.optional(),
};

const makePoint = <S extends z.ZodType>(source: S) =>
  z
    .object({ ...pointCommon, source })
    .refine((p) => p.min === undefined || p.max === undefined || p.min <= p.max, {
      error: 'min must be less than or equal to max',
      path: ['min'],
    })
    .refine((p) => p.kind !== 'binary_sensor' || p.access === 'r', {
      error: 'binary_sensor points are read-only',
      path: ['access'],
    })
    .refine(
      (p) =>
        !(p.kind === 'number' && p.access === 'rw') || (p.min !== undefined && p.max !== undefined),
      {
        error: 'writable number points require both min and max',
        path: ['min'],
      },
    );

const numberOrBoolean = z.union([z.number(), z.boolean()]);

export const virtualSource = z.discriminatedUnion('generator', [
  z.object({ generator: z.literal('constant'), value: numberOrBoolean }),
  z.object({
    generator: z.literal('sine'),
    min: z.number(),
    max: z.number(),
    periodSec: z.number().positive(),
  }),
  z.object({
    generator: z.literal('random-walk'),
    start: z.number(),
    step: z.number().positive(),
    min: z.number(),
    max: z.number(),
  }),
  z.object({ generator: z.literal('toggle'), periodSec: z.number().positive() }),
  z.object({ generator: z.literal('writable'), initial: numberOrBoolean }),
]);

export type VirtualSource = z.infer<typeof virtualSource>;

export const bacnetSource = z.object({
  type: z.enum(['AI', 'AO', 'AV', 'BI', 'BO', 'BV']),
  instance: z.number().int().nonnegative(),
});

export const modbusSource = z.object({
  address: z.number().int().nonnegative(),
  type: z.enum(['holding', 'input', 'coil', 'discrete']),
  dataType: z
    .enum(['uint16', 'int16', 'uint32', 'int32', 'uint64', 'int64', 'float32'])
    .default('uint16'),
  wordOrder: z.enum(['big', 'little']).default('big'),
  scale: z.number().default(1),
  offset: z.number().default(0),
});

const polling = z
  .object({
    intervalSec: z.number().positive().default(10),
    fastIntervalSec: z.number().positive().default(2),
  })
  .default({ intervalSec: 10, fastIntervalSec: 2 });

const port = (fallback: number) => z.number().int().min(1).max(65535).default(fallback);

const deviceBase = { id: identifier, name: z.string().min(1) };

const uniquePointIds = (device: { points: { id: string }[] }) =>
  new Set(device.points.map((p) => p.id)).size === device.points.length;

const uniquePointIdsIssue = {
  error: 'point ids must be unique within a device',
  path: ['points'],
};

export const virtualDevice = z
  .object({
    ...deviceBase,
    protocol: z.literal('virtual'),
    points: z.array(makePoint(virtualSource)).min(1),
  })
  .refine(uniquePointIds, uniquePointIdsIssue);

export const modbusDevice = z
  .object({
    ...deviceBase,
    protocol: z.literal('modbus'),
    connection: z.object({
      host: z.string().min(1),
      port: port(502),
      unitId: z.number().int().min(0).max(255).default(1),
      /**
       * `tcp`: Modbus TCP. `rtu-over-tcp`: raw RTU frames with CRC over a TCP socket, which is what a
       * serial device server (e.g. Moxa NPort) speaks; it is not Modbus TCP.
       */
      transport: z.enum(['tcp', 'rtu-over-tcp']).default('tcp'),
      timeoutMs: z.number().int().min(100).max(60_000).default(3000),
      /** Registers that may be read needlessly to merge neighbouring points into one request. */
      maxGapRegisters: z.number().int().min(0).max(50).default(0),
    }),
    polling,
    points: z.array(makePoint(modbusSource)).min(1),
  })
  .refine(uniquePointIds, uniquePointIdsIssue);

export const bacnetDevice = z
  .object({
    ...deviceBase,
    protocol: z.literal('bacnet'),
    connection: z.object({ host: z.string().min(1), port: port(47808) }),
    polling,
    points: z.array(makePoint(bacnetSource)).min(1),
  })
  .refine(uniquePointIds, uniquePointIdsIssue);

export const deviceConfig = z.discriminatedUnion('protocol', [
  virtualDevice,
  modbusDevice,
  bacnetDevice,
]);

export type DeviceConfig = z.infer<typeof deviceConfig>;
export type PointConfig = DeviceConfig['points'][number];

export const makePointId = (deviceId: string, pointId: string): string => `${deviceId}.${pointId}`;
