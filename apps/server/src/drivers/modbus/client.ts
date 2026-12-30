import net from 'node:net';
import {
  encodeReadRequest,
  MAX_READ_REGISTERS,
  parseResponse,
  type ReadFunction,
  type ReadRequest,
  type Transport,
} from './frames';

export type ModbusErrorKind = 'timeout' | 'connection' | 'exception' | 'protocol';

export class ModbusError extends Error {
  constructor(
    readonly kind: ModbusErrorKind,
    message: string,
    /** Modbus exception code, for `exception`. */
    readonly code?: number,
  ) {
    super(message);
    this.name = 'ModbusError';
  }
}

export interface ModbusClientOptions {
  host: string;
  port: number;
  unitId: number;
  transport: Transport;
  timeoutMs: number;
}

interface Pending {
  onData: (chunk: Buffer) => void;
  onClose: (error: ModbusError) => void;
}

/**
 * A read-only Modbus client. One request is in flight at a time (a serial line behind a
 * device server cannot do more). After a timeout or a malformed response the connection is
 * closed, because a late answer would otherwise be mistaken for the answer to the next request.
 */
export class ModbusClient {
  private socket: net.Socket | undefined;
  private queue: Promise<unknown> = Promise.resolve();
  private transactionId = 0;
  private pending: Pending | undefined;

  constructor(private readonly options: ModbusClientOptions) {}

  get isConnected(): boolean {
    return this.socket !== undefined && !this.socket.destroyed;
  }

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: this.options.host, port: this.options.port });
      socket.setNoDelay(true);

      const fail = (message: string) => {
        clearTimeout(timer);
        socket.destroy();
        reject(new ModbusError('connection', message));
      };
      const timer = setTimeout(() => {
        fail('connect timeout');
      }, this.options.timeoutMs);
      socket.once('error', (error) => {
        fail(error.message);
      });
      socket.once('close', () => {
        fail('connection closed');
      });

      socket.once('connect', () => {
        clearTimeout(timer);
        socket.removeAllListeners('error');
        socket.removeAllListeners('close');
        this.socket = socket;
        socket.on('data', (chunk: Buffer) => {
          this.pending?.onData(chunk);
        });
        socket.on('error', () => undefined);
        socket.on('close', () => {
          if (this.socket === socket) this.socket = undefined;
          this.pending?.onClose(new ModbusError('connection', 'connection closed'));
        });
        resolve();
      });
    });
  }

  close(): void {
    this.socket?.destroy();
  }

  /** Reads `count` registers and returns their raw bytes (two per register, big-endian). */
  read(fn: ReadFunction, address: number, count: number): Promise<Buffer> {
    if (!Number.isInteger(count) || count < 1 || count > MAX_READ_REGISTERS) {
      return Promise.reject(new RangeError(`count must be 1..${String(MAX_READ_REGISTERS)}`));
    }
    const run = this.queue.then(() => this.exchange(fn, address, count));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private exchange(fn: ReadFunction, address: number, count: number): Promise<Buffer> {
    const socket = this.socket;
    if (socket === undefined || socket.destroyed) {
      return Promise.reject(new ModbusError('connection', 'not connected'));
    }
    this.transactionId = (this.transactionId + 1) & 0xffff;
    const request: ReadRequest = {
      unitId: this.options.unitId,
      fn,
      address,
      count,
      transactionId: this.transactionId,
    };

    return new Promise((resolve, reject) => {
      let received = Buffer.alloc(0);
      const finish = (error: ModbusError | undefined, data?: Buffer) => {
        clearTimeout(timer);
        this.pending = undefined;
        if (error === undefined && data !== undefined) resolve(data);
        else reject(error ?? new ModbusError('protocol', 'empty response'));
      };
      // After this the connection cannot be trusted: drop it so the next request starts clean.
      const abort = (error: ModbusError) => {
        finish(error);
        socket.destroy();
      };
      const timer = setTimeout(() => {
        abort(new ModbusError('timeout', 'no response from the device'));
      }, this.options.timeoutMs);

      this.pending = {
        onClose: (error) => {
          finish(error);
        },
        onData: (chunk) => {
          received = Buffer.concat([received, chunk]);
          const result = parseResponse(this.options.transport, received, request);
          if (result.status === 'incomplete') return;
          if (result.status === 'ok') finish(undefined, result.data);
          else if (result.status === 'exception') {
            finish(
              new ModbusError(
                'exception',
                `device returned exception ${String(result.code)}`,
                result.code,
              ),
            );
          } else abort(new ModbusError('protocol', result.reason));
        },
      };
      socket.write(encodeReadRequest(this.options.transport, request));
    });
  }
}
