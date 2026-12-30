import { describe, expect, it } from 'vitest';
import { decodeRegisters } from './decode';

const f32 = (value: number) => {
  const buffer = Buffer.alloc(4);
  buffer.writeFloatBE(value);
  return buffer;
};

describe('decodeRegisters', () => {
  it('reads 16-bit values, signed and unsigned', () => {
    const data = Buffer.from([0xff, 0xfe, 0x00, 0x05]);
    expect(decodeRegisters(data, 0, 'int16', 'big')).toBe(-2);
    expect(decodeRegisters(data, 0, 'uint16', 'big')).toBe(0xfffe);
    expect(decodeRegisters(data, 1, 'uint16', 'big')).toBe(5);
  });

  it('reads float32 at an offset inside a larger block', () => {
    const data = Buffer.concat([Buffer.alloc(2), f32(230.5)]);
    expect(decodeRegisters(data, 1, 'float32', 'big')).toBe(230.5);
  });

  it('swaps words for little word order', () => {
    const big = f32(50.25);
    const swapped = Buffer.from([big[2] ?? 0, big[3] ?? 0, big[0] ?? 0, big[1] ?? 0]);
    expect(decodeRegisters(swapped, 0, 'float32', 'little')).toBe(50.25);
    expect(decodeRegisters(Buffer.from([0, 1, 0, 0]), 0, 'uint32', 'little')).toBe(1);
  });

  it('reads 64-bit integers', () => {
    const data = Buffer.alloc(8);
    data.writeBigInt64BE(123_456_789_012n);
    expect(decodeRegisters(data, 0, 'int64', 'big')).toBe(123_456_789_012);
    data.writeBigUInt64BE(2n ** 40n);
    expect(decodeRegisters(data, 0, 'uint64', 'big')).toBe(2 ** 40);
  });

  it('refuses to read past the end of the data', () => {
    expect(() => decodeRegisters(Buffer.alloc(2), 0, 'float32', 'big')).toThrow(RangeError);
  });
});
