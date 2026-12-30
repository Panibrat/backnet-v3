import { z } from 'zod';

const booleanString = (fallback: 'true' | 'false') =>
  z
    .enum(['true', 'false'])
    .default(fallback)
    .transform((value) => value === 'true');

export const envSchema = z.object({
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  CONFIG_DIR: z.string().min(1).default('config'),
  DATA_DIR: z.string().min(1).default('data'),
  /** Starts read-only: nothing is written to equipment unless this is explicitly set to "false". */
  READ_ONLY: booleanString('true'),
  /** Temporary safeguard until login exists: required to listen on a non-loopback address. */
  ALLOW_UNAUTHENTICATED: booleanString('false'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`invalid environment: ${problems}`);
  }
  return result.data;
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

export function isLoopback(host: string): boolean {
  return LOOPBACK_HOSTS.has(host);
}

/** Refuses to expose an API without authentication to the network by accident. */
export function assertSafeBinding(env: Env): void {
  if (!isLoopback(env.HOST) && !env.ALLOW_UNAUTHENTICATED) {
    throw new Error(
      `refusing to listen on ${env.HOST}: the API has no authentication yet. ` +
        'Use HOST=127.0.0.1, or set ALLOW_UNAUTHENTICATED=true if you really know what you are doing.',
    );
  }
}
