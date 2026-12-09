/**
 * Extension playback + speech settings.
 *
 * These live in chrome.storage.local under their own keys (the extension has
 * no backend sync — see docs/arch/011-settings-architecture.md). Display
 * settings keep their existing storage contract (extensionDisplaySettings +
 * the legacy flat keys the transcript reads: showPhonetics / showTranslation /
 * textScale); this module owns only the Playback and Speech settings that the
 * SettingsModal writes and the transcript/dictionary apply.
 */

import { pickBestVoice } from '@langplayer/shared';
import { logerr } from './i18n';

export interface PlaybackSettings {
  /** Smooth-scroll the transcript to the active cue when it changes. */
  smoothScroll: boolean;
  /** SPEC-135 karaoke visual: dim words that have not been spoken yet on the
   *  active line (web default-on karaoke). */
  karaokeMode: boolean;
}

export interface SpeechSettings {
  /** The SpeechSynthesis voiceURI to use for pronunciation; '' = default. */
  voiceURI: string;
  /** Speech rate (0.1–10, typical 0.5–1.5); shared web/mobile default is 1.0. */
  rate: number;
}

export const DEFAULT_PLAYBACK: PlaybackSettings = {
  // SPEC-135 EXT-19: web's shared default is off (types.ts smoothScroll: false).
  smoothScroll: false,
  // Web's shared default is on (types.ts karaokeMode: true).
  karaokeMode: true,
};

export const DEFAULT_SPEECH: SpeechSettings = {
  voiceURI: '',
  // SPEC-135 EXT-36: matches the shared SPEECH_DEFAULTS.rate (web/mobile).
  rate: 1.0,
};

/** Storage keys (kept in one place so readers/writers cannot drift). */
export const PLAYBACK_SETTINGS_KEY = 'extensionPlaybackSettings';
export const SPEECH_SETTINGS_KEY = 'extensionSpeechSettings';

export async function loadPlaybackSettings(): Promise<PlaybackSettings> {
  try {
    const stored = await chrome.storage.local.get(PLAYBACK_SETTINGS_KEY);
    return { ...DEFAULT_PLAYBACK, ...(stored[PLAYBACK_SETTINGS_KEY] || {}) };
  } catch (err) {
    logerr('[LP Extension] loadPlaybackSettings failed — using defaults:', err);
    return { ...DEFAULT_PLAYBACK };
  }
}

export function savePlaybackSettings(settings: PlaybackSettings): void {
  chrome.storage.local.set({ [PLAYBACK_SETTINGS_KEY]: settings }).catch(() => {});
}

export async function loadSpeechSettings(): Promise<SpeechSettings> {
  try {
    const stored = await chrome.storage.local.get(SPEECH_SETTINGS_KEY);
    return { ...DEFAULT_SPEECH, ...(stored[SPEECH_SETTINGS_KEY] || {}) };
  } catch (err) {
    logerr('[LP Extension] loadSpeechSettings failed — using defaults:', err);
    return { ...DEFAULT_SPEECH };
  }
}

export function saveSpeechSettings(settings: SpeechSettings): void {
  chrome.storage.local.set({ [SPEECH_SETTINGS_KEY]: settings }).catch(() => {});
}

/**
 * Apply the stored speech settings to an utterance before it is spoken.
 * Falls back to the L2 language code when the chosen voice is no longer
 * available (e.g. the OS voice list changed), and always honours `rate`.
 */
export function applySpeechToUtterance(
  utterance: SpeechSynthesisUtterance,
  l2Code: string,
  speech: SpeechSettings,
): void {
  const voices = typeof speechSynthesis !== 'undefined' ? speechSynthesis.getVoices() : [];
  // SPEC-135 EXT-36: use the shared quality ranking (ARCH-031) instead of an
  // exact voiceURI match or a raw language tag. A saved voice still wins; a
  // missing one falls back to the best L2 voice (premium/enhanced/network
  // before compact local), and only then to the platform default for the L2.
  const candidates = voices.map((voice) => ({
    identifier: voice.voiceURI,
    name: voice.name,
    lang: voice.lang,
    localService: voice.localService,
    isDefault: voice.default,
  }));
  const best = pickBestVoice(candidates, l2Code, speech.voiceURI || null);
  const voice = best ? voices.find((candidate) => candidate.voiceURI === best.identifier) : null;
  if (voice) {
    utterance.voice = voice;
  } else if (l2Code) {
    // No installed L2 voice: keep the language so the platform can still pick
    // its best match rather than speaking with a wrong-language voice.
    utterance.lang = l2Code;
  }
  if (speech.rate > 0) {
    utterance.rate = speech.rate;
  }
}
