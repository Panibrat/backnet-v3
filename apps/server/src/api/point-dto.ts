import type { PointValue } from '@backnet/shared';
import type { RegisteredPoint } from '../core';

/** What the API tells clients about a point. Never includes connection details or sources. */
export interface PointDto {
  id: string;
  deviceId: string;
  name: string;
  description?: string | undefined;
  kind: string;
  access: string;
  unit?: string | undefined;
  precision?: number | undefined;
  min?: number | undefined;
  max?: number | undefined;
  group?: string | undefined;
  zone?: string | undefined;
  trended: boolean;
  value: PointValue | null;
}

export function toPointDto(point: RegisteredPoint, value: PointValue | undefined): PointDto {
  const { config } = point;
  return {
    id: point.id,
    deviceId: point.deviceId,
    name: config.name,
    description: config.description,
    kind: config.kind,
    access: config.access,
    unit: config.unit,
    precision: config.precision,
    min: config.min,
    max: config.max,
    group: config.group,
    zone: config.zone,
    trended: config.trend?.enabled === true,
    value: value ?? null,
  };
}
