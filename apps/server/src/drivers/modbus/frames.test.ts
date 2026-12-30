import { describe, expect, it } from 'vitest';
import { crc16 } from './crc16';
import { encodeReadRequest, parseResponse, type ReadRequest } from './frames';

const request: ReadRequest = {
  unitId: 2,
  fn: 'holding',
  address: 3203,
  count: 2,
  transactionId: 7,
};

const rtu = (...bytes: number[]): Buffer => {
  const body = Buffer.from(bytes);
  const frame = Buffer.alloc(body.length + 2);
  body.copy(frame);
  frame.writeUInt16LE(crc16(body), body.length);
  return frame;
};

describe('encodeReadRequest', () => {
  it('builds an RTU frame with CRC', () => {
    expect(encodeReadRequest('rtu-over-tcp', request)).toEqual(
      rtu(0x02, 0x03, 0x0c, 0x83, 0x00, 0x02),
    );
  });

  it('builds a Modbus TCP frame with an MBAP header', () => {
    expect(encodeReadRequest('tcp', request)).toEqual(
      Buffer.from([0x00, 0x07, 0x00, 0x00, 0x00, 0x06, 0x02, 0x03, 0x0c, 0x83, 0x00, 0x02]),
    );
  });
});

describe('parseResponse (rtu-over-tcp)', () => {
  const ok = rtu(0x02, 0x03, 0x04, 0x12, 0x34, 0x56, 0x78);

  it('returns the register bytes of a complete response', () => {
    expect(parseResponse('rtu-over-tcp', ok, request)).toEqual({
      status: 'ok',
      consumed: ok.length,
      data: Buffer.from([0x12, 0x34, 0x56, 0x78]),
    });
  });

  it('waits for the rest when the response arrives in pieces', () => {
    for (let cut = 0; cut < ok.length; cut += 1) {
      expect(parseResponse('rtu-over-tcp', ok.subarray(0, cut), request).status).toBe('incomplete');
    }
  });

  it('recognises an exception response', () => {
    expect(parseResponse('rtu-over-tcp', rtu(0x02, 0x83, 0x02), request)).toEqual({
      status: 'exception',
      consumed: 5,
      code: 2,
    });
  });

  it.each([
    ['a corrupted CRC', Buffer.concat([ok.subarray(0, ok.length - 1), Buffer.from([0x00])])],
    ['an answer from another unit', rtu(0x03, 0x03, 0x04, 0, 0, 0, 0)],
    ['the wrong number of registers', rtu(0x02, 0x03, 0x02, 0x12, 0x34)],
    ['another function code', rtu(0x02, 0x04, 0x04, 0, 0, 0, 0)],
  ])('rejects %s', (_name, frame) => {
    expect(parseResponse('rtu-over-tcp', frame, request).status).toBe('invalid');
  });
});

describe('parseResponse (tcp)', () => {
  const header = (length: number, transactionId = 7) =>
    Buffer.from([transactionId >> 8, transactionId & 0xff, 0, 0, length >> 8, length & 0xff]);
  const ok = Buffer.concat([header(7), Buffer.from([0x02, 0x03, 0x04, 0x12, 0x34, 0x56, 0x78])]);

  it('returns the register bytes of a complete response', () => {
    expect(parseResponse('tcp', ok, request)).toEqual({
      status: 'ok',
      consumed: ok.length,
      data: Buffer.from([0x12, 0x34, 0x56, 0x78]),
    });
  });

  it('waits for the rest of a partial response', () => {
    expect(parseResponse('tcp', ok.subarray(0, 8), request).status).toBe('incomplete');
  });

  it('recognises an exception response', () => {
    const frame = Buffer.concat([header(3), Buffer.from([0x02, 0x83, 0x02])]);
    expect(parseResponse('tcp', frame, request)).toEqual({
      status: 'exception',
      consumed: 9,
      code: 2,
    });
  });

  it('rejects a response to another transaction', () => {
    const frame = Buffer.concat([
      header(7, 9),
      Buffer.from([0x02, 0x03, 0x04, 0x12, 0x34, 0x56, 0x78]),
    ]);
    expect(parseResponse('tcp', frame, request).status).toBe('invalid');
  });
});
