import type { ModbusSource } from './plan';

export const WORDS_PER_TYPE: Record<ModbusSource['dataType'], number> = {
  uint16: 1,
  int16: 1,
  uint32: 2,
  int32: 2,
  float32: 2,
  uint64: 4,
  int64: 4,
};

/**
 * Reads one value from register data (big-endian words). `wordOrder: 'little'` means the
 * least significant word comes first, as some devices store 32/64-bit values.
 */
export function decodeRegisters(
  data: Buffer,
  offsetWords: number,
  dataType: ModbusSource['dataType'],
  wordOrder: ModbusSource['wordOrder'],
): number {
  const words = WORDS_PER_TYPE[dataType];
  const raw = data.subarray(offsetWords * 2, (offsetWords + words) * 2);
  if (raw.length !== words * 2) throw new RangeError('register data is too short');

  let bytes = raw;
  if (wordOrder === 'little' && words > 1) {
    bytes = Buffer.alloc(raw.length);
    for (let word = 0; word < words; word += 1) {
      raw.copy(bytes, (words - 1 - word) * 2, word * 2, word * 2 + 2);
    }
  }

  switch (dataType) {
    case 'uint16':
      return bytes.readUInt16BE(0);
    case 'int16':
      return bytes.readInt16BE(0);
    case 'uint32':
      return bytes.readUInt32BE(0);
    case 'int32':
      return bytes.readInt32BE(0);
    case 'float32':
      return bytes.readFloatBE(0);
    case 'uint64':
      return Number(bytes.readBigUInt64BE(0));
    case 'int64':
      return Number(bytes.readBigInt64BE(0));
  }
}
