import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  honorStalePdfTextOffline, isRecognitionOffline,
  recognitionFailureMessage, restoreRecognitionFailure, shelfOfflineMessage,
} from './reader-recognition-state';

const state = vi.hoisted(() => ({ connectivity: 'online', manual: false }));
vi.mock('./connectivity', () => ({ getConnectivity: () => state.connectivity }));
vi.mock('./offline-mode', () => ({ isOfflineModeEnabled: () => state.manual }));

beforeEach(() => { state.connectivity = 'online'; state.manual = false; });

describe('native reader recognition failure copy', () => {
  it('selects explicit manual-mode, connectivity, timeout and reader-specific translations', () => {
    expect(recognitionFailureMessage('offline', 'pdf', true)).toBe('error.text_recognition_offline_mode');
    expect(recognitionFailureMessage('offline', 'image')).toBe('error.text_recognition_offline');
    expect(recognitionFailureMessage('timeout', 'pdf')).toBe('error.text_recognition_timeout');
    expect(recognitionFailureMessage('failed', 'pdf')).toBe('error.pdf_text_recognition_failed');
    expect(recognitionFailureMessage('failed', 'image')).toBe('msg.image_reader_ocr_error');
  });

  it('drops old raw diagnostics and restores only recognized gallery error kinds', () => {
    expect(restoreRecognitionFailure('offline')).toBe('offline');
    expect(restoreRecognitionFailure('HTTP 429 · internal-only detail', true)).toBe('failed');
    expect(restoreRecognitionFailure('unknown')).toBeUndefined();
  });

  it('recognizes both trusted loss of connectivity and the manual mode override', () => {
    state.connectivity = 'unknown';
    expect(isRecognitionOffline()).toBe(false);
    state.connectivity = 'offline';
    expect(isRecognitionOffline()).toBe(true);
    expect(shelfOfflineMessage(new TypeError('Network request failed'))).toBe('msg.feature_requires_connection');
    state.connectivity = 'online';
    state.manual = true;
    expect(isRecognitionOffline()).toBe(true);
    expect(shelfOfflineMessage({ name: 'OfflineModeError' })).toBe('error.offline_mode_blocked');
  });

  it('hides even a wrapped manual gate diagnostic without removing other shelf diagnostics', () => {
    expect(shelfOfflineMessage('msg.sync_failed', 'Network requests are blocked by Offline Mode · uploading the bytes'))
      .toBe('msg.feature_requires_connection');
    expect(shelfOfflineMessage('file_too_large', 'HTTP 413 · uploading the bytes')).toBeNull();
  });

  it('uses stale recognized text offline, without manufacturing valid empty text', () => {
    const raw = JSON.stringify({ md: 'Retained words', expires: 10 });
    expect(JSON.parse(honorStalePdfTextOffline(raw, 100))).toMatchObject({ md: 'Retained words', expires: 60100 });
    const blank = JSON.stringify({ md: '  ', expires: 10 });
    expect(honorStalePdfTextOffline(blank, 100)).toBe(blank);
    expect(honorStalePdfTextOffline('invalid JSON', 100)).toBe('invalid JSON');
    const fresh = JSON.stringify({ md: 'Still fresh', expires: 1000 });
    expect(honorStalePdfTextOffline(fresh, 100)).toBe(fresh);
  });
});
