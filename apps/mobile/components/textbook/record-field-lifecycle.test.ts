// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RecordField } from './RecordField';

const fake = vi.hoisted(() => ({
  state: 'active',
  os: 'android',
  isRecording: false,
  listeners: new Set<(state: string) => void>(),
  onStatus: null as null | ((status: { isFinished: boolean; hasError: boolean; url: string }) => void),
  record: vi.fn(),
  interruptReader: vi.fn(),
  stop: vi.fn(async () => {}),
  upload: vi.fn<(args: unknown) => Promise<void>>(async () => {}),
}));

vi.mock('react-native', async () => {
  const { createElement: el } = await import('react');
  return {
    AppState: {
      get currentState() { return fake.state; },
      addEventListener: (_event: string, listener: (state: string) => void) => {
        fake.listeners.add(listener);
        return { remove: () => fake.listeners.delete(listener) };
      },
    },
    Platform: { get OS() { return fake.os; } },
    View: ({ children }: { children: import('react').ReactNode }) => el('div', null, children),
    Text: ({ children }: { children: import('react').ReactNode }) => el('span', null, children),
    Pressable: ({ children, onPress, disabled }: {
      children: import('react').ReactNode; onPress: () => void; disabled?: boolean;
    }) => el('button', { onClick: onPress, disabled }, children),
    ActivityIndicator: () => null,
  };
});
vi.mock('expo-audio', () => {
  const recorder = {
    uri: 'file:///test-take.m4a',
    prepareToRecordAsync: async () => {},
    record: fake.record,
    stop: fake.stop,
    getStatus: () => ({ durationMillis: 1250 }),
  };
  return {
    RecordingPresets: { HIGH_QUALITY: {} },
    requestRecordingPermissionsAsync: async () => ({ granted: true }),
    setAudioModeAsync: async () => {},
    useAudioPlayer: () => ({}),
    useAudioPlayerStatus: () => ({ playing: false }),
    useAudioRecorder: (_options: unknown, status: NonNullable<typeof fake.onStatus>) => {
      fake.onStatus = status;
      return recorder;
    },
    useAudioRecorderState: () => ({ isRecording: fake.isRecording, durationMillis: 1250 }),
  };
});
vi.mock('@langplayer/textbooks', () => ({
  RECORDING_MAX_SEC: 1800,
  formatDuration: (milliseconds: number) => String(milliseconds),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ token: 'test-token' }) }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/contexts/LanguageContext', () => ({
  useLanguage: () => ({ l1Lang: { code: 'en' }, l2Lang: { code: 'zh' } }),
}));
vi.mock('@/contexts/SettingsContext', () => ({
  useSettingsContext: () => ({ getL2: () => ({ display: { translation: false } }) }),
}));
vi.mock('@/components/TokenizedText', () => ({ TokenizedText: () => null }));
vi.mock('@/hooks/use-instruction-translation', () => ({ useInstructionTranslation: () => null }));
vi.mock('@/lib/logger', () => ({ log: vi.fn() }));
vi.mock('@/lib/reader-media-controls', () => ({ interruptActiveReaderMedia: fake.interruptReader }));
vi.mock('@/lib/sync-db', () => ({ makeSyncId: () => 'test-id' }));
vi.mock('@/lib/user-files-client', () => ({
  UploadError: Error,
  deleteRecording: vi.fn(),
  getRecordingUrl: async () => null,
  listRecordings: async () => [],
  uploadRecording: fake.upload,
}));
vi.mock('./task-provider', () => ({ useTextbookTask: () => ({ task: { id: 'test-task' } }) }));

beforeEach(() => {
  vi.clearAllMocks();
  fake.state = 'active';
  fake.os = 'android';
  fake.isRecording = true;
});
afterEach(cleanup);

async function start() {
  render(createElement(RecordField, { stimulus: { kind: 'record' } }));
  fireEvent.click(screen.getByText('task.record'));
  await screen.findByText('task.stop_recording');
  expect(fake.interruptReader).toHaveBeenCalledTimes(1);
}

async function appState(state: string) {
  await act(async () => {
    fake.state = state;
    for (const listener of fake.listeners) listener(state);
  });
}

it('waits for Android finalization after a background pause, saves once, and never restarts', async () => {
  await start();
  expect(fake.upload).not.toHaveBeenCalled();
  fake.isRecording = false;
  await appState('background');
  expect(fake.stop).toHaveBeenCalledTimes(1);
  expect(fake.upload).not.toHaveBeenCalled();
  await act(async () => {
    fake.onStatus?.({ isFinished: true, hasError: false, url: 'file:///test-take.m4a' });
    fake.onStatus?.({ isFinished: true, hasError: false, url: 'file:///test-take.m4a' });
  });
  await appState('active');
  expect(fake.upload).toHaveBeenCalledTimes(1);
  expect(fake.upload).toHaveBeenCalledWith(expect.objectContaining({ durationMs: 1250 }));
  expect(fake.record).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('task.stop_recording')).toBeNull();
});

it('still saves an ordinary iOS Stop without a completion event', async () => {
  fake.os = 'ios';
  await start();
  fireEvent.click(screen.getByText('task.stop_recording'));
  await waitFor(() => expect(fake.upload).toHaveBeenCalledTimes(1));
  expect(fake.stop).toHaveBeenCalledTimes(1);
});
