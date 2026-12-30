import { describe, expect, it } from 'vitest';
import { planReads, type ModbusSource, type PlannedPoint } from './plan';

const point = (
  pointId: string,
  address: number,
  dataType: ModbusSource['dataType'] = 'float32',
  type: ModbusSource['type'] = 'holding',
): PlannedPoint => ({
  pointId,
  source: { address, type, dataType, wordOrder: 'big', scale: 1, offset: 0 },
});

describe('planReads', () => {
  it('merges points whose registers touch into one request', () => {
    const blocks = planReads([point('a', 100), point('b', 102), point('c', 104)], 0);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ fn: 'holding', address: 100, count: 6 });
    expect(blocks[0]?.points.map((p) => p.offsetWords)).toEqual([0, 2, 4]);
  });

  it('keeps separate requests across a gap unless it is allowed', () => {
    const points = [point('a', 100), point('b', 110)];
    expect(planReads(points, 0)).toHaveLength(2);
    const merged = planReads(points, 8);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ address: 100, count: 12 });
  });

  it('sizes 64-bit points as four registers', () => {
    expect(planReads([point('e', 3203, 'int64')], 0)[0]).toMatchObject({ address: 3203, count: 4 });
  });

  it('does not mix holding and input registers', () => {
    const blocks = planReads(
      [point('a', 1, 'uint16', 'holding'), point('b', 2, 'uint16', 'input')],
      0,
    );
    expect(blocks.map((b) => b.fn)).toEqual(['holding', 'input']);
  });

  it('never exceeds 125 registers per request', () => {
    const points = Array.from({ length: 70 }, (_unused, i) => point(`p${String(i)}`, i * 2));
    const blocks = planReads(points, 0);
    expect(blocks.every((block) => block.count <= 125)).toBe(true);
    expect(blocks.flatMap((block) => block.points)).toHaveLength(70);
  });

  it('handles overlapping points and unsorted input', () => {
    const blocks = planReads([point('b', 11, 'uint16'), point('a', 10, 'float32')], 0);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ address: 10, count: 2 });
  });
});
