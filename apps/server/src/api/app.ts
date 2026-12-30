import type { PointValue } from '@backnet/shared';
import fastifyCookie from '@fastify/cookie';
import fastifyHelmet from '@fastify/helmet';
import { parseCookie } from 'cookie';
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import { Server } from 'socket.io';
import { z } from 'zod';
import {
  canSeePoint,
  canWritePoint,
  hashToken,
  permissionKey,
  roomsFor,
  roomsForPoint,
  SESSION_IDLE_MS,
  type AuthService,
  type SessionStore,
  type User,
  type UserStore,
} from '../auth';
import { RateLimiter, type AuditLog, type AuditResult } from '../audit';
import type { EventBus, PointRegistry, WriteFailureReason, WriteService } from '../core';
import type { HistoryStore } from '../storage';
import { toPointDto } from './point-dto';

export const SESSION_COOKIE = 'backnet_session';

declare module 'fastify' {
  interface FastifyRequest {
    user: User | null;
    sessionToken: string | null;
  }
}

export interface AppContext {
  registry: PointRegistry;
  bus: EventBus<PointValue>;
  history: HistoryStore;
  users: UserStore;
  sessions: SessionStore;
  auth: AuthService;
  writes: WriteService;
  audit: AuditLog;
  /** Limits write requests per user; defaults to 30 per minute. */
  writeLimiter?: RateLimiter | undefined;
  readOnly: boolean;
  /** Send the session cookie only over HTTPS. Enable when the server is behind TLS. */
  cookieSecure: boolean;
  /** Devices that are configured but have no driver yet. */
  skippedDevices: readonly { deviceId: string; protocol: string }[];
  logger?: FastifyBaseLogger | undefined;
  /** How often live sockets are re-validated against the database. */
  socketRecheckMs?: number | undefined;
}

interface ServerToClientEvents {
  snapshot: (values: PointValue[]) => void;
  value: (value: PointValue) => void;
}
type NoEvents = Record<string, never>;
interface SocketData {
  user: User;
  tokenHash: string;
}

const loginBody = z.object({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(256),
});
const historyParams = z.object({ id: z.string().min(1) });
const writeParams = z.object({ id: z.string().min(1).max(200) });
const writeBody = z.object({ value: z.union([z.number(), z.boolean(), z.string().max(256)]) });
const auditQuery = z.object({
  limit: z.coerce.number().int().positive().max(200).optional(),
  before: z.coerce.number().int().positive().optional(),
  pointId: z.string().max(200).optional(),
});
const historyQuery = z.object({
  from: z.coerce.number().int(),
  to: z.coerce.number().int(),
  bucketMs: z.coerce.number().int().positive().optional(),
});

const WRITE_STATUS: Record<WriteFailureReason, number> = {
  'read-only-mode': 403,
  'not-writable': 403,
  'unknown-point': 404,
  'invalid-value': 422,
  'out-of-range': 422,
  'no-driver': 503,
  'driver-error': 502,
};
/** Failures caused by the device side rather than by a refused request. */
const DEVICE_FAILURES = new Set<WriteFailureReason>(['no-driver', 'driver-error']);

const TARGET_BUCKETS = 500;
const MIN_BUCKET_MS = 1000;
const DEFAULT_SOCKET_RECHECK_MS = 60_000;

const publicUser = (user: User) => ({
  id: user.id,
  username: user.username,
  isAdmin: user.isAdmin,
  canWrite: user.canWrite,
  routes: user.routes,
});

/** True if the request comes from the same site (or is not a browser cross-site request). */
function sameOrigin(origin: string | undefined, host: string | undefined): boolean {
  if (origin === undefined) return true;
  try {
    const expected = host?.replace(/:(80|443)$/, '');
    return new URL(origin).host === expected;
  } catch {
    return false;
  }
}

export async function buildApp(context: AppContext): Promise<FastifyInstance> {
  const { registry, bus, history, users, sessions, auth, writes, audit } = context;
  const writeLimiter = context.writeLimiter ?? new RateLimiter({ max: 30, windowMs: 60_000 });
  const startedAt = Date.now();

  const app = Fastify(context.logger ? { loggerInstance: context.logger } : { logger: false });
  await app.register(fastifyHelmet);
  await app.register(fastifyCookie);

  app.decorateRequest('user', null);
  app.decorateRequest('sessionToken', null);

  // Every /api request except login needs a valid session. State-changing requests
  // must also come from the same origin (defence in depth next to SameSite=Strict).
  app.addHook('preHandler', async (request, reply) => {
    const path = request.url.split('?')[0] ?? '';
    if (!path.startsWith('/api/')) return;

    const readOnlyMethod = request.method === 'GET' || request.method === 'HEAD';
    if (!readOnlyMethod && !sameOrigin(request.headers.origin, request.headers.host)) {
      return reply.code(403).send({ error: 'cross-origin request rejected' });
    }
    if (path === '/api/auth/login') return;

    const token = request.cookies[SESSION_COOKIE];
    const session = token === undefined ? undefined : sessions.validate(token);
    if (token === undefined || session === undefined) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
    request.user = session.user;
    request.sessionToken = token;
  });

  const io = new Server<NoEvents, ServerToClientEvents, NoEvents, SocketData>(app.server, {
    serveClient: false,
    allowRequest: (request, callback) => {
      callback(null, sameOrigin(request.headers.origin, request.headers.host));
    },
  });

  app.get('/health', () => ({
    status: 'ok',
    uptimeSec: Math.round((Date.now() - startedAt) / 1000),
  }));

  app.post('/api/auth/login', async (request, reply) => {
    const body = loginBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: 'username and password are required' });

    const result = await auth.login(body.data.username, body.data.password, request.ip);
    if (!result.ok) {
      if (result.reason === 'throttled') {
        return reply.code(429).header('Retry-After', String(result.retryAfterSec)).send({
          error: 'too many attempts, try again later',
          retryAfterSec: result.retryAfterSec,
        });
      }
      return reply.code(401).send({ error: 'invalid username or password' });
    }

    void reply.setCookie(SESSION_COOKIE, result.token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: context.cookieSecure,
      path: '/',
      maxAge: Math.floor(SESSION_IDLE_MS / 1000),
    });
    return { user: publicUser(result.user) };
  });

  app.post('/api/auth/logout', (request, reply) => {
    const token = request.sessionToken;
    if (token !== null) {
      sessions.revoke(token);
      const tokenHash = hashToken(token);
      for (const socket of io.sockets.sockets.values()) {
        if (socket.data.tokenHash === tokenHash) socket.disconnect(true);
      }
    }
    void reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', (request) => ({
    user: request.user === null ? null : publicUser(request.user),
  }));

  app.get('/api/status', (request, reply) => {
    if (request.user?.isAdmin !== true) return reply.code(403).send({ error: 'forbidden' });
    const values = registry.snapshot();
    const byQuality: Record<string, number> = { good: 0, stale: 0, bad: 0, offline: 0 };
    for (const value of values) byQuality[value.quality] = (byQuality[value.quality] ?? 0) + 1;
    return {
      status: 'ok',
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      readOnly: context.readOnly,
      points: { total: registry.list().length, withValue: values.length, byQuality },
      skippedDevices: context.skippedDevices,
      connectedSockets: io.sockets.sockets.size,
    };
  });

  app.get('/api/points', (request) => {
    const user = request.user;
    if (user === null) return [];
    return registry
      .list()
      .filter((point) => canSeePoint(user, point))
      .map((point) => toPointDto(point, registry.getValue(point.id)));
  });

  app.get('/api/points/:id/history', (request, reply) => {
    const params = historyParams.safeParse(request.params);
    const query = historyQuery.safeParse(request.query);
    if (!params.success || !query.success) {
      return reply.code(400).send({ error: 'invalid parameters: from and to (ms) are required' });
    }

    const { id } = params.data;
    const { from, to } = query.data;
    const point = registry.get(id);
    // A point the user may not see is reported as unknown, so its existence is not revealed.
    if (point === undefined || request.user === null || !canSeePoint(request.user, point)) {
      return reply.code(404).send({ error: 'unknown point' });
    }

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

  app.post('/api/points/:id/write', async (request, reply) => {
    const user = request.user;
    if (user === null) return reply.code(401).send({ error: 'unauthorized' });

    const params = writeParams.safeParse(request.params);
    const body = writeBody.safeParse(request.body);
    if (!params.success || !body.success) {
      return reply.code(400).send({ error: 'a value (number, boolean or string) is required' });
    }

    const limit = writeLimiter.hit(`user:${String(user.id)}`);
    if (!limit.allowed) {
      return reply.code(429).header('Retry-After', String(limit.retryAfterSec)).send({
        error: 'too many write requests, try again later',
        retryAfterSec: limit.retryAfterSec,
      });
    }

    const { id } = params.data;
    const { value } = body.data;

    // The attempt is journaled BEFORE anything reaches a device. If the journal is
    // unavailable the write is refused: no change to equipment without an audit trail.
    let auditId: number;
    try {
      auditId = audit.begin({
        user,
        pointId: id,
        oldValue: registry.getValue(id)?.value,
        newValue: value,
        source: 'api',
        ip: request.ip,
      });
    } catch (error) {
      request.log.error({ err: error }, 'audit log unavailable, write refused');
      return reply.code(500).send({ error: 'audit log unavailable, write refused' });
    }
    const settle = (result: Exclude<AuditResult, 'pending'>, reason?: string): void => {
      try {
        audit.finish(auditId, result, reason);
      } catch (error) {
        request.log.error({ err: error }, 'could not finish the audit entry');
      }
    };

    const point = registry.get(id);
    if (point === undefined || !canSeePoint(user, point)) {
      settle('rejected', 'unknown-point');
      return reply.code(404).send({ error: 'unknown point' });
    }
    if (!canWritePoint(user, point)) {
      settle('rejected', 'forbidden');
      return reply
        .code(403)
        .send({ error: 'you are not allowed to write to this point', reason: 'forbidden' });
    }

    let result;
    try {
      result = await writes.write(id, value);
    } catch (error) {
      settle('failed', 'internal-error');
      throw error;
    }
    if (result.ok) {
      settle('ok');
      return { ok: true };
    }
    settle(DEVICE_FAILURES.has(result.reason) ? 'failed' : 'rejected', result.reason);
    return reply
      .code(WRITE_STATUS[result.reason])
      .send({ error: result.message, reason: result.reason });
  });

  app.get('/api/audit', (request, reply) => {
    if (request.user?.isAdmin !== true) return reply.code(403).send({ error: 'forbidden' });
    const query = auditQuery.safeParse(request.query);
    if (!query.success) return reply.code(400).send({ error: 'invalid parameters' });
    return {
      entries: audit.list({
        limit: query.data.limit,
        beforeId: query.data.before,
        pointId: query.data.pointId,
      }),
    };
  });

  io.use((socket, next) => {
    const token = parseCookie(socket.handshake.headers.cookie ?? '')[SESSION_COOKIE];
    const session = token === undefined ? undefined : sessions.validate(token);
    if (session === undefined) {
      next(new Error('unauthorized'));
      return;
    }
    socket.data.user = session.user;
    socket.data.tokenHash = session.tokenHash;
    next();
  });

  io.on('connection', (socket) => {
    const { user } = socket.data;
    void Promise.resolve(socket.join(roomsFor(user))).then(() => {
      socket.emit(
        'snapshot',
        registry.snapshot().filter((value) => {
          const point = registry.get(value.pointId);
          return point !== undefined && canSeePoint(user, point);
        }),
      );
    });
  });

  const unsubscribe = bus.subscribe((value) => {
    io.to(roomsForPoint(registry.get(value.pointId))).emit('value', value);
  });

  // Sessions can be revoked or permissions changed outside this process (e.g. by the CLI),
  // so live sockets are re-checked periodically and reconnect with fresh rights.
  const recheckTimer = setInterval(() => {
    for (const socket of io.sockets.sockets.values()) {
      const fresh = users.findById(socket.data.user.id);
      if (
        !sessions.isValid(socket.data.tokenHash) ||
        fresh === undefined ||
        permissionKey(fresh) !== permissionKey(socket.data.user)
      ) {
        socket.disconnect(true);
      }
    }
  }, context.socketRecheckMs ?? DEFAULT_SOCKET_RECHECK_MS);
  recheckTimer.unref();

  app.addHook('preClose', () => {
    io.local.disconnectSockets(true);
  });
  app.addHook('onClose', () => {
    clearInterval(recheckTimer);
    unsubscribe();
    void io.close();
  });

  return app;
}
