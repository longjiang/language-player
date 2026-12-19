/** Stable client failure identifiers. Only UI translations should reach users. */
export const OFFLINE_MODE_ERROR_CODE = 'OFFLINE_MODE';
export const TEXT_RECOGNITION_TIMEOUT_CODE = 'TEXT_RECOGNITION_TIMEOUT';
const LEGACY_OFFLINE_MODE_MESSAGE = 'Network requests are blocked by Offline Mode';

function details(error: unknown): { code?: unknown; name?: unknown; message?: unknown } {
  if (typeof error === 'string') return { message: error };
  if (typeof error === 'object' && error !== null) return error;
  return {};
}

/** Match the app network gate, including callers that still throw its legacy string. */
export function isClientOfflineError(error: unknown): boolean {
  const { code, name, message } = details(error);
  return code === OFFLINE_MODE_ERROR_CODE || (name === 'OfflineModeError' || name === 'OfflineError') ||
    message === LEGACY_OFFLINE_MODE_MESSAGE;
}

export type TextRecognitionFailure = 'offline' | 'timeout' | 'failed';

/** Classify a recognition failure; raw details are for diagnostics, not display. */
export function classifyTextRecognitionError(error: unknown, offline = false): TextRecognitionFailure {
  const { code, name, message } = details(error);
  if (offline || isClientOfflineError(error)) return 'offline';
  if (code === TEXT_RECOGNITION_TIMEOUT_CODE || name === 'TimeoutError' ||
      (typeof message === 'string' && /^(?:Vision|OCR|Text recognition).*\btimed out\b/i.test(message))) {
    return 'timeout';
  }
  return 'failed';
}
