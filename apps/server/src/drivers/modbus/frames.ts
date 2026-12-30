import { crc16 } from './crc16';

/**
 * `tcp`: Modbus TCP (MBAP header, no CRC).
 * `rtu-over-tcp`: RTU frames with CRC sent through a TCP socket, as a serial device server does.
 */
export type Transport = 'tcp' | 'rtu-over-tcp';
export type ReadFunction = 'holding' | 'input';

export const FUNCTION_CODE: Record<ReadFunction, number> = { holding: 0x03, input: 0x04 };
export const MAX_READ_REGISTERS = 125;

export interface ReadRequest {
  unitId: number;
  fn: ReadFunction;
  address: number;
  count: number;
  transactionId: number;
}

export type ParseResult =
  | { status: 'incomplete' }
  | { status: 'ok'; consumed: number; data: Buffer }
  | { status: 'exception'; consumed: number; code: number }
  | { status: 'invalid'; reason: string };

const EXCEPTION_FLAG = 0x80;

export function encodeReadRequest(transport: Transport, request: ReadRequest): Buffer {
  const pdu = Buffer.alloc(5);
  pdu.writeUInt8(FUNCTION_CODE[request.fn], 0);
  pdu.writeUInt16BE(request.address, 1);
  pdu.writeUInt16BE(request.count, 3);

  if (transport === 'tcp') {
    const header = Buffer.alloc(7);
    header.writeUInt16BE(request.transactionId, 0);
    header.writeUInt16BE(0, 2);
    header.writeUInt16BE(pdu.length + 1, 4);
    header.writeUInt8(request.unitId, 6);
    return Buffer.concat([header, pdu]);
  }

  const body = Buffer.concat([Buffer.from([request.unitId]), pdu]);
  const frame = Buffer.alloc(body.length + 2);
  body.copy(frame);
  frame.writeUInt16LE(crc16(body), body.length);
  return frame;
}

/** Interprets the PDU that follows the unit id: function code, then data or an exception code. */
function parsePdu(pdu: Buffer, request: ReadRequest, consumed: number): ParseResult {
  const code = FUNCTION_CODE[request.fn];
  if (pdu[0] === (code | EXCEPTION_FLAG)) {
    if (pdu.length < 2) return { status: 'invalid', reason: 'truncated exception response' };
    return { status: 'exception', consumed, code: pdu.readUInt8(1) };
  }
  if (pdu[0] !== code) return { status: 'invalid', reason: 'unexpected function code' };
  const byteCount = pdu[1];
  if (byteCount !== request.count * 2 || pdu.length !== 2 + byteCount) {
    return { status: 'invalid', reason: 'unexpected response length' };
  }
  return { status: 'ok', consumed, data: pdu.subarray(2) };
}

function parseTcp(buffer: Buffer, request: ReadRequest): ParseResult {
  if (buffer.length < 7) return { status: 'incomplete' };
  const length = buffer.readUInt16BE(4);
  if (buffer.readUInt16BE(2) !== 0 || length < 2 || length > 254) {
    return { status: 'invalid', reason: 'bad MBAP header' };
  }
  const total = 6 + length;
  if (buffer.length < total) return { status: 'incomplete' };
  if (buffer.readUInt16BE(0) !== request.transactionId) {
    return { status: 'invalid', reason: 'transaction id mismatch' };
  }
  if (buffer.readUInt8(6) !== request.unitId) return { status: 'invalid', reason: 'unit mismatch' };
  return parsePdu(buffer.subarray(7, total), request, total);
}

function parseRtu(buffer: Buffer, request: ReadRequest): ParseResult {
  if (buffer.length >= 1 && buffer[0] !== request.unitId) {
    return { status: 'invalid', reason: 'unit mismatch' };
  }
  if (buffer.length < 2) return { status: 'incomplete' };

  const isException = buffer[1] === (FUNCTION_CODE[request.fn] | EXCEPTION_FLAG);
  let total: number;
  if (isException) {
    total = 5;
  } else {
    if (buffer.length < 3) return { status: 'incomplete' };
    total = 5 + (buffer[2] ?? 0);
  }
  if (buffer.length < total) return { status: 'incomplete' };

  const body = buffer.subarray(0, total - 2);
  if (buffer.readUInt16LE(total - 2) !== crc16(body)) {
    return { status: 'invalid', reason: 'CRC mismatch' };
  }
  return parsePdu(body.subarray(1), request, total);
}

/** Looks at the bytes received so far and says whether they hold a complete valid response. */
export function parseResponse(
  transport: Transport,
  buffer: Buffer,
  request: ReadRequest,
): ParseResult {
  return transport === 'tcp' ? parseTcp(buffer, request) : parseRtu(buffer, request);
}
