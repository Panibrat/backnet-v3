import type { DeviceConfig } from '@backnet/shared';
import { WORDS_PER_TYPE } from './decode';
import { MAX_READ_REGISTERS, type ReadFunction } from './frames';

export type ModbusDeviceConfig = Extract<DeviceConfig, { protocol: 'modbus' }>;
export type ModbusSource = ModbusDeviceConfig['points'][number]['source'];

export interface BlockPoint {
  /** Full id, `<device>.<point>`. */
  pointId: string;
  /** Distance from the block start, in registers. */
  offsetWords: number;
  dataType: ModbusSource['dataType'];
  wordOrder: ModbusSource['wordOrder'];
  scale: number;
  offset: number;
}

/** One read request that covers one or more points. */
export interface ReadBlock {
  fn: ReadFunction;
  address: number;
  count: number;
  points: BlockPoint[];
}

export interface PlannedPoint {
  pointId: string;
  source: ModbusSource;
}

/**
 * Groups points into as few read requests as possible. Points whose registers touch (or lie
 * within `maxGap` registers of each other) share a request; a request never exceeds the
 * protocol limit. Points of different register types are never mixed.
 */
export function planReads(points: readonly PlannedPoint[], maxGap: number): ReadBlock[] {
  const blocks: ReadBlock[] = [];

  for (const fn of ['holding', 'input'] as const) {
    const sorted = points
      .filter((point) => point.source.type === fn)
      .sort((a, b) => a.source.address - b.source.address);

    let current: ReadBlock | undefined;
    for (const { pointId, source } of sorted) {
      const words = WORDS_PER_TYPE[source.dataType];
      const end = source.address + words;
      const fits =
        current !== undefined &&
        source.address <= current.address + current.count + maxGap &&
        Math.max(end, current.address + current.count) - current.address <= MAX_READ_REGISTERS;

      if (current === undefined || !fits) {
        current = { fn, address: source.address, count: words, points: [] };
        blocks.push(current);
      }
      current.count = Math.max(current.count, end - current.address);
      current.points.push({
        pointId,
        offsetWords: source.address - current.address,
        dataType: source.dataType,
        wordOrder: source.wordOrder,
        scale: source.scale,
        offset: source.offset,
      });
    }
  }
  return blocks;
}
