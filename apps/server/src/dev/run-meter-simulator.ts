import { MeterSimulator } from '../drivers/modbus/meter-simulator';

// Development helper: a fake energy meter on 127.0.0.1:1502 (RTU over TCP, unit 2).
const port = Number(process.env['PORT'] ?? 1502);
const simulator = new MeterSimulator({ port });
await simulator.start();
console.log(`meter simulator listening on 127.0.0.1:${String(port)} (RTU over TCP, unit 2)`);

const stop = () => {
  void simulator.stop().then(() => process.exit(0));
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
