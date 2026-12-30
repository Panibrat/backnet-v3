import type { PointValue } from '@backnet/shared';

export type WriteValue = PointValue['value'];

export type WriteFailureReason =
  | 'unknown-point'
  | 'read-only-mode'
  | 'not-writable'
  | 'invalid-value'
  | 'out-of-range'
  | 'no-driver'
  | 'driver-error';

export type WriteResult = { ok: true } | { ok: false; reason: WriteFailureReason; message: string };

/**
 * A driver talks to one device and pushes readings into the PointRegistry.
 * It must not decide who may write: that is the WriteService's job.
 */
export interface Driver {
  readonly deviceId: string;
  start(): void | Promise<void>;
  stop(): void | Promise<void>;
  write(pointId: string, value: WriteValue): Promise<WriteResult>;
}
