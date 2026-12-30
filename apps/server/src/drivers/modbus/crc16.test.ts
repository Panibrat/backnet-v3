import { describe, expect, it } from 'vitest';
import { crc16 } from './crc16';

describe('crc16', () => {
  it('matches the well-known Modbus example (read 10 holding registers from unit 1)', () => {
    // Frame 01 03 00 00 00 0A is followed by the CRC bytes C5 CD (low byte first).
    expect(crc16(Buffer.from([0x01, 0x03, 0x00, 0x00, 0x00, 0x0a]))).toBe(0xcdc5);
  });

  it('is 0xFFFF for empty input', () => {
    expect(crc16(new Uint8Array())).toBe(0xffff);
  });
});
