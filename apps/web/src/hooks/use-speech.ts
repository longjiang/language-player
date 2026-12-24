'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReaderSpeechCallbacks, ReaderSpeechSession } from '@langplayer/utils';
import { useSettingsContext } from '@/providers/settings-provider';
import { useLanguage } from '@/providers/language-provider';
import { assetProxyUrl } from '@/lib/asset-proxy';
import { log } from '@/lib/logger';
import { speechLogger } from '@/lib/logger';
import { eligibleGiggySentence, prepareGiggyReaderAudio, getGiggyReaderSelection, getGiggyReaderVoice, giggyReaderPilot, giggyReaderOnline, giggyReaderCoolingDown, markGiggyReaderUnavailable, giggyReaderPlaybackUnavailable, markGiggyReaderPlaybackUnavailable, resolveGiggyReaderVoice, startGiggyReaderSpeech, type GiggyReaderVoice } from '@/lib/giggy-reader';
import { SPEECH_DEFAULTS, LANG_TO_SPEECH_TAG, pickBestVoice, type VoiceCandidate } from '@langplayer/shared';

/**
 * The Web Speech API exists only in a browser.
 *
 * Every entry point below is guarded by this, because the hook is reachable from
 * server-rendered trees — `TokenizedText` calls `useSpeech()` unconditionally, and
 * the textbook task view renders it on the server. An unguarded
 * `speechSynthesis.getVoices()` during SSR throws
 * `ReferenceError: speechSynthesis is not defined` and turns the whole page into a
 * 500, which is exactly what happened to `/[l1]/[l2]/tasks/[bookId]/[unitId]/[lessonId]/[taskId]`
 * on a hard load.
 */
export function speechSynthesisOrNull(): SpeechSynthesis | null {
  try {
    return typeof window === 'undefined' ? null : window.speechSynthesis ?? null;
  } catch {
    return null;
  }
}

// Privacy wrappers can throw inside getVoices() before returning any list.
// Don't cache a failure. A voiceschanged event or later tap may succeed.
function availableVoices(synth = speechSynthesisOrNull()): SpeechSynthesisVoice[] {
  try {
    return synth?.getVoices().filter(voice => voice && typeof voice.lang === 'string'
      && typeof voice.name === 'string' && typeof voice.voiceURI === 'string') ?? [];
  } catch {
    return [];
  }
}

/** Map a Web Speech API voice to the shared platform-agnostic candidate shape. */
function toCandidate(v: SpeechSynthesisVoice): VoiceCandidate & { source: SpeechSynthesisVoice } {
  return {
    identifier: v.voiceURI,
    name: v.name,
    lang: v.lang,
    localService: v.localService,
    isDefault: v.default,
    source: v,
  };
}

// The browser synthesizer is global, including separate hook instances.
let speechRequest = 0;
let speechActive = false;
let cloudReaderSpeech: ReaderSpeechSession | null = null;

function cancelCloudReaderSpeech() {
  const old = cloudReaderSpeech;
  cloudReaderSpeech = null;
  old?.cancel();
}

// Cancelling a paused global synthesizer does not necessarily clear its
// paused flag. A new pronunciation must never inherit the reader's pause.
function cancelSynth(synth: SpeechSynthesis | null) {
  synth?.cancel();
  if (synth?.paused) synth.resume();
}
const READER_RESTART_DELAY_MS = 120;

/**
 * TTS via the Web Speech API.
 *
 * Speech settings (voiceURI, rate) are read per-L2 from the unified
 * settings_v2 store (`l2[code].speech`) — the same values the Settings →
 * Speech page writes via `updateL2` (ARCH-011). The legacy
 * `zthSpeechSettings` localStorage key is no longer read or written.
 *
 * Voice auto-selection is quality-ranked per platform — see ARCH-031 /
 * `pickBestVoice` in @langplayer/shared. When no voice matches the L2,
 * speak() does nothing (beyond a warning): reading e.g. Japanese text with
 * an English voice produces gibberish.
 */
export function useSpeech(languageCode?: string) {
  const { getL2, loaded } = useSettingsContext();
  const { l2 } = useLanguage();
  const [isSpeaking, setIsSpeaking] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Re-render when voices arrive (first pickBestVoice call may see an empty list).
  // Server render: no speech API, so start from "not ready" and let the effect
  // fill it in on the client.
  const [voicesReady, setVoicesReady] = useState(false);
  useEffect(() => {
    const synth = speechSynthesisOrNull();
    if (!synth) return;
    if (availableVoices(synth).length > 0) {
      setVoicesReady(true);
      return;
    }
    const onVoicesChanged = () => setVoicesReady(true);
    synth.addEventListener('voiceschanged', onVoicesChanged);
    return () => synth.removeEventListener('voiceschanged', onVoicesChanged);
  }, []);

  const effectiveL2 = languageCode ?? l2?.code;
  const l2Settings = loaded && effectiveL2 ? getL2(effectiveL2) : null;
  const speech = l2Settings?.speech ?? SPEECH_DEFAULTS;
  const voiceURI = speech.voiceURI;
  const rate = speech.rate ?? SPEECH_DEFAULTS.rate;

  /** Speak text using Web Speech API in the given L2 language. */
  const speak = useCallback((text: string, l2Code: string, fallbackRate?: number, callbacks?: ReaderSpeechCallbacks, forceSystem = false): ReaderSpeechSession | void => {
    const synth = speechSynthesisOrNull();
    const request = ++speechRequest;
    const replacing = speechActive;
    speechActive = false;
    cancelCloudReaderSpeech();
    const startSystem = (systemCallbacks = callbacks): ReaderSpeechSession | void => {
      if (!synth) { systemCallbacks?.onInterrupted(); return; }
      if (!systemCallbacks || replacing) cancelSynth(synth);
      const allVoices = availableVoices(synth).filter(v => giggyReaderOnline() || v.localService !== false);
      const candidates = allVoices.map(toCandidate);
      const best = pickBestVoice(candidates, l2Code, voiceURI ?? undefined);
      if (!best) {
        log('[LP Web] no TTS voice matches L2 "' + l2Code + '" — not speaking (' + allVoices.length + ' voices installed)');
        speechLogger.log('no match for l2=%s — available langs: %o', l2Code, allVoices.map(v => v.lang));
        systemCallbacks?.onInterrupted();
        return;
      }

      const voice = best.source;
      speechLogger.log(
        'l2=%s → "%s" (%s) local=%s | %d candidates, chosen score-ranked (ARCH-031)',
        l2Code, voice.name, voice.lang, voice.localService, candidates.length,
      );

      systemCallbacks?.onLoading?.(true);
      let started = false;
      let paused = false;
      let startupTimer: ReturnType<typeof setTimeout> | undefined;
      const clearStartup = () => { if (startupTimer !== undefined) clearTimeout(startupTimer); startupTimer = undefined; };
      const launch = (attempt = 0) => {
        if (request !== speechRequest) { systemCallbacks?.onInterrupted(); return; }
        started = false;
        paused = false;
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.voice = voice;
        utterance.lang = voice.lang;
        utterance.rate = rate ?? fallbackRate ?? 1.0;
        utterance.volume = 1;
        let startedAt: number | null = null;
        let settled = false;
        speechActive = true;
        utterance.onstart = () => {
          if (request !== speechRequest || settled) return;
          clearStartup();
          started = true;
          startedAt = performance.now();
          setIsSpeaking(true);
          systemCallbacks?.onLoading?.(false);
          if (systemCallbacks) speechLogger.log('reader start request=%s attempt=%s chars=%s', request, attempt, text.length);
        };
        const finish = (failed: boolean, timedOut = false) => {
          if (settled) return;
          settled = true;
          clearStartup();
          if (request !== speechRequest) { systemCallbacks?.onInterrupted(); return; }
          speechActive = false;
          started = false;
          paused = false;
          setIsSpeaking(false);
          const elapsed = startedAt === null ? 0 : performance.now() - startedAt;
          // iOS Safari can deliver an immediate end for a replacement utterance
          // while the previous native cancellation is still settling. It has
          // not spoken the text, so advancing would silently skip paragraphs.
          const premature = systemCallbacks && (startedAt === null || (text.trim().length >= 8 && elapsed < 100));
          if (systemCallbacks) speechLogger.log('reader end request=%s attempt=%s elapsedMs=%s failed=%s premature=%s', request, attempt, Math.round(elapsed), failed, !!premature);
          if (timedOut) {
            cancelSynth(synth);
            systemCallbacks?.onLoading?.(false);
            systemCallbacks?.onInterrupted();
          } else if (premature && attempt === 0) {
            cancelSynth(synth);
            setTimeout(() => launch(1), READER_RESTART_DELAY_MS);
          } else if (failed || premature) {
            systemCallbacks?.onLoading?.(false);
            systemCallbacks?.onInterrupted();
          } else {
            systemCallbacks?.onDone();
          }
        };
        utterance.onboundary = (event) => {
          if (request === speechRequest && !settled && event.name === 'word') systemCallbacks?.onBoundary?.(event.charIndex);
        };
        utterance.onend = () => finish(false);
        utterance.onerror = () => finish(true);
        // Safari can fail to emit either start or end after asynchronous fallback.
        if (systemCallbacks) startupTimer = setTimeout(() => finish(true, true), 5_000);
        try { synth.speak(utterance); } catch { finish(true, true); }
      };
      // A completed utterance needs no cancel; a manual skip must allow
      // Safari's asynchronous native cancel to finish before enqueueing next.
      if (systemCallbacks && replacing) setTimeout(() => launch(), READER_RESTART_DELAY_MS);
      else launch();
      if (systemCallbacks) return {
        pause: () => {
          if (request !== speechRequest || !speechActive || !started) return false;
          try {
            synth.pause();
            if (!synth.paused) return false;
            paused = true;
            setIsSpeaking(false);
            return true;
          } catch { return false; }
        },
        resume: () => {
          if (request !== speechRequest || !speechActive || !paused || !synth.paused) return false;
          try {
            synth.resume();
            paused = false;
            setIsSpeaking(true);
            return true;
          } catch { return false; }
        },
        cancel: () => {
          if (request !== speechRequest) return;
          speechRequest++;
          clearStartup();
          speechActive = false;
          cancelSynth(synth);
          setIsSpeaking(false);
        },
      };
    };
    // Only continuous-reader calls use enhanced voices. Offline, explicit
    // System, non-pilot languages and word pronunciation go straight to OS.
    if (forceSystem || !callbacks || !giggyReaderPilot(l2Code) || !eligibleGiggySentence(text)
        || !giggyReaderOnline() || giggyReaderCoolingDown(l2Code)) return startSystem();
    let selected: GiggyReaderVoice | null | undefined = getGiggyReaderVoice(l2Code) ?? getGiggyReaderSelection(l2Code);
    if (selected === null) return startSystem();

    prepareGiggyReaderAudio();
    cancelSynth(synth);
    speechActive = true;
    setIsSpeaking(true);
    let child: ReaderSpeechSession | void;
    let closed = false;
    let paused = false;
    const controller = new AbortController();
    let lookupTimer: ReturnType<typeof setTimeout> | undefined;
    const current = () => !closed && request === speechRequest;
    const clearLookup = () => { if (lookupTimer !== undefined) clearTimeout(lookupTimer); };
    const finish = (done: boolean) => {
      if (closed) return;
      closed = true;
      clearLookup();
      controller.abort();
      if (request === speechRequest) {
        speechActive = false;
        cloudReaderSpeech = null;
        setIsSpeaking(false);
        callbacks.onLoading?.(false);
      }
      if (done) callbacks.onDone(); else callbacks.onInterrupted();
    };
    const forwarded: ReaderSpeechCallbacks = {
      onDone: () => finish(true), onInterrupted: () => finish(false),
      onLoading: callbacks.onLoading, nextTexts: callbacks.nextTexts, onBoundary: callbacks.onBoundary,
    };
    const systemFallback = () => {
      if (!current() || paused) return;
      callbacks.onLoading?.(false);
      child = startSystem(forwarded);
    };
    const launchSelected = () => {
      if (!current() || paused || selected === undefined) return;
      if (selected === null || !giggyReaderOnline() || giggyReaderCoolingDown(l2Code)) {
        systemFallback();
        return;
      }
      child = startGiggyReaderSpeech(
        text, selected, rate ?? fallbackRate ?? 1, forwarded, current,
        value => { if (current()) setIsSpeaking(value); }, l2Code,
        () => {
          if (!current()) return;
          // Do not retry paid work for each next sentence after a failure.
          if (!giggyReaderPlaybackUnavailable(l2Code)) markGiggyReaderPlaybackUnavailable(l2Code);
          systemFallback();
        },
      );
    };
    const owned: ReaderSpeechSession = {
      pause() {
        if (!current()) return false;
        if (child) return child.pause();
        if (paused) return false;
        paused = true;
        callbacks.onLoading?.(false);
        setIsSpeaking(false);
        return true;
      },
      resume() {
        if (!current()) return false;
        if (child) return child.resume();
        if (!paused) return false;
        paused = false;
        setIsSpeaking(true);
        callbacks.onLoading?.(true);
        launchSelected();
        return true;
      },
      cancel() {
        if (closed) return;
        // The owned delegate may synchronously report interruption on cancel.
        // Settle once, then cancel it; old requests cannot clear the newer one.
        finish(false);
        child?.cancel();
      },
    };
    cloudReaderSpeech = owned;
    if (selected !== undefined) launchSelected();
    else {
      callbacks.onLoading?.(true);
      lookupTimer = setTimeout(() => {
        if (!current()) return;
        controller.abort();
        markGiggyReaderUnavailable(l2Code);
        selected = null;
        launchSelected();
      }, 10_000);
      void resolveGiggyReaderVoice(l2Code, controller.signal).then(voice => {
        if (!current() || controller.signal.aborted) return;
        clearLookup();
        selected = voice;
        launchSelected();
      }).catch(() => {
        if (!current() || controller.signal.aborted) return;
        clearLookup();
        markGiggyReaderUnavailable(l2Code);
        selected = null;
        launchSelected();
      });
    }
    return owned;
    // voicesReady is only here to re-create `speak` once the voice list
    // arrives, so pickBestVoice can see it.
  }, [voiceURI, rate, voicesReady]);

  /** Play an audio file (e.g., Wiktionary OGG/MP3). */
  const playAudio = useCallback((url: string) => {
    speechRequest++;
    speechActive = false;
    cancelCloudReaderSpeech();
    cancelSynth(speechSynthesisOrNull());
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const audio = new Audio(url);
    audioRef.current = audio;
    audio.onplay = () => setIsSpeaking(true);
    audio.onended = () => setIsSpeaking(false);
    audio.onerror = () => setIsSpeaking(false);
    audio.play();
  }, []);

  /** Stop any ongoing speech/audio. */
  const stop = useCallback(() => {
    speechRequest++;
    speechActive = false;
    cancelCloudReaderSpeech();
    cancelSynth(speechSynthesisOrNull());
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setIsSpeaking(false);
  }, []);

  /** Get available voices for a language. */
  const getVoicesForLang = useCallback((langCode: string): SpeechSynthesisVoice[] => {
    const prefix = `${langCode}-`;
    return availableVoices().filter(v => v.lang.startsWith(prefix));
  }, []);

  /** Get all available voices. */
  const getAllVoices = useCallback((): SpeechSynthesisVoice[] => {
    return availableVoices();
  }, []);

  /**
   * Build a Wiktionary Commons audio URL from a filename.
   *
   * Same-origin via `/api/asset-proxy`: Wikimedia's projects have been blocked
   * in mainland China since 2019, so the audio has to be fetched server-side
   * (ADR-0046). The proxy follows the `Special:FilePath` redirect.
   *
   * The filename is in the *path*, not a query string: Netlify keys the proxy's
   * cached response on the path alone, so the old `?u=` form returned one file
   * for every word. See `lib/asset-proxy.ts` for the measurements.
   */
  const wiktionaryAudioUrl = useCallback((filename: string): string => {
    const upstream = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(filename)}`;
    return assetProxyUrl(upstream);
  }, []);

  return {
    speak,
    playAudio,
    stop,
    isSpeaking,
    getVoicesForLang,
    getAllVoices,
    voiceURI,
    rate,
    wiktionaryAudioUrl,
  };
}

// Re-exported for convenience so the voice picker can reuse the shared tag map.
export { LANG_TO_SPEECH_TAG };
