import { deviceConfig, type PointValue } from '@backnet/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditLog, RateLimiter } from '../audit';
import { createAuthStack } from '../auth/auth.test-helpers';
import {
  EventBus,
  PointRegistry,
  WriteService,
  type Driver,
  type WriteResult,
  type WriteValue,
} from '../core';
import { HistoryStore } from '../storage';
import { buildApp, SESSION_COOKIE } from './app';

const PASSWORD = 'a-long-enough-password';

const device = deviceConfig.parse({
  id: 'sim',
  name: 'Simulator',
  protocol: 'virtual',
  points: [
    {
      id: 'setpoint',
      name: 'Setpoint',
      kind: 'number',
      access: 'rw',
      min: 15,
      max: 25,
      group: 'heating',
      source: { generator: 'writable', initial: 20 },
    },
    {
      id: 'lamp',
      name: 'Lamp',
      kind: 'switch',
      access: 'rw',
      group: 'heating',
      source: { generator: 'writable', initial: false },
    },
    {
      id: 'sensor',
      name: 'Sensor',
      kind: 'sensor',
      group: 'heating',
      source: { generator: 'constant', value: 1 },
    },
    {
      id: 'gate',
      name: 'Gate',
      kind: 'switch',
      access: 'rw',
      group: 'gate',
      source: { generator: 'writable', initial: false },
    },
  ],
});

interface Ctx {
  app: FastifyInstance;
  registry: PointRegistry;
  audit: AuditLog;
  stack: ReturnType<typeof createAuthStack>;
  driverWrites: [string, WriteValue][];
  driverBehaviour: { fail: boolean };
}

let ctx: Ctx;

async function setup(options: { readOnly?: boolean; maxWrites?: number } = {}): Promise<Ctx> {
  const stack = createAuthStack();
  await stack.users.create({ username: 'admin', password: PASSWORD, isAdmin: true });
  await stack.users.create({
    username: 'writer',
    password: PASSWORD,
    canWrite: true,
    routes: ['heating'],
  });
  await stack.users.create({ username: 'viewer', password: PASSWORD, routes: ['heating'] });

  const bus = new EventBus<PointValue>();
  const registry = new PointRegistry([device], { bus });
  const driverWrites: [string, WriteValue][] = [];
  const driverBehaviour = { fail: false };
  const driver: Driver = {
    deviceId: 'sim',
    start: vi.fn(),
    stop: vi.fn(),
    write: (pointId, value): Promise<WriteResult> => {
      if (driverBehaviour.fail) return Promise.reject(new Error('device unreachable'));
      driverWrites.push([pointId, value]);
      registry.update(pointId, value);
      return Promise.resolve({ ok: true });
    },
  };
  registry.update('sim.setpoint', 20);

  const audit = new AuditLog(stack.db);
  const app = await buildApp({
    registry,
    bus,
    history: new HistoryStore(stack.db),
    users: stack.users,
    sessions: stack.sessions,
    auth: stack.service,
    writes: new WriteService({
      registry,
      drivers: [driver],
      readOnly: options.readOnly ?? false,
    }),
    audit,
    writeLimiter: new RateLimiter({ max: options.maxWrites ?? 30, windowMs: 60_000 }),
    readOnly: options.readOnly ?? false,
    cookieSecure: false,
    skippedDevices: [],
  });
  return { app, registry, audit, stack, driverWrites, driverBehaviour };
}

beforeEach(async () => {
  ctx = await setup();
});

afterEach(async () => {
  await ctx.app.close();
});

async function login(username: string): Promise<string> {
  const response = await ctx.app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password: PASSWORD },
  });
  const cookie = response.cookies.find((c) => c.name === SESSION_COOKIE);
  if (cookie === undefined) throw new Error('login failed');
  return cookie.value;
}

const write = (token: string | undefined, pointId: string, payload: unknown) =>
  ctx.app.inject({
    method: 'POST',
    url: `/api/points/${pointId}/write`,
    payload: payload as object,
    ...(token === undefined ? {} : { cookies: { [SESSION_COOKIE]: token } }),
  });

describe('POST /api/points/:id/write', () => {
  it('requires a session', async () => {
    expect((await write(undefined, 'sim.setpoint', { value: 22 })).statusCode).toBe(401);
    expect(ctx.audit.list()).toEqual([]);
  });

  it('writes a valid value, updates the point and journals old and new value', async () => {
    const token = await login('writer');
    const response = await write(token, 'sim.setpoint', { value: 22.5 });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });

    expect(ctx.driverWrites).toEqual([['sim.setpoint', 22.5]]);
    expect(ctx.registry.getValue('sim.setpoint')?.value).toBe(22.5);
    expect(ctx.audit.list()).toMatchObject([
      {
        username: 'writer',
        pointId: 'sim.setpoint',
        oldValue: 20,
        newValue: 22.5,
        result: 'ok',
        reason: null,
        source: 'api',
        ip: expect.any(String) as string,
      },
    ]);
  });

  it('writes a boolean to a switch', async () => {
    const token = await login('writer');
    expect((await write(token, 'sim.lamp', { value: true })).statusCode).toBe(200);
    expect(ctx.driverWrites).toEqual([['sim.lamp', true]]);
  });

  it('refuses a user without the write permission and journals it', async () => {
    const token = await login('viewer');
    const response = await write(token, 'sim.setpoint', { value: 22 });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ reason: 'forbidden' });
    expect(ctx.driverWrites).toEqual([]);
    expect(ctx.audit.list()[0]).toMatchObject({
      username: 'viewer',
      result: 'rejected',
      reason: 'forbidden',
    });
  });

  it('does not let an admin write without the write permission', async () => {
    const token = await login('admin');
    expect((await write(token, 'sim.setpoint', { value: 22 })).statusCode).toBe(403);
    expect(ctx.driverWrites).toEqual([]);
  });

  it('answers 404 for a point outside the user routes and does not reveal it', async () => {
    const token = await login('writer');
    const hidden = await write(token, 'sim.gate', { value: true });
    const missing = await write(token, 'sim.nope', { value: true });
    expect(hidden.statusCode).toBe(404);
    expect(hidden.body).toBe(missing.body);
    expect(ctx.driverWrites).toEqual([]);
    expect(ctx.audit.list().map((e) => [e.pointId, e.result, e.reason])).toEqual([
      ['sim.nope', 'rejected', 'unknown-point'],
      ['sim.gate', 'rejected', 'unknown-point'],
    ]);
  });

  it('refuses a read-only point', async () => {
    const token = await login('writer');
    const response = await write(token, 'sim.sensor', { value: 5 });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ reason: 'not-writable' });
    expect(ctx.audit.list()[0]).toMatchObject({ result: 'rejected', reason: 'not-writable' });
  });

  it.each([14.9, 25.1, -50])('refuses an out-of-range value (%s) with 422', async (value) => {
    const token = await login('writer');
    const response = await write(token, 'sim.setpoint', { value });
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ reason: 'out-of-range' });
    expect(ctx.driverWrites).toEqual([]);
    expect(ctx.audit.list()[0]).toMatchObject({ result: 'rejected', reason: 'out-of-range' });
  });

  it('refuses a value of the wrong type with 422', async () => {
    const token = await login('writer');
    const response = await write(token, 'sim.setpoint', { value: '22' });
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ reason: 'invalid-value' });
  });

  it.each([{}, { value: null }, { value: [1] }, { value: { a: 1 } }])(
    'rejects a malformed body %j with 400 and no journal entry',
    async (payload) => {
      const token = await login('writer');
      expect((await write(token, 'sim.setpoint', payload)).statusCode).toBe(400);
      expect(ctx.audit.list()).toEqual([]);
    },
  );

  it.each([
    ['text/plain', 'value=22', 400],
    ['application/x-www-form-urlencoded', 'value=22', 415],
  ])('refuses a %s body without journaling it (%s)', async (contentType, payload, status) => {
    const token = await login('writer');
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/points/sim.setpoint/write',
      headers: { 'content-type': contentType },
      cookies: { [SESSION_COOKIE]: token },
      payload,
    });
    expect(response.statusCode).toBe(status);
    expect(ctx.driverWrites).toEqual([]);
    expect(ctx.audit.list()).toEqual([]);
  });

  it('refuses everything in read-only mode, but still journals the attempt', async () => {
    await ctx.app.close();
    ctx = await setup({ readOnly: true });
    const token = await login('writer');
    const response = await write(token, 'sim.setpoint', { value: 22 });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ reason: 'read-only-mode' });
    expect(ctx.driverWrites).toEqual([]);
    expect(ctx.audit.list()[0]).toMatchObject({ result: 'rejected', reason: 'read-only-mode' });
  });

  it('reports a failing device as 502 and journals it as failed', async () => {
    ctx.driverBehaviour.fail = true;
    const token = await login('writer');
    const response = await write(token, 'sim.setpoint', { value: 22 });
    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({ reason: 'driver-error', error: 'device unreachable' });
    expect(ctx.audit.list()[0]).toMatchObject({ result: 'failed', reason: 'driver-error' });
  });

  it('refuses to write when the audit log is unavailable (fail closed)', async () => {
    const token = await login('writer');
    ctx.stack.db.exec('DROP TABLE audit_log');
    const response = await write(token, 'sim.setpoint', { value: 22 });
    expect(response.statusCode).toBe(500);
    expect(ctx.driverWrites).toEqual([]);
    expect(ctx.registry.getValue('sim.setpoint')?.value).toBe(20);
  });

  it('limits how often one user can write', async () => {
    await ctx.app.close();
    ctx = await setup({ maxWrites: 3 });
    const token = await login('writer');
    const statuses: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      statuses.push((await write(token, 'sim.setpoint', { value: 16 + i })).statusCode);
    }
    expect(statuses).toEqual([200, 200, 200, 429, 429]);
    expect(ctx.driverWrites).toHaveLength(3);
  });

  it('rejects a write coming from another origin', async () => {
    const token = await login('writer');
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/points/sim.setpoint/write',
      headers: { origin: 'https://evil.example', host: 'backnet.example' },
      cookies: { [SESSION_COOKIE]: token },
      payload: { value: 22 },
    });
    expect(response.statusCode).toBe(403);
    expect(ctx.driverWrites).toEqual([]);
  });
});

describe('GET /api/audit', () => {
  it('is only for admins', async () => {
    expect((await ctx.app.inject('/api/audit')).statusCode).toBe(401);
    const token = await login('writer');
    const response = await ctx.app.inject({
      url: '/api/audit',
      cookies: { [SESSION_COOKIE]: token },
    });
    expect(response.statusCode).toBe(403);
  });

  it('lists entries newest first and supports paging and filtering', async () => {
    const writer = await login('writer');
    for (const value of [16, 17, 18]) await write(writer, 'sim.setpoint', { value });
    await write(writer, 'sim.lamp', { value: true });

    const admin = await login('admin');
    const get = async (query: string) =>
      (
        await ctx.app.inject({ url: `/api/audit${query}`, cookies: { [SESSION_COOKIE]: admin } })
      ).json<{ entries: { id: number; pointId: string; newValue: unknown }[] }>().entries;

    const all = await get('');
    expect(all.map((e) => e.newValue)).toEqual([true, 18, 17, 16]);

    const page = await get(`?limit=2&before=${String(all[1]?.id)}`);
    expect(page.map((e) => e.newValue)).toEqual([17, 16]);

    expect((await get('?pointId=sim.lamp')).map((e) => e.pointId)).toEqual(['sim.lamp']);
  });

  it('rejects invalid parameters', async () => {
    const admin = await login('admin');
    const response = await ctx.app.inject({
      url: '/api/audit?limit=abc',
      cookies: { [SESSION_COOKIE]: admin },
    });
    expect(response.statusCode).toBe(400);
  });
});
