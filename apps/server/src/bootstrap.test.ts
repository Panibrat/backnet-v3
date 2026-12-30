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
