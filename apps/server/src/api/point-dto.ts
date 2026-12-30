import type { PointDto, PointValue } from '@backnet/shared';
import type { RegisteredPoint } from '../core';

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
