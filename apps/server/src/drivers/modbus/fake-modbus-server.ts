import net from 'node:net';
import { crc16 } from './crc16';
import { FUNCTION_CODE, type Transport } from './frames';

export interface FakeModbusOptions {
  transport: Transport;
  unitId: number;
  host?: string | undefined;
  port?: number | undefined;
}

/**
 * A small Modbus slave for tests and for running the system without a real meter. It answers
 * read requests (functions 3 and 4) from a register map and replies with exception 2
 * ("illegal data address") for registers that are not defined, like a real device.
 */
export class FakeModbusServer {
  /** Register address to 16-bit value. */
  readonly registers = new Map<number, number>();
  /** Every read request received, for assertions. */
  readonly requests: { fn: number; address: number; count: number }[] = [];
  /** When true the server stays silent, as if the device had stopped answering. */
  silent = false;

  private readonly server: net.Server;
  private readonly sockets = new Set<net.Socket>();
  private readonly options: FakeModbusOptions;

  constructor(options: FakeModbusOptions) {
    this.options = options;
    this.server = net.createServer((socket) => {
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
      socket.on('error', () => undefined);
      let pending = Buffer.alloc(0);
      socket.on('data', (chunk: Buffer) => {
        pending = Buffer.concat([pending, chunk]);
        for (;;) {
          const size = this.requestSize(pending);
          if (size === undefined || pending.length < size) return;
          const frame = pending.subarray(0, size);
          pending = pending.subarray(size);
          this.handle(socket, frame);
        }
      });
    });
  }

  /** Starts listening and returns the port (a free one unless `port` was given). */
  listen(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(this.options.port ?? 0, this.options.host ?? '127.0.0.1', () => {
        const address = this.server.address();
        if (address === null || typeof address === 'string') reject(new Error('no address'));
        else resolve(address.port);
      });
    });
  }

  async close(): Promise<void> {
    this.dropConnections();
    await new Promise<void>((resolve) => {
      this.server.close(() => {
        resolve();
      });
    });
  }

  /** Closes every client connection (the server keeps listening). */
  dropConnections(): void {
    for (const socket of this.sockets) socket.destroy();
  }

  setFloat32(address: number, value: number): void {
    const buffer = Buffer.alloc(4);
    buffer.writeFloatBE(value);
    this.setWords(address, buffer);
  }

  setInt64(address: number, value: bigint): void {
    const buffer = Buffer.alloc(8);
    buffer.writeBigInt64BE(value);
    this.setWords(address, buffer);
  }

  setUint16(address: number, value: number): void {
    this.registers.set(address, value);
  }

  private setWords(address: number, bytes: Buffer): void {
    for (let i = 0; i < bytes.length / 2; i += 1) {
      this.registers.set(address + i, bytes.readUInt16BE(i * 2));
    }
  }

  private requestSize(buffer: Buffer): number | undefined {
    if (this.options.transport === 'rtu-over-tcp') return buffer.length >= 8 ? 8 : undefined;
    if (buffer.length < 6) return undefined;
    return 6 + buffer.readUInt16BE(4);
  }

  private handle(socket: net.Socket, frame: Buffer): void {
    const rtu = this.options.transport === 'rtu-over-tcp';
    const unit = rtu ? frame.readUInt8(0) : frame.readUInt8(6);
    const pdu = rtu ? frame.subarray(1, 6) : frame.subarray(7);
    if (rtu && frame.readUInt16LE(6) !== crc16(frame.subarray(0, 6))) return;
    if (unit !== this.options.unitId || this.silent) return;

    const fn = pdu.readUInt8(0);
    const address = pdu.readUInt16BE(1);
    const count = pdu.readUInt16BE(3);
    this.requests.push({ fn, address, count });

    const supported = fn === FUNCTION_CODE.holding || fn === FUNCTION_CODE.input;
    let response: Buffer;
    if (!supported) {
      response = Buffer.from([fn | 0x80, 0x01]);
    } else if (
      count < 1 ||
      count > 125 ||
      Array.from({ length: count }, (_unused, i) => address + i).some(
        (register) => !this.registers.has(register),
      )
    ) {
      response = Buffer.from([fn | 0x80, 0x02]);
    } else {
      const data = Buffer.alloc(count * 2);
      for (let i = 0; i < count; i += 1)
        data.writeUInt16BE(this.registers.get(address + i) ?? 0, i * 2);
      response = Buffer.concat([Buffer.from([fn, count * 2]), data]);
    }

    if (rtu) {
      const body = Buffer.concat([Buffer.from([unit]), response]);
      const out = Buffer.alloc(body.length + 2);
      body.copy(out);
      out.writeUInt16LE(crc16(body), body.length);
      socket.write(out);
    } else {
      const header = Buffer.alloc(7);
      frame.copy(header, 0, 0, 2);
      header.writeUInt16BE(response.length + 1, 4);
      header.writeUInt8(unit, 6);
      socket.write(Buffer.concat([header, response]));
    }
  }
}
