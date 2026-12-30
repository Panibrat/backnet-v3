import type { PointDto } from '@backnet/shared';
import type { TFunction } from 'i18next';

/** Human-readable value of a point, or an em dash when it has none yet. */
export function formatValue(point: PointDto, t: TFunction): string {
  const value = point.value?.value;
  if (value === undefined) return t('points.noValue');
  if (typeof value === 'boolean') return t(value ? 'boolean.true' : 'boolean.false');
  if (typeof value === 'number') {
    return point.precision === undefined ? String(value) : value.toFixed(point.precision);
  }
  return value;
}

export const formatUnit = (point: PointDto): string => point.unit ?? '';
