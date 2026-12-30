import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pino } from 'pino';
import { describe, expect, it } from 'vitest';
import { UserStore } from './auth';
import { startServer, type RunningServer } from './bootstrap';
import { parseEnv } from './env';
import { openDatabase } from './storage';

const exampleConfig = path.resolve(import.meta.dirname, '../../../config.example');
const silent = pino({ level: 'silent' });
const PASSWORD = 'a-long-enough-password';

async function tempData(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), 'backnet-data-'));
}

describe('startServer', () => {
  it('starts with the example configuration, protects the API and stops cleanly', async () => {
    const dataDir = await tempData();
    const env = parseEnv({ CONFIG_DIR: exampleConfig, DATA_DIR: dataDir, PORT: '0' });
    const server = await startServer(env, silent);
    try {
      expect((await server.app.inject('/api/points')).statusCode).toBe(401);

      const health = (await server.app.inject('/health')).json<{ status: string }>();
      expect(health.status).toBe('ok');

      const response = await fetch(`${server.address}/health`);
      expect(response.status).toBe(200);
    } finally {
      await server.stop();
    }
    expect(existsSync(path.join(dataDir, 'backnet.db'))).toBe(true);
  });

  it('fails with a readable message on an invalid configuration', async () => {
    const configDir = await mkdtemp(path.join(tmpdir(), 'backnet-config-'));
    await mkdir(path.join(configDir, 'devices'));
    await writeFile(path.join(configDir, 'devices', 'bad.yaml'), 'id: x\nprotocol: nope\n');
    const env = parseEnv({ CONFIG_DIR: configDir, DATA_DIR: await tempData() });
    await expect(startServer(env, silent)).rejects.toThrow(
      /invalid configuration:[\s\S]*bad\.yaml/,
    );
  });
});

async function startWithUser(extraEnv: Record<string, string>) {
  const dataDir = await tempData();
  const env = parseEnv({ CONFIG_DIR: exampleConfig, DATA_DIR: dataDir, PORT: '0', ...extraEnv });
  const server = await startServer(env, silent);

  const db = openDatabase(path.join(dataDir, 'backnet.db'));
  await new UserStore(db).create({
    username: 'oleksandr',
    password: PASSWORD,
    isAdmin: true,
    canWrite: true,
  });
  db.close();

  const login = await fetch(`${server.address}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'oleksandr', password: PASSWORD }),
  });
  expect(login.status).toBe(200);
  const cookie = (login.headers.getSetCookie()[0] ?? '').split(';')[0] ?? '';

  const call = (url: string, init: RequestInit = {}) =>
    fetch(`${server.address}${url}`, {
      ...init,
      headers: { 'content-type': 'application/json', cookie },
    });
  return { server, call };
}

const stopQuietly = async (server: RunningServer) => {
  await server.stop();
};

describe('writing through the real server', () => {
  it('writes a valid value, refuses an invalid one and journals both', async () => {
    const { server, call } = await startWithUser({ READ_ONLY: 'false' });
    try {
      const url = '/api/points/sim.room-setpoint/write';
      expect(
        (await call(url, { method: 'POST', body: JSON.stringify({ value: 23 }) })).status,
      ).toBe(200);
      expect(
        (await call(url, { method: 'POST', body: JSON.stringify({ value: 99 }) })).status,
      ).toBe(422);

      const points = (await (await call('/api/points')).json()) as {
        id: string;
        value: { value: number };
      }[];
      expect(points.find((p) => p.id === 'sim.room-setpoint')?.value.value).toBe(23);

      const { entries } = (await (await call('/api/audit')).json()) as {
        entries: { username: string; newValue: number; result: string; reason: string | null }[];
      };
      expect(entries.map((e) => [e.username, e.newValue, e.result, e.reason])).toEqual([
        ['oleksandr', 99, 'rejected', 'out-of-range'],
        ['oleksandr', 23, 'ok', null],
      ]);
    } finally {
      await stopQuietly(server);
    }
  });

  it('refuses writes by default because the server starts read-only', async () => {
    const { server, call } = await startWithUser({});
    try {
      const response = await call('/api/points/sim.room-setpoint/write', {
        method: 'POST',
        body: JSON.stringify({ value: 23 }),
      });
      expect(response.status).toBe(403);
      expect(((await response.json()) as { reason: string }).reason).toBe('read-only-mode');
    } finally {
      await stopQuietly(server);
    }
  });
});
