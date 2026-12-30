import type { PointValue } from '@backnet/shared';
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import { Server } from 'socket.io';
import { z } from 'zod';
import type { EventBus, PointRegistry } from '../core';
import type { HistoryStore } from '../storage';
import { toPointDto } from './point-dto';

export interface AppContext {
  registry: PointRegistry;
  bus: EventBus<PointValue>;
  history: HistoryStore;
  readOnly: boolean;
  /** Devices that are configured but have no driver yet. */
  skippedDevices: readonly { deviceId: string; protocol: string }[];
  logger?: FastifyBaseLogger | undefined;
}

const historyParams = z.object({ id: z.string().min(1) });
const historyQuery = z.object({
  from: z.coerce.number().int(),
  to: z.coerce.number().int(),
  bucketMs: z.coerce.number().int().positive().optional(),
});

const TARGET_BUCKETS = 500;
const MIN_BUCKET_MS = 1000;

export function buildApp(context: AppContext): FastifyInstance {
  const { registry, bus, history } = context;
  const startedAt = Date.now();

  const app = Fastify(context.logger ? { loggerInstance: context.logger } : { logger: false });

  app.get('/health', () => {
    const values = registry.snapshot();
    const byQuality: Record<string, number> = { good: 0, stale: 0, bad: 0, offline: 0 };
    for (const value of values) byQuality[value.quality] = (byQuality[value.quality] ?? 0) + 1;
    return {
      status: 'ok',
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      readOnly: context.readOnly,
      points: { total: registry.list().length, withValue: values.length, byQuality },
      skippedDevices: context.skippedDevices,
    };
  });

  app.get('/api/points', () =>
    registry.list().map((point) => toPointDto(point, registry.getValue(point.id))),
  );

  app.get('/api/points/:id/history', async (request, reply) => {
    const params = historyParams.safeParse(request.params);
    const query = historyQuery.safeParse(request.query);
    if (!params.success || !query.success) {
      return reply.code(400).send({ error: 'invalid parameters: from and to (ms) are required' });
    }

    const { id } = params.data;
    const { from, to } = query.data;
    if (registry.get(id) === undefined) return reply.code(404).send({ error: 'unknown point' });

    const bucketMs =
      query.data.bucketMs ?? Math.max(MIN_BUCKET_MS, Math.ceil((to - from) / TARGET_BUCKETS));
    try {
      return {
        pointId: id,
        from,
        to,
        bucketMs,
        buckets: history.queryBuckets(id, from, to, bucketMs),
      };
    } catch (error) {
      if (error instanceof RangeError) return reply.code(400).send({ error: error.message });
      throw error;
    }
  });

  const io = new Server(app.server, { serveClient: false });
  io.on('connection', (socket) => {
    socket.emit('snapshot', registry.snapshot());
  });
  const unsubscribe = bus.subscribe((value) => {
    io.emit('value', value);
  });

  app.addHook('preClose', () => {
    io.local.disconnectSockets(true);
  });
  app.addHook('onClose', () => {
    unsubscribe();
    void io.close();
  });

  return app;
}
