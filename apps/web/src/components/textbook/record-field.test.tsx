// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RecordField } from './record-field';

const mocks = vi.hoisted(() => ({
  upload: vi.fn<(args: unknown) => Promise<void>>(async () => {}),
  stopTrack: vi.fn(),
  stopCapture: vi.fn(),
}));
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: {}, status: 'authenticated' }) }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en' }, l2: { code: 'zh' } }),
}));
vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => ({ getL2: () => ({ display: { translation: false } }) }),
}));
vi.mock('@/components/tokenized-text', () => ({ TokenizedText: () => null }));
vi.mock('./use-instruction-translation', () => ({ useInstructionTranslation: () => null }));
vi.mock('./task-provider', () => ({ useTextbookTask: () => ({ task: { id: 'test-task' } }) }));
vi.mock('@/lib/session-token', () => ({ sessionToken: () => 'test-token' }));
vi.mock('@/lib/logger', () => ({ log: vi.fn() }));
vi.mock('@/lib/user-files-client', () => ({
  UploadError: Error,
  deleteRecording: vi.fn(),
  getRecordingUrl: vi.fn(async () => null),
  listRecordings: vi.fn(async () => []),
  newRecordingId: vi.fn(() => 'test-recording'),
  pickRecordingMime: vi.fn(() => ({ recorderMime: 'audio/webm', mime: 'audio/webm' })),
  uploadRecording: mocks.upload,
}));

let hidden = false;
let recordData = true;

class FakeRecorder {
  state = 'inactive';
  ondataavailable?: (event: { data: Blob }) => void;
  onstop?: () => void;

  start() {
    this.state = 'recording';
  }
  stop() {
    mocks.stopCapture();
    this.state = 'inactive';
    queueMicrotask(() => {
      if (recordData) this.ondataavailable?.({ data: new Blob(['test audio']) });
      this.onstop?.();
    });
  }
}

beforeEach(() => {
  hidden = false;
  recordData = true;
  vi.clearAllMocks();
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:test', revokeObjectURL: vi.fn() });
  vi.stubGlobal('navigator', { mediaDevices: {
    getUserMedia: async () => ({ getTracks: () => [{ stop: mocks.stopTrack }] }),
  } });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function startTake() {
  render(<RecordField stimulus={{ kind: 'record' }} />);
  fireEvent.click(screen.getByText('task.record'));
  await screen.findByText('task.stop_recording');
}

async function setHidden(value: boolean) {
  await act(async () => {
    hidden = value;
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

describe('foreground speaking capture', () => {
  it('finalizes one take when hidden and does not resume when shown', async () => {
    await startTake();
    expect(mocks.upload).not.toHaveBeenCalled();
    await setHidden(true);
    await setHidden(true);
    await setHidden(false);
    expect(mocks.stopCapture).toHaveBeenCalledTimes(1);
    expect(mocks.stopTrack).toHaveBeenCalledTimes(1);
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    expect(mocks.upload).toHaveBeenCalledWith(expect.objectContaining({ taskId: 'test-task' }));
    expect(screen.queryByText('task.stop_recording')).toBeNull();
  });

  it('still saves the normal Stop workflow', async () => {
    await startTake();
    fireEvent.click(screen.getByText('task.stop_recording'));
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1));
    expect(mocks.stopTrack).toHaveBeenCalledTimes(1);
  });

  it('does not replace a saved take with an empty interrupted recording', async () => {
    recordData = false;
    await startTake();
    await setHidden(true);
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(screen.getByText('task.recording_capture_failed')).toBeTruthy();
  });
});
