import * as Speech from 'expo-speech';
import type { VoiceCandidate } from '@langplayer/shared';
import { logwarn, speechLogger } from '@/lib/logger';

/**
 * Installed TTS voices, enumerated once per app session (ARCH-031
 * § Integration: "enumerates `getAvailableVoicesAsync()` once per session").
 *
 * This used to live inside `useSpeech()`, so every component that mounted a
 * `SpeakButton` — every dictionary card, every word-list card — fired its own
 * native enumeration. A saved-words grid mounted dozens of them, and each such
 * mount costs a native round-trip. One cached promise serves them all.
 *
 * A failed enumeration is not cached: the web build throws here (and some
 * platforms may transiently fail), and a later mount should be able to retry.
 */
let voicesRequest: Promise<VoiceCandidate[]> | null = null;

export function getInstalledVoices(): Promise<VoiceCandidate[]> {
  if (!voicesRequest) {
    voicesRequest = Speech.getAvailableVoicesAsync()
      .then((voices) => {
        const mapped: VoiceCandidate[] = voices.map((voice) => ({
          identifier: voice.identifier,
          name: voice.name,
          lang: voice.language,
          quality: voice.quality,
        }));
        speechLogger.log('enumerated %d voices', mapped.length);
        return mapped;
      })
      .catch((err) => {
        voicesRequest = null;
        logwarn('voice enumeration unavailable on this platform:', err);
        return [] as VoiceCandidate[];
      });
  }
  return voicesRequest;
}
