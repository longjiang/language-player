import { describe, expect, it } from 'vitest';
import { classifyTextRecognitionError, isClientOfflineError, OFFLINE_MODE_ERROR_CODE } from './client-errors';

describe('reader-safe client error categories', () => {
  it('recognizes manual Offline Mode by stable code, name or legacy message', () => {
    expect(isClientOfflineError({ code: OFFLINE_MODE_ERROR_CODE })).toBe(true);
    expect(isClientOfflineError({ name: 'OfflineModeError' })).toBe(true);
    expect(classifyTextRecognitionError('Network requests are blocked by Offline Mode')).toBe('offline');
  });

  it('uses a confirmed connection state, not an ambiguous failed fetch', () => {
    expect(classifyTextRecognitionError(new TypeError('Failed to fetch'), true)).toBe('offline');
    expect(classifyTextRecognitionError(new TypeError('Failed to fetch'))).toBe('failed');
  });

  it('distinguishes a timeout from cancellation and unknown server failures', () => {
    expect(classifyTextRecognitionError({ name: 'TimeoutError' })).toBe('timeout');
    expect(classifyTextRecognitionError(new Error('Vision timed out after 90s'))).toBe('timeout');
    expect(classifyTextRecognitionError({ name: 'AbortError' })).toBe('failed');
    expect(classifyTextRecognitionError({ message: 'Server detail not for display' })).toBe('failed');
  });
});
