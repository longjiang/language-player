import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReaderSpeechCallbacks } from '@langplayer/utils';
import { captureReaderSpeechSession, playSpeech, stopSpeech } from '@/lib/speech-playback';
import type * as Speech from 'expo-speech';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { getInstalledVoices } from '@/lib/device-voices';
import { useAuth } from '@/contexts/AuthContext';
import { useEffectiveOffline } from '@/contexts/SyncStatusContext';
import { isOfflineModeEnabled } from '@/lib/offline-mode';
import { stopGiggyReaderSpeech } from '@/lib/giggy-reader';
import { eligibleGiggyText, getReaderVoice, readerCanAttemptCloud, clearReaderCloudCooldown, giggyReaderPilot, startGiggyReaderSpeech } from '@/lib/giggy-reader';
import { useLanguage } from '@/contexts/LanguageContext';
import { logwarn, speechLogger } from '@/lib/logger';
import {
  SPEECH_DEFAULTS,
  LANG_TO_SPEECH_TAG,
  normalizeLangTag,
  pickBestVoice,
  voiceMatchesL2,
  type VoiceCandidate,
} from '@langplayer/shared';

/**
 * TTS via expo-speech.
 *
 * Speech settings (voiceURI, rate) are read per-L2 from the unified
 * settings_v2 store (`l2[code].speech`) — the same values the Settings →
 * Speech page writes via `updateL2` (ARCH-011, SPEC-015). The legacy
 * `zthSpeechSettings` SecureStore key is no longer read or written.
 *
 * Voice auto-selection is quality-ranked per platform — see ARCH-031 /
 * `pickBestVoice` in @langplayer/shared. When no installed voice matches the
 * L2, speak() does nothing beyond a warning: the OS default voice would read
 * e.g. Japanese text with English phonetics.
 */
export function useSpeech(languageCode?: string,continuousReading=false) {
  const { getL2, loaded } = useSettingsContext();
  const { l2Lang } = useLanguage();
  const { user } = useAuth();
  const owner = user?.id;
  const offline = useEffectiveOffline();
  const wasOffline=useRef(offline);
  useEffect(()=>{
    if(offline)stopGiggyReaderSpeech();
    else if(wasOffline.current)clearReaderCloudCooldown();
    wasOffline.current=offline;
  },[offline]);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const l2Settings = loaded ? getL2(languageCode ?? l2Lang.code) : null;
  const speech = l2Settings?.speech ?? SPEECH_DEFAULTS;
  const voiceURI = speech.voiceURI;
  const rate = speech.rate ?? SPEECH_DEFAULTS.rate;

  // The installed-voice list is enumerated once per app session by
  // `getInstalledVoices()` and shared by every hook instance (ARCH-031).
  // expo-speech enumerates voices on BOTH iOS and Android (the Android module
  // maps native quality > QUALITY_NORMAL to "Enhanced"); on web it throws,
  // which the loader tolerates.
  const voicesRef = useRef<VoiceCandidate[]>([]);
  useEffect(() => {
    let cancelled = false;
    getInstalledVoices().then((voices) => {
      if (!cancelled) voicesRef.current = voices;
    });
    return () => {
      cancelled = true;
    };
  }, []);

  /** Speak text in the given language, using the saved voice + rate. */
  const speak = useCallback((text: string, langCode: string, fallbackRate?: number, callbacks?: ReaderSpeechCallbacks) => {
    const reader=continuousReading&&!!callbacks;
    stopSpeech(reader);
    const useCloud = callbacks && owner && !offline && !isOfflineModeEnabled() && giggyReaderPilot(langCode) && eligibleGiggyText(text) && readerCanAttemptCloud(owner, langCode);
    let started = false;
    const options: Speech.SpeechOptions = {
      // Prefer the L2's canonical BCP 47 tag as the base locale (e.g. yue →
      // zh-HK); a picked voice below overrides it on both platforms.
      language: LANG_TO_SPEECH_TAG[langCode.toLowerCase()] ?? normalizeLangTag(langCode),
      rate: rate || fallbackRate || 1.0,
      onStart: () => {
        started = true;
        speechLogger.log('started l2=%s', langCode);
        setIsSpeaking(true);
      },
      onDone: () => { started = false; setIsSpeaking(false); callbacks?.onDone(); },
      onStopped: () => { started = false; setIsSpeaking(false); callbacks?.onInterrupted(); },
      ...(callbacks?.onBoundary ? { onBoundary: (event: { charIndex: number }) => callbacks.onBoundary?.(event.charIndex) } : {}),
      onError: (error) => {
        started = false;
        speechLogger.log('playback failed l2=%s', langCode, error);
        setIsSpeaking(false);
        callbacks?.onInterrupted();
      },
    };

    const launch = () => {
      void playSpeech(text, options,reader).catch(() => callbacks?.onInterrupted());
      if (!callbacks) return;
      const session = captureReaderSpeechSession(() => started, callbacks.onInterrupted,reader);
      return {
        pause: () => {
          const paused = session.pause();
          if (paused) setIsSpeaking(false);
          return paused;
        },
        resume: () => {
          const resumed = session.resume();
          if (resumed) setIsSpeaking(true);
          return resumed;
        },
        cancel: () => { session.cancel(); setIsSpeaking(false); },
      };
    };

    const nativeFallback = () => {
      const candidates = voicesRef.current;
      if (candidates.length === 0) {
        // Enumeration hasn't completed (or failed) — let the OS pick by language.
        speechLogger.log('voice list unavailable — OS default for l2=%s', langCode);
        return launch();
      }

      const best = pickBestVoice(candidates, langCode, voiceURI);
      if (!best) {
        logwarn('[LP Mobile] no installed voice matches L2 "' + langCode + '" — not speaking (' + candidates.length + ' voices installed)');
        speechLogger.log(
          'no match for l2=%s — installed langs: %o',
          langCode,
          [...new Set(candidates.map((v) => normalizeLangTag(v.lang)))].slice(0, 30),
        );
        callbacks?.onInterrupted();
        return;
      }

      options.voice = best.identifier;
      speechLogger.log(
        'l2=%s → "%s" (%s) quality=%s | %d candidates, chosen score-ranked (ARCH-031)',
        langCode, best.name, best.lang, best.quality ?? 'n/a', candidates.length,
      );

      return launch();
    };
    if (callbacks && owner && useCloud) {
      setIsSpeaking(true);
      return startGiggyReaderSpeech(owner, langCode, text, getReaderVoice(owner,langCode), rate ?? fallbackRate ?? 1, callbacks, setIsSpeaking, nativeFallback,reader);
    }
    return nativeFallback();
  }, [voiceURI, rate, owner, offline,continuousReading]);

  const stop = useCallback(() => {
    stopSpeech(continuousReading);
    setIsSpeaking(false);
  }, [continuousReading]);

  return { speak, stop, isSpeaking, settings: { voiceURI, rate } };
}
