import { z } from 'zod';
import { pointAccess, pointKind } from './device-config';
import { pointValue } from './point-value';

/** A point as the API describes it to clients: no connection details, no sources. */
export const pointDto = z.object({
  id: z.string(),
  deviceId: z.string(),
  name: z.string(),
  description: z.string().optional(),
  kind: pointKind,
  access: pointAccess,
  unit: z.string().optional(),
  precision: z.number().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  group: z.string().optional(),
  zone: z.string().optional(),
  trended: z.boolean(),
  value: pointValue.nullable(),
});
export type PointDto = z.infer<typeof pointDto>;

export const publicUser = z.object({
  id: z.number(),
  username: z.string(),
  isAdmin: z.boolean(),
  canWrite: z.boolean(),
  routes: z.array(z.string()),
});
export type PublicUser = z.infer<typeof publicUser>;

export const sessionResponse = z.object({ user: publicUser });
export const pointListResponse = z.array(pointDto);
export const okResponse = z.object({ ok: z.literal(true) });

export const apiError = z.object({
  error: z.string(),
  reason: z.string().optional(),
  retryAfterSec: z.number().optional(),
});
export type ApiErrorBody = z.infer<typeof apiError>;

export const historyBucket = z.object({
  /** Start of the bucket, in ms. */
  ts: z.number(),
  avg: z.number(),
  min: z.number(),
  max: z.number(),
  count: z.number(),
});
export type HistoryBucketDto = z.infer<typeof historyBucket>;

export const historyResponse = z.object({
  pointId: z.string(),
  from: z.number(),
  to: z.number(),
  bucketMs: z.number(),
  buckets: z.array(historyBucket),
});
export type HistoryResponse = z.infer<typeof historyResponse>;
