import { Platform } from 'react-native';
import { setAudioModeAsync } from 'expo-audio';
import * as Speech from 'expo-speech';
import { speechLogger } from '@/lib/logger';

// Expo has one synthesizer across all reader buttons and settings previews.
let request = 0;

export function stopSpeech() {
  request++;
  void Speech.stop();
}

export async function playSpeech(text: string, options: Speech.SpeechOptions) {
  const current = ++request;
  if (Platform.OS === 'ios') {
    try {
      await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers' });
      speechLogger.log('iOS speech playback enabled in Silent Mode');
    } catch (error) {
      speechLogger.log('iOS speech audio setup failed, using current session', error);
    }
    if (current !== request) { options.onStopped?.(); return; }
    options = { ...options, useApplicationAudioSession: true };
  }
  Speech.speak(text, options);
}
