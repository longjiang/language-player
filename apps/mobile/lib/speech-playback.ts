import { Platform } from 'react-native';
import {configureSpeechAudio,resetReaderMediaAudio} from '@/lib/reader-media-audio';
import {interruptActiveReaderMedia} from '@/lib/reader-media-controls';
import * as Speech from 'expo-speech';
import type { ReaderSpeechSession } from '@langplayer/utils';
import { stopGiggyReaderSpeech } from '@/lib/giggy-reader';
import { speechLogger } from '@/lib/logger';

// Expo has one synthesizer across all reader buttons and settings previews.
let request = 0;

export function stopSpeech(preserveReaderMedia=false) {
  if(!preserveReaderMedia){interruptActiveReaderMedia();resetReaderMediaAudio();}
  request++;
  stopGiggyReaderSpeech();
  void Speech.stop();
}

export async function playSpeech(text: string, options: Speech.SpeechOptions,continuousReader=false) {
  const current = ++request;
  if (Platform.OS === 'ios'||continuousReader) {
    try {
      await configureSpeechAudio(continuousReader);
      speechLogger.log('iOS speech playback enabled in Silent Mode');
    } catch (error) {
      speechLogger.log('iOS speech audio setup failed, using current session', error);
    }
    if (current !== request) { options.onStopped?.(); return; }
    if(Platform.OS==='ios')options = { ...options, useApplicationAudioSession: true };
  }
  Speech.speak(text, options);
}

// The native synthesizer is shared, so a stale session must not pause or
// cancel a later word pronunciation/Settings preview. Android doesn't expose
// pause/resume; the controller uses its reported word boundaries instead.
export function captureReaderSpeechSession(isStarted: () => boolean, onInterrupted: () => void, continuousReader=false): ReaderSpeechSession {
  const current = request;
  let paused = false;
  const fail = () => {
    if (current !== request) return;
    stopSpeech(continuousReader);
    onInterrupted();
  };
  return {
    pause: () => {
      if (current !== request || Platform.OS !== 'ios' || !isStarted()) return false;
      paused = true;
      void Speech.pause().catch(fail);
      return true;
    },
    resume: () => {
      if (current !== request || !paused || !isStarted()) return false;
      paused = false;
      void Speech.resume().catch(fail);
      return true;
    },
    cancel: () => {
      if (current === request) stopSpeech(continuousReader);
    },
  };
}
