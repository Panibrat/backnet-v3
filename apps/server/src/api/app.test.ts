import { deviceConfig, type PointValue } from '@backnet/shared';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EventBus, PointRegistry } from '../core';
import { HistoryStore, HistoryWriter, migrate, migrations, openDatabase } from '../storage';
import { buildApp } from './app';

const device = deviceConfig.parse({
  id: 'sim',
  name: 'Simulator',
  protocol: 'virtual',
  points: [
    {
      id: 'temp',
      name: 'Temperature',
      kind: 'sensor',
      unit: '°C',
      trend: { enabled: true },
      source: { generator: 'constant', value: 0 },
    },
    { id: 'idle', name: 'Idle', kind: 'sensor', source: { generator: 'constant', value: 0 } },
  ],
});

function setup() {
  const bus = new EventBus<PointValue>();
  const registry = new PointRegistry([device], { bus });
  const db = openDatabase(':memory:');
  migrate(db, migrations);
  const history = new HistoryStore(db);
  const app = buildApp({ registry, bus, history, readOnly: true, skippedDevices: [] });
  return { app, registry, history, bus };
}

let current: ReturnType<typeof setup>;

beforeEach(() => {
  current = setup();
});

afterEach(async () => {
  await current.app.close();
});

describe('GET /health', () => {
  it('reports status, mode and point counts', async () => {
    current.registry.update('sim.temp', 21);
    const response = await current.app.inject('/health');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: 'ok',
      readOnly: true,
      points: { total: 2, withValue: 1, byQuality: { good: 1 } },
      skippedDevices: [],
    });
  });
});

describe('GET /api/points', () => {
  it('lists points with their current value and no connection details', async () => {
    current.registry.update('sim.temp', 21.5);
    const response = await current.app.inject('/api/points');
    const points = response.json<Record<string, unknown>[]>();
    expect(points).toHaveLength(2);
    const temp = points.find((p) => p.id === 'sim.temp');
    expect(temp).toMatchObject({
      name: 'Temperature',
      unit: '°C',
      trended: true,
      value: { value: 21.5, quality: 'good' },
    });
    expect(points.find((p) => p.id === 'sim.idle')).toMatchObject({ value: null, trended: false });
    expect(JSON.stringify(points)).not.toContain('generator');
  });
});

describe('GET /api/points/:id/history', () => {
  const rows = (pointId: string) =>
    [0, 1000, 2000, 3000].map((ts) => ({
      pointId,
      ts,
      value: ts / 1000,
      quality: 'good' as const,
    }));

  it('returns aggregated buckets', async () => {
    current.history.write(rows('sim.temp'));
    const response = await current.app.inject(
      '/api/points/sim.temp/history?from=0&to=3999&bucketMs=2000',
    );
    expect(response.statusCode).toBe(200);
    expect(response.json<{ buckets: unknown[] }>().buckets).toEqual([
      { ts: 0, avg: 0.5, min: 0, max: 1, count: 2 },
      { ts: 2000, avg: 2.5, min: 2, max: 3, count: 2 },
    ]);
  });

  it('chooses a bucket size automatically', async () => {
    const response = await current.app.inject('/api/points/sim.temp/history?from=0&to=3600000');
    expect(response.statusCode).toBe(200);
    expect(response.json<{ bucketMs: number }>().bucketMs).toBe(7200);
  });

  it.each([
    ['missing range', '/api/points/sim.temp/history'],
    ['non-numeric range', '/api/points/sim.temp/history?from=a&to=b'],
    ['reversed range', '/api/points/sim.temp/history?from=10&to=5'],
    ['huge bucket count', '/api/points/sim.temp/history?from=0&to=999999999999&bucketMs=1'],
  ])('rejects %s with 400', async (_name, url) => {
    expect((await current.app.inject(url)).statusCode).toBe(400);
  });

  it('answers 404 for an unknown point', async () => {
    const response = await current.app.inject('/api/points/sim.nope/history?from=0&to=10');
    expect(response.statusCode).toBe(404);
  });

  it('treats a malicious id as an unknown point', async () => {
    const id = encodeURIComponent("sim.temp'; DROP TABLE point_values; --");
    const response = await current.app.inject(`/api/points/${id}/history?from=0&to=10`);
    expect(response.statusCode).toBe(404);
  });
});

describe('Socket.IO', () => {
  let client: Socket | undefined;

  afterEach(() => {
    client?.disconnect();
  });

  it('sends a snapshot on connect and then live values', async () => {
    current.registry.update('sim.temp', 20);
    const address = await current.app.listen({ host: '127.0.0.1', port: 0 });

    client = connect(address, { transports: ['websocket'] });
    const snapshot = await new Promise<PointValue[]>((resolve) => {
      client?.on('snapshot', resolve);
    });
    expect(snapshot).toHaveLength(1);
    expect(snapshot[0]).toMatchObject({ pointId: 'sim.temp', value: 20 });

    const live = new Promise<PointValue>((resolve) => {
      client?.on('value', resolve);
    });
    current.registry.update('sim.temp', 25);
    expect(await live).toMatchObject({ pointId: 'sim.temp', value: 25, quality: 'good' });
  });
});

describe('history of trended values written by the writer', () => {
  it('is readable through the API after a flush', async () => {
    const writer = new HistoryWriter(new Map([['sim.temp', {}]]), { store: current.history });
    writer.start(current.bus);
    current.registry.update('sim.temp', 18);
    writer.flush();
    writer.stop();

    const now = Date.now() + 60_000;
    const response = await current.app.inject(
      `/api/points/sim.temp/history?from=0&to=${String(now)}&bucketMs=${String(now)}`,
    );
    expect(response.json<{ buckets: { count: number }[] }>().buckets[0]?.count).toBe(1);
  });
});
