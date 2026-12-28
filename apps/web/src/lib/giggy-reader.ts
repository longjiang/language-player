'use client';

import { blockedReaderVoice, READER_SPEECH_LOOKAHEAD, ReaderSpeechRequestError, readerSpeechRequestError, type ReaderSpeechCallbacks, type ReaderSpeechSession } from '@langplayer/utils';
import { GIGGY_READER_PREVIEWS, isGiggyPilotLanguage, type GiggyPilotLanguage } from '@langplayer/shared';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { getAuthTokens } from '@/lib/auth-tokens';
import { PYTHON_API_URL } from '@/lib/api-url';

export interface GiggyReaderVoice {
  id: string;
  name: string;
  accent: string;
  gender: string;
  useCase: string;
  energy?: string;
  ticket: string;
  recommended?: boolean;
}
export { GIGGY_READER_PREVIEWS, type GiggyPilotLanguage };
const supportedLanguage = isGiggyPilotLanguage;
let settingsOwner: string | null | undefined;
let readerPreferences: Record<string, string | null> = {};
const storageKey = (language: GiggyPilotLanguage) => settingsOwner === undefined
  ? `lp:experimental:reader-giggy-${language}`
  : `lp:reader-giggy-v2:${settingsOwner ?? 'anonymous'}:${language}`;
const preference = (language: string): string | null | undefined => readerPreferences[language];
export const GIGGY_VOICE_CHANGE = 'lp:reader-voice-change';
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** A release may only send enhanced text to the canonical HTTPS backend. */
export function isProductionReaderApi(url: string): boolean {
  return /^https:\/\/pythonvps\.zerotohero\.ca\/?$/.test(url);
}
export function giggyReaderPilot(language: string | undefined): language is GiggyPilotLanguage {
  return supportedLanguage(language) && (process.env.NODE_ENV === 'development' || isProductionReaderApi(PYTHON_API_URL));
}

export function validGiggyVoice(value: unknown): value is GiggyReaderVoice {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<GiggyReaderVoice>;
  return typeof v.id === 'string' && UUID.test(v.id) && !blockedReaderVoice(v.id,typeof v.name==='string'?v.name:undefined)
    && typeof v.name === 'string' && typeof v.accent === 'string'
    && typeof v.gender === 'string' && typeof v.useCase === 'string'
    && typeof v.ticket === 'string' && /^[a-f0-9]{64}$/.test(v.ticket);
}

export type GiggyReaderSelection = GiggyReaderVoice | null | undefined;
const fallbackSelection = new Map<string, GiggyReaderSelection>();
const cooldowns = new Map<string, number>(); // catalog/default failures
const playbackCooldowns = new Map<string, number>();
const playbackLimits = new Set<string>();
const playbackLimitErrors = new Map<string, ReaderSpeechRequestError>(); // paid generation/audio-start failures
const playbackRecovery = new Map<string, ReturnType<typeof setTimeout>>();
const availabilityVersions = new Map<string, number>();
let ownerEpoch = 0;
const notifyVoiceChange = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event(GIGGY_VOICE_CHANGE)); };
/** Called by SettingsProvider after account settings hydration, not by playback. */
export function applyGiggyReaderSettings(owner: string | null, preferences: Record<string, string | null>) {
  const changed = owner !== settingsOwner;
  const languages = new Set([...Object.keys(readerPreferences), ...Object.keys(preferences), ...availabilityVersions.keys(), ...cooldowns.keys(), ...playbackCooldowns.keys()]);
  if (!changed && [...languages].every(language => preference(language) === preferences[language])) return;
  if (changed) { fallbackSelection.clear(); ownerEpoch++; }
  for (const language of languages) {
    if (changed || preference(language) !== preferences[language]) {
      cooldowns.delete(language);
      clearGiggyReaderPlaybackCooldown(language);
      availabilityVersions.set(language, (availabilityVersions.get(language) ?? 0) + 1);
    }
  }
  settingsOwner = owner;
  readerPreferences = {...preferences};
  notifyVoiceChange();
}
export function activateGiggyReaderOwner(owner: string | null): boolean {
  if (settingsOwner === owner) return false;
  applyGiggyReaderSettings(owner, {});
  return true;
}
export function chooseGiggyReaderVoice(voice: GiggyReaderVoice | null, language: string) {
  if (settingsOwner) readerPreferences = {...readerPreferences, [language]: voice?.id ?? null};
  selectGiggyReaderVoice(voice, language);
}
export const giggyReaderAvailabilityVersion = (language: string) => ownerEpoch + (availabilityVersions.get(language) ?? 0);
export const giggyReaderUnavailable = (language: string) => cooldowns.has(language);
export const giggyReaderRetryDelay = (language: string) => Math.max(0, (cooldowns.get(language) ?? 0) - Date.now());
export function markGiggyReaderAvailable(language: string, version = giggyReaderAvailabilityVersion(language)): boolean {
  if (version !== giggyReaderAvailabilityVersion(language)) return false;
  if (cooldowns.delete(language)) {
    availabilityVersions.set(language, version + 1);
    notifyVoiceChange();
  }
  return true;
}
export function getEffectiveGiggyReaderVoice(language: string): GiggyReaderVoice | null {
  return giggyReaderOnline() && !giggyReaderUnavailable(language) && (!giggyReaderPlaybackUnavailable(language) || giggyReaderGenerationLimited(language)) ? getGiggyReaderVoice(language) : null;
}

/** Undefined = first use; null = explicit, sticky system voice. */
export function getGiggyReaderSelection(language: string = 'es'): GiggyReaderSelection {
  if (!supportedLanguage(language) || settingsOwner === null) return null;
  const desired = preference(language);
  if (desired === null) return null;
  const matches = (value: unknown): GiggyReaderSelection => value === null && desired === undefined ? null : validGiggyVoice(value) && (desired === undefined || value.id === desired) ? value : undefined;
  try {
    const raw = window.sessionStorage.getItem(storageKey(language));
    if (raw === null) return undefined;
    const value: unknown = JSON.parse(raw);
    return matches(value);
  } catch { return matches(fallbackSelection.get(language)); }
}

export function getGiggyReaderVoice(language: string = 'es'): GiggyReaderVoice | null {
  return getGiggyReaderSelection(language) ?? null;
}

export function selectGiggyReaderVoice(voice: GiggyReaderVoice | null, language: string = 'es', resetPlayback = true): void {
  const desired = preference(language);
  if (!supportedLanguage(language) || (voice && blockedReaderVoice(voice.id,voice.name)) || (desired !== undefined && desired !== (voice?.id ?? null))) return;
  markGiggyReaderAvailable(language);
  if (resetPlayback) clearGiggyReaderPlaybackCooldown(language);
  try {
    window.sessionStorage.setItem(storageKey(language), JSON.stringify(voice));
  } catch { fallbackSelection.set(language, voice); }
  notifyVoiceChange();
}

export function giggyReaderOnline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine !== false;
}
export function giggyReaderPlaybackUnavailable(language: string): boolean { return playbackCooldowns.has(language); }
export function giggyReaderPlaybackLimited(language: string): boolean { return playbackLimits.has(language); }
export function getGiggyReaderLimitError(language: string) { return playbackLimitErrors.get(language); }
/** Hard generation quotas do not block foreground cache-first requests. */
export function giggyReaderGenerationLimited(language: string): boolean {
  return playbackLimits.has(language) && !!playbackLimitErrors.get(language)?.generationLimited;
}
export function giggyReaderPlaybackCoolingDown(language: string): boolean {
  return !giggyReaderGenerationLimited(language) && (playbackCooldowns.get(language) ?? 0) > Date.now();
}
export function clearGiggyReaderPlaybackCooldown(language: string): void {
  const timer = playbackRecovery.get(language);
  if (timer !== undefined) clearTimeout(timer);
  playbackRecovery.delete(language);
  playbackLimits.delete(language); playbackLimitErrors.delete(language);
  if (playbackCooldowns.delete(language)) notifyVoiceChange();
}
export function markGiggyReaderPlaybackUnavailable(language: string, throttle = false, limited = false, error?: ReaderSpeechRequestError): void {
  // Do not disable or refetch a healthy catalog for a failed MP3.
  const prior = playbackRecovery.get(language);
  if (prior !== undefined) clearTimeout(prior);
  playbackCooldowns.set(language, throttle ? Date.now() + 60_000 : 0);
  if(limited) playbackLimits.add(language); else playbackLimits.delete(language);
  if (limited && error) playbackLimitErrors.set(language, error); else playbackLimitErrors.delete(language);
  if (throttle) playbackRecovery.set(language, setTimeout(() => { playbackRecovery.delete(language); notifyVoiceChange(); }, 60_000));
  notifyVoiceChange();
}
export function giggyReaderCoolingDown(language: string): boolean {
  return (cooldowns.get(language) ?? 0) > Date.now() || giggyReaderPlaybackCoolingDown(language);
}
export function markGiggyReaderUnavailable(language: string): void {
  // Failures should not trigger a paid retry for every following sentence.
  cooldowns.set(language, Date.now() + 60_000);
  availabilityVersions.set(language, (availabilityVersions.get(language) ?? 0) + 1);
  notifyVoiceChange();
}
if (typeof window !== 'undefined') window.addEventListener('online', () => {
  for (const language of cooldowns.keys()) cooldowns.set(language, 0);
  for (const language of playbackCooldowns.keys()) clearGiggyReaderPlaybackCooldown(language);
  notifyVoiceChange();
});

/** Resolve a signed recommended voice only on first use. Never overwrite a
 * user choice made while the lookup was in flight, including explicit System. */
export async function resolveGiggyReaderVoice(language: string, signal: AbortSignal): Promise<GiggyReaderVoice | null> {
  if (!supportedLanguage(language)) return null;
  const before = getGiggyReaderSelection(language);
  if (before !== undefined) return before;
  if (signal.aborted || !giggyReaderOnline() || giggyReaderCoolingDown(language)) return null;
  const version = giggyReaderAvailabilityVersion(language);
  const owner = settingsOwner, desired = preference(language);
  const params = new URLSearchParams({ l2: language, ...(desired ? {voiceId: desired} : {default: '1'}) });
  const response = await authenticatedFetch(`${PYTHON_API_URL}/reader-speech/voices?${params}`, { signal });
  if (!response.ok) throw new Error('Default voice unavailable');
  const body = await response.json();
  if (signal.aborted) throw new Error('Voice lookup cancelled');
  const current = getGiggyReaderSelection(language);
  if (owner !== settingsOwner || desired !== preference(language)) return current ?? null;
  if (current !== undefined) return current;
  const voice = Array.isArray(body.voices) ? body.voices.find((v: unknown) => validGiggyVoice(v) && (!desired || v.id === desired)) : undefined;
  if (!voice || version !== giggyReaderAvailabilityVersion(language)) throw new Error('Default voice unavailable');
  selectGiggyReaderVoice(voice, language);
  return voice;
}

export function eligibleGiggySentence(text: string): boolean {
  return Array.from(text).length <= 500 && /[\p{L}\p{N}]/u.test(text);
}

export type GiggyVoiceFilters = { accent: string; gender: string; useCase: string; energy: string };
export type GiggyVoiceFacets = { [K in keyof GiggyVoiceFilters]: string[] };

export async function listGiggyReaderVoices(query: string, offset: number, signal: AbortSignal, filters?: GiggyVoiceFilters, language: string = 'es') {
  if (!supportedLanguage(language)) throw new Error('Voice catalog unavailable');
  const params = new URLSearchParams({ l2: language, q: query, offset: String(offset) });
  if (filters) {
    params.set('browse', '1');
    for (const key of ['accent', 'gender', 'useCase', 'energy'] as const) if (filters[key]) params.set(key, filters[key]);
  }
  const response = await authenticatedFetch(`${PYTHON_API_URL}/reader-speech/voices?${params}`, { signal });
  if (!response.ok) throw new Error('Voice catalog unavailable');
  const body = await response.json();
  const facet = (key: keyof GiggyVoiceFilters): string[] =>
    Array.isArray(body.facets?.[key]) ? body.facets[key].filter((v: unknown) => typeof v === 'string' && v.length <= 80) : [];
  return {
    facets: { accent: facet('accent'), gender: facet('gender'), useCase: facet('useCase'), energy: ['low','medium','high'].filter(v => facet('energy').includes(v)) },
    voices: Array.isArray(body.voices) ? body.voices.filter(validGiggyVoice) as GiggyReaderVoice[] : [],
    nextOffset: Number.isInteger(body.nextOffset) && body.nextOffset > offset ? Number(body.nextOffset) : null,
  };
}

// Browser-only bounded LRU. Clear on any access-token change, including logout;
// the durable shared cache is server-side and only accessible after auth.
const recentAudio = new Map<string, Blob>();
const lookahead = new Map<string, Promise<Blob>>();
let recentToken: string | null = null;
const MAX_RECENT_BYTES = 8 * 1024 * 1024;
const MAX_RECENT_ENTRIES = 24;

function currentCacheToken() {
  const { accessToken, expiresAt } = getAuthTokens();
  const token = accessToken && (!expiresAt || expiresAt > Date.now()) ? accessToken : null;
  if (recentToken !== token) {
    recentAudio.clear();
    lookahead.clear();
    recentToken = token;
  }
  return token;
}

async function loadReaderAudio(text: string, voice: GiggyReaderVoice, signal: AbortSignal, language: string): Promise<Blob> {
  if (blockedReaderVoice(voice.id,voice.name)) throw new Error('Reader voice excluded');
  const token = currentCacheToken();
  const cacheKey = JSON.stringify([language, voice.id, voice.ticket, text]);
  const hit = token ? recentAudio.get(cacheKey) : undefined;
  if (hit) {
    recentAudio.delete(cacheKey);
    recentAudio.set(cacheKey, hit);
    return hit;
  }
  const prefetched = token ? lookahead.get(cacheKey) : undefined;
  if (prefetched) {
    try { return await prefetched; } catch (error) {
      // A slot rejection occurred before provider I/O; only foreground may try again.
      if (!(error instanceof ReaderSpeechRequestError && error.queueBusy) || signal.aborted) throw error;
    }
  }
  const response = await authenticatedFetch(`${PYTHON_API_URL}/reader-speech/synthesize`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ l2: language, text, voiceId: voice.id, ticket: voice.ticket }),
  });
  if (!response.ok) throw await readerSpeechRequestError(response);
  if (!response.headers.get('Content-Type')?.startsWith('audio/mpeg')) throw new Error('Unavailable');
  const blob = await response.blob();
  if (token && token === currentCacheToken() && !signal.aborted && blob.size <= MAX_RECENT_BYTES) {
    recentAudio.set(cacheKey, blob);
    let size = Array.from(recentAudio.values()).reduce((total, entry) => total + entry.size, 0);
    while (recentAudio.size > MAX_RECENT_ENTRIES || size > MAX_RECENT_BYTES) {
      const oldest = recentAudio.keys().next().value;
      if (oldest === undefined) break;
      size -= recentAudio.get(oldest)?.size ?? 0;
      recentAudio.delete(oldest);
    }
  }
  return blob;
}

/** Up to three ordered lookaheads; only one speculative request in flight.
 * Once submitted, let it finish into the cache: aborting the client request
 * cannot reliably refund it. The next sentence joins the exact same promise
 * if it is still loading. A stopped reader never schedules another request.
 */
function prefetchNextSentence(text: string | undefined, voice: GiggyReaderVoice, language: string) {
  if (!text || !eligibleGiggySentence(text) || !giggyReaderOnline() || !currentCacheToken()) return;
  const key = JSON.stringify([language, voice.id, voice.ticket, text]);
  if (recentAudio.has(key)) return;
  const existing = lookahead.get(key); if (existing) return existing;
  if (lookahead.size) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 50_000);
  const pending = loadReaderAudio(text, voice, controller.signal, language).finally(() => {
    clearTimeout(timer);
    if (lookahead.get(key) === pending) lookahead.delete(key);
  });
  lookahead.set(key, pending);
  void pending.catch(() => { /* No speculative retry or user-visible error. */ });
  return pending;
}

async function warmNextSentences(texts: readonly string[], voice: GiggyReaderVoice, language: string, active: () => boolean) {
  for (const text of texts.slice(0, READER_SPEECH_LOOKAHEAD)) {
    if (!active()) return;
    // If a prior utterance already submitted a speculative request, let it finish.
    const previous = lookahead.entries().next().value;
    if (previous) {
      try { await previous[1]; } catch (error) { if (error instanceof ReaderSpeechRequestError && error.throttle) return; }
      if (previous[0] === JSON.stringify([language,voice.id,voice.ticket,text])) continue;
    }
    if (!active() || giggyReaderGenerationLimited(language)) return;
    try { await prefetchNextSentence(text, voice, language); } catch (error) { if (error instanceof ReaderSpeechRequestError && error.throttle) return; }
  }
}

let authorizedReaderAudio: HTMLAudioElement | null = null;
let readerAudioOwner: symbol | null = null;
let primingReaderAudio = false;
let readerAudioPrimed = false;
const SILENT_READER_PRIMER = 'data:audio/wav;base64,UklGRsQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YaAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

/** WebKit grants audible playback per element. Act inside the explicit Play
 * gesture, before catalogue or MP3 awaits, and keep that element for the
 * next sentence. The primer is silence, not content, and never prefetches. */
export function prepareGiggyReaderAudio() {
  if (typeof navigator === 'undefined' || !navigator.userActivation?.isActive) return;
  if (!/AppleWebKit/.test(navigator.userAgent) ||
      (!/iPad|iPhone|iPod/.test(navigator.userAgent) && /Chrome|Chromium|Edg|OPR/.test(navigator.userAgent))) return;
  if (readerAudioOwner || primingReaderAudio || readerAudioPrimed) return;
  try {
    const audio = authorizedReaderAudio ??= new Audio();
    audio.src = SILENT_READER_PRIMER;
    primingReaderAudio = true;
    void audio.play().then(() => {readerAudioPrimed = true;}).catch(() => {readerAudioPrimed = false;}).finally(() => {primingReaderAudio = false;});
  } catch { primingReaderAudio = false; readerAudioPrimed = false; }
}
/** This session owns its network request, MP3 and playback. */
export function startGiggyReaderSpeech(
  text: string,
  voice: GiggyReaderVoice,
  rate: number,
  callbacks: ReaderSpeechCallbacks,
  current: () => boolean,
  speaking: (value: boolean) => void,
  language: string = 'es',
  onUnavailable?: () => void,
): ReaderSpeechSession {
  prepareGiggyReaderAudio();
  const owner = Symbol('reader utterance');
  const controller = new AbortController();
  const requestStart = performance.now();
  let audio: HTMLAudioElement | null = null;
  let objectUrl: string | null = null;
  let paused = false;
  let closed = false;
  let started = false;
  let playAttempt = 0;
  let startedAttempt = -1;
  let availabilityVersion = giggyReaderAvailabilityVersion(language);
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const clearDeadline = () => { if (timeout !== undefined) clearTimeout(timeout); timeout = undefined; };
  const armDeadline = (ms: number) => { clearDeadline(); timeout = setTimeout(() => finish(false, true), ms); };
  armDeadline(20_000);

  function finish(done: boolean, unavailable = false, throttle = false, limited = false, error?: ReaderSpeechRequestError) {
    if (closed) return;
    closed = true;
    playAttempt++;
    clearDeadline();
    controller.abort();
    if (audio && (audio !== authorizedReaderAudio || readerAudioOwner === owner)) {
      if (audio === authorizedReaderAudio) readerAudioOwner = null;
      audio.onplaying = null;
      audio.onended = null;
      audio.onerror = null;
      try { audio.pause(); audio.removeAttribute('src'); } catch { /* Browser already released audio. */ }
    }
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    speaking(false);
    callbacks.onLoading?.(false);
    if (unavailable && !paused && current() && availabilityVersion === giggyReaderAvailabilityVersion(language)) markGiggyReaderPlaybackUnavailable(language, throttle, limited, error);
    if (done && current()) callbacks.onDone();
    else if (unavailable && !started && !paused && current() && onUnavailable) {
      try { onUnavailable(); } catch { callbacks.onInterrupted(); }
    }
    else callbacks.onInterrupted();
  }

  function onPlaying() {
        if (closed || !current()) { finish(false); return; }
        if (paused) { audio?.pause(); return; }
        if (startedAttempt === playAttempt) return;
        startedAttempt = playAttempt;
        clearDeadline();
        started = true;
        if (!giggyReaderGenerationLimited(language) || (playbackCooldowns.get(language) ?? 0) <= Date.now()) clearGiggyReaderPlaybackCooldown(language);
        if (markGiggyReaderAvailable(language, availabilityVersion)) availabilityVersion = giggyReaderAvailabilityVersion(language);
        callbacks.onLoading?.(false);
        speaking(true);
        const attempt = playAttempt;
        void warmNextSentences(callbacks.nextTexts ?? [], voice, language, () => !closed && !paused && current() && attempt === playAttempt);
  }
  function play(resuming = false) {
    if (!audio || closed || paused || !current()) return;
    const attempt = ++playAttempt;
    // A downloaded MP3 is not proof that Safari has started playback.
    if (!started) armDeadline(resuming ? 20_000 : Math.max(0, 20_000 - (performance.now() - requestStart)));
    try {
      void audio.play().then(() => {
        if (!closed && !paused && attempt === playAttempt) onPlaying();
      }).catch(() => {
        if (!closed && !paused && attempt === playAttempt) finish(false, true);
      });
    } catch { finish(false, true); }
  }

  callbacks.onLoading?.(true);
  void (async () => {
    try {
      const blob = await loadReaderAudio(text, voice, controller.signal, language);
      if (closed || !current()) { finish(false); return; }
      clearDeadline();
      objectUrl = URL.createObjectURL(blob);
      if (authorizedReaderAudio) {
        audio = authorizedReaderAudio;
        readerAudioOwner = owner;
        audio.pause();
        audio.src = objectUrl;
      } else audio = new Audio(objectUrl);
      audio.playbackRate = Math.max(0.25, Math.min(2, rate));
      audio.onplaying = onPlaying;
      audio.onended = () => finish(started && !paused);
      audio.onerror = () => finish(false, true);
      play();
    } catch (error) {
      if (!closed) finish(false, true, error instanceof ReaderSpeechRequestError && error.throttle, error instanceof ReaderSpeechRequestError && error.usageLimited, error instanceof ReaderSpeechRequestError ? error : undefined);
    }
  })();

  return {
    pause() {
      if (closed || !current()) return false;
      paused = true;
      playAttempt++;
      if (audio) clearDeadline();
      audio?.pause();
      speaking(false);
      callbacks.onLoading?.(false);
      return true;
    },
    resume() {
      if (closed || !current() || !paused) return false;
      paused = false;
      if (!started) callbacks.onLoading?.(true);
      play(true);
      return true;
    },
    cancel() { finish(false); },
  };
}
