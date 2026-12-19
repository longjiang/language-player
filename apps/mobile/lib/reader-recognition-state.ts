import { isClientOfflineError, type TextRecognitionFailure } from '@langplayer/shared';
import { getConnectivity } from './connectivity';
import { isOfflineModeEnabled } from './offline-mode';

export function isRecognitionOffline(): boolean {
  return isOfflineModeEnabled() || getConnectivity() === 'offline';
}

/** Conversion failures may be persisted as categories, never raw server text. */
export type RecognitionFailure = TextRecognitionFailure;

export function recognitionFailureMessage(
  kind: RecognitionFailure,
  source: 'pdf' | 'image',
  manualOffline = false,
) {
  if (kind === 'offline') return manualOffline ? 'error.text_recognition_offline_mode' : 'error.text_recognition_offline';
  if (kind === 'timeout') return 'error.text_recognition_timeout';
  return source === 'pdf' ? 'error.pdf_text_recognition_failed' : 'msg.image_reader_ocr_error';
}

/** Old gallery records carried a flag and raw detail; only use their flag. */
export function restoreRecognitionFailure(kind: unknown, oldError?: boolean): RecognitionFailure | undefined {
  if (kind === 'offline' || kind === 'timeout' || kind === 'failed') return kind;
  return oldError ? 'failed' : undefined;
}

/**
 * An expired PDF result normally revalidates, but remains valid to read
 * offline. Preserve the actual expiration on disk, so reconnecting does not
 * extend its revalidation clock.
 */
export function honorStalePdfTextOffline(raw: string, now = Date.now()): string {
  try {
    const cached = JSON.parse(raw);
    if (typeof cached?.md === 'string' && cached.md.trim() && cached.expires <= now) {
      return JSON.stringify({ md: cached.md, expires: now + 60_000 });
    }
  } catch { /* The cache handles malformed entries as normal misses. */ }
  return raw;
}

/** Shelf sync deliberately retains useful non-offline diagnostics. Its result
 * can wrap the original gate message with a documented stage suffix. */
export function shelfOfflineMessage(error: unknown, detail?: string | null) {
  if (isOfflineModeEnabled()) return 'error.offline_mode_blocked';
  const cause = detail?.split(' · ', 1)[0];
  return getConnectivity() === 'offline' || isClientOfflineError(error) || isClientOfflineError(cause)
    ? 'msg.feature_requires_connection' : null;
}
