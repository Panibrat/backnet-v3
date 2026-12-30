import type { TFunction } from 'i18next';
import { ApiError } from '../api/client';

/** Turns a failed write into a message a person can act on. */
export function writeErrorMessage(error: unknown, t: TFunction): string {
  if (!(error instanceof ApiError)) return t('write.errors.generic');
  if (error.status === 0) return t('write.errors.network');
  if (error.status === 401) return t('write.errors.unauthorized');
  if (error.status === 429) {
    return t('write.errors.rateLimited', { seconds: error.retryAfterSec ?? 60 });
  }
  if (error.reason !== undefined) {
    return t(`write.errors.${error.reason}`, { defaultValue: error.message });
  }
  return t('write.errors.generic');
}
