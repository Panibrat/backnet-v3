import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pino } from 'pino';
import { describe, expect, it } from 'vitest';
import { startServer } from './bootstrap';
import { parseEnv } from './env';

const exampleConfig = path.resolve(import.meta.dirname, '../../../config.example');
const silent = pino({ level: 'silent' });

async function tempData(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), 'backnet-data-'));
}

describe('startServer', () => {
  it('starts with the example configuration, serves points and stops cleanly', async () => {
    const dataDir = await tempData();
    const env = parseEnv({ CONFIG_DIR: exampleConfig, DATA_DIR: dataDir, PORT: '0' });
    const server = await startServer(env, silent);
    try {
      const points = (await server.app.inject('/api/points')).json<unknown[]>();
      expect(points).toHaveLength(4);

      const health = (await server.app.inject('/health')).json<{ readOnly: boolean }>();
      expect(health.readOnly).toBe(true);

      const response = await fetch(`${server.address}/health`);
      expect(response.status).toBe(200);
    } finally {
      await server.stop();
    }
    expect(existsSync(path.join(dataDir, 'backnet.db'))).toBe(true);
  });

  it('refuses to start on a network address without authentication', async () => {
    const env = parseEnv({
      HOST: '0.0.0.0',
      CONFIG_DIR: exampleConfig,
      DATA_DIR: await tempData(),
    });
    await expect(startServer(env, silent)).rejects.toThrow(/no authentication/);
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
