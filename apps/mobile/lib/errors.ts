import { isOfflineModeError } from './offline-mode';

type Translate = (key: string) => string;

/**
 * Legacy UI helper: known app errors (e.g. Offline Mode) map to translation
 * keys, but unknown errors pass through their diagnostic string. New UI
 * should classify failures and render an explicit safe translation instead.
 */
export function localizedError(
  t: Translate,
  e: unknown,
  fallbackKey = 'error.general',
): string {
  if (isOfflineModeError(e)) return t('error.offline_mode_blocked');
  if (e instanceof Error && e.message) return e.message;
  if (typeof e === 'string' && e) return e;
  return t(fallbackKey);
}
