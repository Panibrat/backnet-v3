import { makePointId } from '@backnet/shared';
import type { Driver, PointRegistry, WriteResult } from '../../core';
import { ModbusClient, ModbusError } from './client';
import { decodeRegisters } from './decode';
import { planReads, type ModbusDeviceConfig, type ReadBlock } from './plan';

export interface DriverLogger {
  info(fields: Record<string, unknown>, message: string): void;
  warn(fields: Record<string, unknown>, message: string): void;
}

export interface ModbusDriverOptions {
  registry: PointRegistry;
  logger?: DriverLogger | undefined;
  /** Delay before reconnecting after the connection is lost; doubles up to `maxMs`. */
  reconnect?: { initialMs: number; maxMs: number } | undefined;
}

const DEFAULT_RECONNECT = { initialMs: 1000, maxMs: 30_000 };

/**
 * Reads a Modbus device (Modbus TCP or RTU over TCP) and pushes values into the registry.
 * Read-only for now. `start()` returns at once: connecting and polling happen in the background,
 * and a device that is down never blocks the rest of the system.
 */
export class ModbusDriver implements Driver {
  readonly deviceId: string;
  private readonly registry: PointRegistry;
  private readonly logger: DriverLogger | undefined;
  private readonly reconnect: { initialMs: number; maxMs: number };
  private readonly client: ModbusClient;
  private readonly blocks: ReadBlock[];
  private readonly pointIds: string[];
  private readonly intervalMs: number;
  private running = false;
  private loop: Promise<void> | undefined;
  private wake: (() => void) | undefined;
  private online: boolean | undefined;
  private readonly failingBlocks = new Set<string>();

  constructor(device: ModbusDeviceConfig, options: ModbusDriverOptions) {
    this.deviceId = device.id;
    this.registry = options.registry;
    this.logger = options.logger;
    this.reconnect = options.reconnect ?? DEFAULT_RECONNECT;
    this.intervalMs = device.polling.intervalSec * 1000;

    for (const point of device.points) {
      if (point.source.type === 'coil' || point.source.type === 'discrete') {
        throw new Error(
          `Modbus device "${device.id}": point "${point.id}" uses ${point.source.type}, which is not supported yet`,
        );
      }
    }
    this.pointIds = device.points.map((point) => makePointId(device.id, point.id));
    this.blocks = planReads(
      device.points.map((point) => ({
        pointId: makePointId(device.id, point.id),
        source: point.source,
      })),
      device.connection.maxGapRegisters,
    );
    this.client = new ModbusClient({
      host: device.connection.host,
      port: device.connection.port,
      unitId: device.connection.unitId,
      transport: device.connection.transport,
      timeoutMs: device.connection.timeoutMs,
    });
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.loop = this.run();
  }

  async stop(): Promise<void> {
    this.running = false;
    this.wake?.();
    this.client.close();
    await this.loop;
    this.loop = undefined;
  }

  write(): Promise<WriteResult> {
    return Promise.resolve({
      ok: false,
      reason: 'not-writable',
      message: 'writing to Modbus devices is not implemented yet',
    });
  }

  private async run(): Promise<void> {
    let backoff = this.reconnect.initialMs;
    while (this.running) {
      if (!this.client.isConnected) {
        try {
          await this.client.connect();
        } catch (error) {
          this.goOffline(error);
          await this.sleep(backoff);
          backoff = Math.min(backoff * 2, this.reconnect.maxMs);
          continue;
        }
      }
      backoff = this.reconnect.initialMs;

      const startedAt = Date.now();
      try {
        await this.pollOnce();
        this.goOnline();
      } catch (error) {
        this.client.close();
        this.goOffline(error);
        await this.sleep(this.reconnect.initialMs);
        continue;
      }
      await this.sleep(Math.max(0, this.intervalMs - (Date.now() - startedAt)));
    }
  }

  /** Reads every block. Throws on connection-level failures; a device exception only marks that block bad. */
  private async pollOnce(): Promise<void> {
    for (const block of this.blocks) {
      if (!this.running) return;
      const key = `${block.fn}:${String(block.address)}`;
      try {
        const data = await this.client.read(block.fn, block.address, block.count);
        for (const point of block.points) {
          const raw = decodeRegisters(data, point.offsetWords, point.dataType, point.wordOrder);
          if (Number.isFinite(raw)) {
            this.registry.update(point.pointId, raw * point.scale + point.offset);
          } else {
            this.registry.markQuality(point.pointId, 'bad');
          }
        }
        if (this.failingBlocks.delete(key)) {
          this.logger?.info(
            { deviceId: this.deviceId, address: block.address },
            'modbus block recovered',
          );
        }
      } catch (error) {
        if (!(error instanceof ModbusError) || error.kind !== 'exception') throw error;
        for (const point of block.points) this.registry.markQuality(point.pointId, 'bad');
        if (!this.failingBlocks.has(key)) {
          this.failingBlocks.add(key);
          this.logger?.warn(
            {
              deviceId: this.deviceId,
              address: block.address,
              count: block.count,
              code: error.code,
            },
            'modbus device refused to read a block',
          );
        }
      }
    }
  }

  private goOnline(): void {
    if (!this.running || this.online === true) return;
    this.online = true;
    this.logger?.info({ deviceId: this.deviceId }, 'modbus device online');
  }

  private goOffline(error: unknown): void {
    if (!this.running) return;
    for (const pointId of this.pointIds) this.registry.markQuality(pointId, 'offline');
    if (this.online === false) return;
    this.online = false;
    this.logger?.warn(
      { deviceId: this.deviceId, reason: error instanceof Error ? error.message : String(error) },
      'modbus device offline',
    );
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(done, ms);
      timer.unref();
      function done() {
        clearTimeout(timer);
        resolve();
      }
      this.wake = done;
    });
  }
}
