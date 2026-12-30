import { FakeModbusServer } from './fake-modbus-server';

export interface MeterSimulatorOptions {
  port?: number | undefined;
  host?: string | undefined;
  unitId?: number | undefined;
  clock?: (() => number) | undefined;
}

/** Register addresses (as sent on the wire) of the energy meter used in config.example-meter. */
const A = {
  currents: [2999, 3001, 3003],
  voltages: [3027, 3029, 3031],
  powers: [3053, 3055, 3057],
  powerTotal: 3059,
  frequency: 3109,
  energyTotal: 3203,
  energyDay: 4195,
  energyNight: 4199,
} as const;

/**
 * Pretends to be a three-phase energy meter behind a serial converter (RTU over TCP), so the
 * whole system can be tried without hardware. Values drift slowly and energy counters grow.
 */
export class MeterSimulator {
  readonly server: FakeModbusServer;
  private readonly clock: () => number;
  private timer: ReturnType<typeof setInterval> | undefined;
  private lastTick: number;
  private whDay = 1_234_567;
  private whNight = 876_543;

  constructor(options: MeterSimulatorOptions = {}) {
    this.clock = options.clock ?? Date.now;
    this.lastTick = this.clock();
    this.server = new FakeModbusServer({
      transport: 'rtu-over-tcp',
      unitId: options.unitId ?? 2,
      host: options.host,
      port: options.port,
    });
    this.tick();
  }

  async start(): Promise<number> {
    const port = await this.server.listen();
    this.timer = setInterval(() => {
      this.tick();
    }, 1000);
    this.timer.unref();
    return port;
  }

  async stop(): Promise<void> {
    if (this.timer !== undefined) clearInterval(this.timer);
    await this.server.close();
  }

  tick(): void {
    const now = this.clock();
    const seconds = now / 1000;
    const wave = (period: number, phase = 0) => Math.sin((seconds / period) * 2 * Math.PI + phase);

    let totalKw = 0;
    A.currents.forEach((address, phase) => {
      const amps = 6 + 4 * wave(300, phase) + 2 * wave(37, phase * 2);
      const volts = 230 + 2 * wave(90, phase);
      const kw = (amps * volts * 0.95) / 1000;
      totalKw += kw;
      this.server.setFloat32(address, amps);
      this.server.setFloat32(A.voltages[phase] ?? 0, volts);
      this.server.setFloat32(A.powers[phase] ?? 0, kw);
    });
    this.server.setFloat32(A.powerTotal, totalKw);
    this.server.setFloat32(A.frequency, 50 + 0.05 * wave(60));

    const elapsedHours = (now - this.lastTick) / 3_600_000;
    this.lastTick = now;
    const wh = totalKw * 1000 * elapsedHours;
    const hour = new Date(now).getHours();
    if (hour >= 7 && hour < 23) this.whDay += wh;
    else this.whNight += wh;
    this.server.setInt64(A.energyDay, BigInt(Math.round(this.whDay)));
    this.server.setInt64(A.energyNight, BigInt(Math.round(this.whNight)));
    this.server.setInt64(A.energyTotal, BigInt(Math.round(this.whDay + this.whNight)));
  }
}
