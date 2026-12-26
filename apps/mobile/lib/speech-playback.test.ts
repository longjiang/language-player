import { expect, it, vi } from 'vitest';
import { Platform } from 'react-native';
import { setAudioModeAsync } from 'expo-audio';
import * as Speech from 'expo-speech';
import { captureReaderSpeechSession, playSpeech, stopSpeech } from './speech-playback';

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('@/lib/giggy-reader', () => ({ stopGiggyReaderSpeech: vi.fn() }));
vi.mock('../modules/reader-media/src',()=>({readerMediaNative:null}));
vi.mock('expo-audio', () => ({ setAudioModeAsync: vi.fn() }));
vi.mock('expo-speech', () => ({ speak: vi.fn(), stop: vi.fn(), pause: vi.fn(async () => {}), resume: vi.fn(async () => {}) }));
vi.mock('@/lib/logger', () => ({ speechLogger: { log: vi.fn() } }));

it('waits for Silent Mode playback before speaking with the selected voice', async () => {
  const options = { voice: 'monica', language: 'es-ES', rate: 0.75 };
  const pending = playSpeech('Hola', options);
  expect(Speech.speak).not.toHaveBeenCalled();
  await pending;
  expect(setAudioModeAsync).toHaveBeenCalledWith(expect.objectContaining({ playsInSilentMode: true }));
  expect(Speech.speak).toHaveBeenCalledWith('Hola', { ...options, useApplicationAudioSession: true });
});

it('respects stop while the audio session is being configured', async () => {
  const pending = playSpeech('Cancelado', {});
  stopSpeech();
  await pending;
  expect(Speech.speak).not.toHaveBeenCalledWith('Cancelado', expect.anything());
});

it('leaves Android audio handling unchanged', async () => {
  vi.clearAllMocks();
  Object.assign(Platform, { OS: 'android' });
  await playSpeech('Hola', {});
  expect(setAudioModeAsync).not.toHaveBeenCalled();
  expect(Speech.speak).toHaveBeenCalledWith('Hola', {});
});

it('owns iOS pause and resume but does not affect a replacement utterance', async () => {
  vi.clearAllMocks();
  Object.assign(Platform, { OS: 'ios' });
  await playSpeech('Largo', {});
  const session = captureReaderSpeechSession(() => true, vi.fn());
  expect(session.pause()).toBe(true);
  expect(session.resume()).toBe(true);
  expect(Speech.pause).toHaveBeenCalledOnce();
  expect(Speech.resume).toHaveBeenCalledOnce();
  expect(session.pause()).toBe(true);
  await playSpeech('Replacement', {});
  expect(session.resume()).toBe(false);
  session.cancel();
  expect(Speech.stop).not.toHaveBeenCalled();
});

it('uses fallback on Android and before iOS has started', async () => {
  vi.clearAllMocks();
  Object.assign(Platform, { OS: 'android' });
  await playSpeech('Largo', {});
  expect(captureReaderSpeechSession(() => true, vi.fn()).pause()).toBe(false);
  expect(Speech.pause).not.toHaveBeenCalled();
  Object.assign(Platform, { OS: 'ios' });
  await playSpeech('Largo', {});
  expect(captureReaderSpeechSession(() => false, vi.fn()).pause()).toBe(false);
});
