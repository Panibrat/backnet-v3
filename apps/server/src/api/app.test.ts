import { deviceConfig, historyResponse, type PointValue } from '@backnet/shared';
import type { FastifyInstance } from 'fastify';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAuthStack } from '../auth/auth.test-helpers';
import { AuditLog } from '../audit';
import { EventBus, PointRegistry, WriteService } from '../core';
import { HistoryStore, HistoryWriter } from '../storage';
import { buildApp, SESSION_COOKIE } from './app';

const PASSWORD = 'a-long-enough-password';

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
      group: 'heating',
      trend: { enabled: true },
      source: { generator: 'constant', value: 0 },
    },
    {
      id: 'gate',
      name: 'Gate',
      kind: 'sensor',
      group: 'gate',
      source: { generator: 'constant', value: 0 },
    },
    { id: 'idle', name: 'Idle', kind: 'sensor', source: { generator: 'constant', value: 0 } },
  ],
});

interface Ctx {
  app: FastifyInstance;
  registry: PointRegistry;
  history: HistoryStore;
  bus: EventBus<PointValue>;
  stack: ReturnType<typeof createAuthStack>;
}

let ctx: Ctx;

async function setup(): Promise<Ctx> {
  const stack = createAuthStack();
  await stack.users.create({ username: 'admin', password: PASSWORD, isAdmin: true });
  await stack.users.create({ username: 'mama', password: PASSWORD, routes: ['heating'] });
  await stack.users.create({ username: 'nobody', password: PASSWORD });

  const bus = new EventBus<PointValue>();
  const registry = new PointRegistry([device], { bus });
  const history = new HistoryStore(stack.db);
  const app = await buildApp({
    registry,
    bus,
    history,
    writes: new WriteService({ registry, drivers: [], readOnly: true }),
    audit: new AuditLog(stack.db),
    users: stack.users,
    sessions: stack.sessions,
    auth: stack.service,
    readOnly: true,
    cookieSecure: false,
    skippedDevices: [],
    socketRecheckMs: 50,
  });
  return { app, registry, history, bus, stack };
}

beforeEach(async () => {
  ctx = await setup();
});

afterEach(async () => {
  await ctx.app.close();
});

async function login(username: string, password = PASSWORD): Promise<string> {
  const response = await ctx.app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password },
  });
  expect(response.statusCode).toBe(200);
  const cookie = response.cookies.find((c) => c.name === SESSION_COOKIE);
  if (cookie === undefined) throw new Error('no session cookie');
  return cookie.value;
}

const authed = (token: string) => ({ cookies: { [SESSION_COOKIE]: token } });

describe('public endpoints', () => {
  it('serves a minimal /health without authentication', async () => {
    const response = await ctx.app.inject('/health');
    expect(response.statusCode).toBe(200);
    expect(Object.keys(response.json<object>()).sort()).toEqual(['status', 'uptimeSec']);
  });

  it('sets security headers', async () => {
    const response = await ctx.app.inject('/health');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['content-security-policy']).toBeDefined();
  });
});

describe('authentication', () => {
  it.each([
    '/api/points',
    '/api/auth/me',
    '/api/status',
    '/api/points/sim.temp/history?from=0&to=1',
  ])('rejects %s without a session', async (url) => {
    expect((await ctx.app.inject(url)).statusCode).toBe(401);
  });

  it('rejects an invalid or forged session cookie', async () => {
    expect((await ctx.app.inject({ url: '/api/points', ...authed('forged') })).statusCode).toBe(
      401,
    );
  });

  it('logs in and sets an httpOnly, SameSite=Strict session cookie', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'Admin', password: PASSWORD },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      user: {
        id: expect.any(Number) as number,
        username: 'admin',
        isAdmin: true,
        canWrite: false,
        routes: [],
      },
    });
    const setCookie = String(response.headers['set-cookie']);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).toContain('Path=/');
    expect(setCookie).not.toContain('Secure');
  });

  it('marks the cookie Secure when configured', async () => {
    await ctx.app.close();
    const stack = ctx.stack;
    ctx.app = await buildApp({
      registry: ctx.registry,
      bus: ctx.bus,
      history: ctx.history,
      writes: new WriteService({ registry: ctx.registry, drivers: [], readOnly: true }),
      audit: new AuditLog(stack.db),
      users: stack.users,
      sessions: stack.sessions,
      auth: stack.service,
      readOnly: true,
      cookieSecure: true,
      skippedDevices: [],
    });
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: PASSWORD },
    });
    expect(String(response.headers['set-cookie'])).toContain('Secure');
  });

  it('answers wrong password and unknown user identically', async () => {
    const wrong = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'wrong-password-123' },
    });
    const unknown = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'ghost', password: 'wrong-password-123' },
    });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.body).toBe(unknown.body);
  });

  it('rejects a malformed login body', async () => {
    const response = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: {} });
    expect(response.statusCode).toBe(400);
  });

  it('throttles repeated failures with 429 and Retry-After', async () => {
    for (let i = 0; i < 5; i += 1) {
      await ctx.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { username: 'admin', password: 'wrong-password-123' },
      });
    }
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: PASSWORD },
    });
    expect(response.statusCode).toBe(429);
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('returns the current user from /api/auth/me', async () => {
    const token = await login('mama');
    const response = await ctx.app.inject({ url: '/api/auth/me', ...authed(token) });
    expect(response.json<{ user: { username: string; routes: string[] } }>().user).toMatchObject({
      username: 'mama',
      routes: ['heating'],
    });
  });

  it('logs out: the session stops working and the cookie is cleared', async () => {
    const token = await login('admin');
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      ...authed(token),
    });
    expect(response.statusCode).toBe(200);
    expect(String(response.headers['set-cookie'])).toContain(`${SESSION_COOKIE}=;`);
    expect((await ctx.app.inject({ url: '/api/points', ...authed(token) })).statusCode).toBe(401);
  });

  it('stops working after the user is disabled', async () => {
    const token = await login('mama');
    const mama = ctx.stack.users.findByUsername('mama');
    if (!mama) throw new Error('fixture');
    ctx.stack.users.update(mama.user.id, { disabled: true });
    expect((await ctx.app.inject({ url: '/api/points', ...authed(token) })).statusCode).toBe(401);
  });
});

describe('cross-origin protection', () => {
  it('rejects state-changing requests from another origin', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: 'https://evil.example', host: 'backnet.example' },
      payload: { username: 'admin', password: PASSWORD },
    });
    expect(response.statusCode).toBe(403);
  });

  it('accepts requests from the same origin', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: 'http://backnet.example:3000', host: 'backnet.example:3000' },
      payload: { username: 'admin', password: PASSWORD },
    });
    expect(response.statusCode).toBe(200);
  });
});

describe('permissions on points', () => {
  it('shows an admin every point', async () => {
    const token = await login('admin');
    const points = (await ctx.app.inject({ url: '/api/points', ...authed(token) })).json<
      { id: string }[]
    >();
    expect(points.map((p) => p.id).sort()).toEqual(['sim.gate', 'sim.idle', 'sim.temp']);
  });

  it('shows a user only the points of their routes, with current values and no secrets', async () => {
    ctx.registry.update('sim.temp', 21.5);
    const token = await login('mama');
    const response = await ctx.app.inject({ url: '/api/points', ...authed(token) });
    const points = response.json<Record<string, unknown>[]>();
    expect(points.map((p) => p.id)).toEqual(['sim.temp']);
    expect(points[0]).toMatchObject({ name: 'Temperature', value: { value: 21.5 }, trended: true });
    expect(response.body).not.toContain('generator');
  });

  it('shows a user without routes nothing', async () => {
    const token = await login('nobody');
    expect((await ctx.app.inject({ url: '/api/points', ...authed(token) })).json()).toEqual([]);
  });

  it('applies the same rule to history and hides existence of other points', async () => {
    const token = await login('mama');
    const mine = await ctx.app.inject({
      url: '/api/points/sim.temp/history?from=0&to=1000',
      ...authed(token),
    });
    const other = await ctx.app.inject({
      url: '/api/points/sim.gate/history?from=0&to=1000',
      ...authed(token),
    });
    const missing = await ctx.app.inject({
      url: '/api/points/sim.nope/history?from=0&to=1000',
      ...authed(token),
    });
    expect(mine.statusCode).toBe(200);
    expect(other.statusCode).toBe(404);
    expect(other.body).toBe(missing.body);
  });

  it('allows /api/status for admins only', async () => {
    expect(
      (await ctx.app.inject({ url: '/api/status', ...authed(await login('admin')) })).statusCode,
    ).toBe(200);
    expect(
      (await ctx.app.inject({ url: '/api/status', ...authed(await login('mama')) })).statusCode,
    ).toBe(403);
  });
});

describe('history', () => {
  const rows = [0, 1000, 2000, 3000].map((ts) => ({
    pointId: 'sim.temp',
    ts,
    value: ts / 1000,
    quality: 'good' as const,
  }));

  it('returns aggregated buckets', async () => {
    ctx.history.write(rows);
    const token = await login('admin');
    const response = await ctx.app.inject({
      url: '/api/points/sim.temp/history?from=0&to=3999&bucketMs=2000',
      ...authed(token),
    });
    expect(response.json<{ buckets: unknown[] }>().buckets).toEqual([
      { ts: 0, avg: 0.5, min: 0, max: 1, count: 2 },
      { ts: 2000, avg: 2.5, min: 2, max: 3, count: 2 },
    ]);
  });

  it('matches the response schema the web app validates against', async () => {
    ctx.history.write(rows);
    const token = await login('admin');
    const response = await ctx.app.inject({
      url: '/api/points/sim.temp/history?from=0&to=3999&bucketMs=2000',
      ...authed(token),
    });
    expect(historyResponse.safeParse(response.json()).success).toBe(true);
  });

  it.each([
    ['missing range', '/api/points/sim.temp/history'],
    ['reversed range', '/api/points/sim.temp/history?from=10&to=5'],
    ['huge bucket count', '/api/points/sim.temp/history?from=0&to=999999999999&bucketMs=1'],
  ])('rejects %s with 400', async (_name, url) => {
    const token = await login('admin');
    expect((await ctx.app.inject({ url, ...authed(token) })).statusCode).toBe(400);
  });

  it('treats a malicious id as an unknown point', async () => {
    const token = await login('admin');
    const id = encodeURIComponent("sim.temp'; DROP TABLE point_values; --");
    const response = await ctx.app.inject({
      url: `/api/points/${id}/history?from=0&to=10`,
      ...authed(token),
    });
    expect(response.statusCode).toBe(404);
  });

  it('serves values recorded by the writer', async () => {
    const writer = new HistoryWriter(new Map([['sim.temp', {}]]), { store: ctx.history });
    writer.start(ctx.bus);
    ctx.registry.update('sim.temp', 18);
    writer.stop();
    const now = Date.now() + 60_000;
    const token = await login('admin');
    const response = await ctx.app.inject({
      url: `/api/points/sim.temp/history?from=0&to=${String(now)}&bucketMs=${String(now)}`,
      ...authed(token),
    });
    expect(response.json<{ buckets: { count: number }[] }>().buckets[0]?.count).toBe(1);
  });
});

describe('Socket.IO', () => {
  let client: Socket | undefined;

  afterEach(() => {
    client?.disconnect();
  });

  const connectAs = async (token: string | undefined): Promise<Socket> => {
    const address = await ctx.app.listen({ host: '127.0.0.1', port: 0 });
    const options: Parameters<typeof connect>[1] = {
      transports: ['websocket'],
      reconnection: false,
    };
    if (token !== undefined) options.extraHeaders = { cookie: `${SESSION_COOKIE}=${token}` };
    client = connect(address, options);
    return client;
  };

  it('rejects a connection without a session', async () => {
    const socket = await connectAs(undefined);
    const error = await new Promise<Error>((resolve) => {
      socket.on('connect_error', resolve);
    });
    expect(error.message).toBe('unauthorized');
  });

  it('rejects a connection with an invalid session', async () => {
    const socket = await connectAs('forged');
    const error = await new Promise<Error>((resolve) => {
      socket.on('connect_error', resolve);
    });
    expect(error.message).toBe('unauthorized');
  });

  it('sends a user only the snapshot and live values of their routes', async () => {
    ctx.registry.update('sim.temp', 20);
    ctx.registry.update('sim.gate', 1);
    ctx.registry.update('sim.idle', 2);
    const socket = await connectAs(await login('mama'));

    const snapshot = await new Promise<PointValue[]>((resolve) => {
      socket.on('snapshot', resolve);
    });
    expect(snapshot.map((v) => v.pointId)).toEqual(['sim.temp']);

    const received: string[] = [];
    socket.on('value', (value: PointValue) => received.push(value.pointId));
    ctx.registry.update('sim.gate', 5);
    ctx.registry.update('sim.idle', 6);
    ctx.registry.update('sim.temp', 25);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(received).toEqual(['sim.temp']);
  });

  it('sends an admin everything', async () => {
    ctx.registry.update('sim.temp', 20);
    ctx.registry.update('sim.idle', 2);
    const socket = await connectAs(await login('admin'));
    const snapshot = await new Promise<PointValue[]>((resolve) => {
      socket.on('snapshot', resolve);
    });
    expect(snapshot.map((v) => v.pointId).sort()).toEqual(['sim.idle', 'sim.temp']);
  });

  it('disconnects a live socket after logout', async () => {
    const token = await login('admin');
    const socket = await connectAs(token);
    await new Promise<void>((resolve) => {
      socket.on('connect', resolve);
    });
    const closed = new Promise<string>((resolve) => {
      socket.on('disconnect', resolve);
    });
    await ctx.app.inject({ method: 'POST', url: '/api/auth/logout', ...authed(token) });
    expect(await closed).toBe('io server disconnect');
  });

  it('disconnects a live socket when the user is disabled outside the server', async () => {
    const socket = await connectAs(await login('mama'));
    await new Promise<void>((resolve) => {
      socket.on('connect', resolve);
    });
    const closed = new Promise<string>((resolve) => {
      socket.on('disconnect', resolve);
    });
    const mama = ctx.stack.users.findByUsername('mama');
    if (!mama) throw new Error('fixture');
    ctx.stack.users.update(mama.user.id, { disabled: true });
    expect(await closed).toBe('io server disconnect');
  });

  it('refuses a cross-site websocket handshake', async () => {
    const address = await ctx.app.listen({ host: '127.0.0.1', port: 0 });
    client = connect(address, {
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: {
        origin: 'https://evil.example',
        cookie: `${SESSION_COOKIE}=${await login('admin')}`,
      },
    });
    const error = await new Promise<Error>((resolve) => {
      client?.on('connect_error', resolve);
    });
    expect(error.message).toBeTruthy();
  });
});
