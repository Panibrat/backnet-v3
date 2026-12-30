import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { PointValue } from '@backnet/shared';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { buildApp } from './api/app';
import { loadDevices, type ConfigIssue } from './config/load-devices';
import { EventBus, PointRegistry, startStaleMonitor, WriteService } from './core';
import { createDrivers } from './drivers/create-drivers';
import { AuditLog } from './audit';
import { AuthService, SessionStore, UserStore } from './auth';
import { isLoopback, type Env } from './env';
import {
  HistoryStore,
  HistoryWriter,
  migrate,
  migrations,
  openDatabase,
  pruneHistory,
  trendedPoints,
} from './storage';

const PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;

export interface RunningServer {
  app: FastifyInstance;
  address: string;
  stop(): Promise<void>;
}

export const formatConfigIssues = (issues: readonly ConfigIssue[]): string =>
  issues
    .map(
      (issue) => `  ${issue.file}${issue.path === '' ? '' : ` [${issue.path}]`}: ${issue.message}`,
    )
    .join('\n');

/** Wires config, core, drivers, storage and the HTTP API together and starts listening. */
export async function startServer(env: Env, logger: FastifyBaseLogger): Promise<RunningServer> {
  const loaded = await loadDevices(path.join(env.CONFIG_DIR, 'devices'));
  if (!loaded.ok) {
    throw new Error(`invalid configuration:\n${formatConfigIssues(loaded.issues)}`);
  }

  await mkdir(env.DATA_DIR, { recursive: true });
  const db = openDatabase(path.join(env.DATA_DIR, 'backnet.db'));
  migrate(db, migrations);
  const history = new HistoryStore(db);
  const users = new UserStore(db);
  const sessions = new SessionStore(db, users);
  const auth = new AuthService({ users, sessions });
  if (users.count() === 0) {
    logger.warn('no users exist yet: create one with `pnpm user add <name> --admin`');
  }
  if (!isLoopback(env.HOST) && !env.COOKIE_SECURE) {
    logger.warn(
      'listening on a network address with COOKIE_SECURE=false: sessions travel over plain HTTP, use a VPN or HTTPS',
    );
  }

  const bus = new EventBus<PointValue>((error) => {
    logger.error({ err: error }, 'event listener failed');
  });
  const registry = new PointRegistry(loaded.devices, { bus });

  const writer = new HistoryWriter(trendedPoints(registry.list()), {
    store: history,
    onError: (error) => {
      logger.error({ err: error }, 'failed to write history');
    },
  });
  writer.start(bus);

  const { drivers, skipped } = createDrivers(loaded.devices, { registry, logger });
  for (const device of skipped) {
    logger.warn(device, 'no driver for this protocol yet, device skipped');
  }
  for (const driver of drivers) await driver.start();

  const writes = new WriteService({ registry, drivers, readOnly: env.READ_ONLY });
  const audit = new AuditLog(db);
  if (env.READ_ONLY) logger.info('read-only mode: writes to equipment are refused');

  const stopStaleMonitor = startStaleMonitor(registry);
  const prune = () => {
    const removed = pruneHistory(history, registry.list(), Date.now());
    if (removed > 0) logger.info({ removed }, 'old history removed');
    sessions.purgeExpired();
  };
  prune();
  const pruneTimer = setInterval(prune, PRUNE_INTERVAL_MS);
  pruneTimer.unref();

  const app = await buildApp({
    registry,
    bus,
    history,
    users,
    sessions,
    auth,
    writes,
    audit,
    cookieSecure: env.COOKIE_SECURE,
    readOnly: env.READ_ONLY,
    skippedDevices: skipped,
    logger,
  });

  try {
    const address = await app.listen({ host: env.HOST, port: env.PORT });
    logger.info(
      {
        address,
        devices: loaded.devices.length,
        points: registry.list().length,
        readOnly: env.READ_ONLY,
      },
      'server started',
    );

    return {
      app,
      address,
      stop: async () => {
        stopStaleMonitor();
        clearInterval(pruneTimer);
        for (const driver of drivers) await driver.stop();
        await app.close();
        writer.stop();
        db.close();
      },
    };
  } catch (error) {
    stopStaleMonitor();
    clearInterval(pruneTimer);
    for (const driver of drivers) await driver.stop();
    writer.stop();
    db.close();
    throw error;
  }
}
