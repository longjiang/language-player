'use client';

import type { ReaderSpeechCallbacks, ReaderSpeechSession } from '@langplayer/utils';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { getAuthTokens } from '@/lib/auth-tokens';
import { PYTHON_API_URL } from '@/lib/api-url';

export interface GiggyReaderVoice {
  id: string;
  name: string;
  accent: string;
  gender: string;
  useCase: string;
  ticket: string;
  recommended?: boolean;
}
export const GIGGY_READER_PREVIEWS = {
  es: 'La biblioteca del barrio abre temprano todos los días.',
  en: 'The neighborhood library opens early every day.',
  zh: '社区图书馆每天都很早开门。',
  ja: '近所の図書館は毎日早く開きます。',
} as const;
export type GiggyPilotLanguage = keyof typeof GIGGY_READER_PREVIEWS;
function supportedLanguage(language: string | undefined): language is GiggyPilotLanguage {
  return !!language && Object.prototype.hasOwnProperty.call(GIGGY_READER_PREVIEWS, language);
}
const storageKey = (language: GiggyPilotLanguage) => `lp:experimental:reader-giggy-${language}`;
export const GIGGY_VOICE_CHANGE = 'lp:reader-voice-change';
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function giggyReaderPilot(language: string | undefined): language is GiggyPilotLanguage {
  return process.env.NODE_ENV === 'development' && supportedLanguage(language);
}

export function validGiggyVoice(value: unknown): value is GiggyReaderVoice {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<GiggyReaderVoice>;
  return typeof v.id === 'string' && UUID.test(v.id)
    && typeof v.name === 'string' && typeof v.accent === 'string'
    && typeof v.gender === 'string' && typeof v.useCase === 'string'
    && typeof v.ticket === 'string' && /^[a-f0-9]{64}$/.test(v.ticket);
}

export function getGiggyReaderVoice(language: string = 'es'): GiggyReaderVoice | null {
  if (!supportedLanguage(language)) return null;
  try {
    const raw = window.sessionStorage.getItem(storageKey(language));
    const value: unknown = raw ? JSON.parse(raw) : null;
    return validGiggyVoice(value) ? value : null;
  } catch { return null; }
}

export function selectGiggyReaderVoice(voice: GiggyReaderVoice | null, language: string = 'es'): void {
  if (!supportedLanguage(language)) return;
  try {
    if (voice) window.sessionStorage.setItem(storageKey(language), JSON.stringify(voice));
    else window.sessionStorage.removeItem(storageKey(language));
    window.dispatchEvent(new Event(GIGGY_VOICE_CHANGE));
  } catch { /* System speech remains available if storage is blocked. */ }
}

export function eligibleGiggySentence(text: string): boolean {
  return Array.from(text).length <= 500 && /[\p{L}\p{N}]/u.test(text);
}

export type GiggyVoiceFilters = { accent: string; gender: string; useCase: string };
export type GiggyVoiceFacets = { [K in keyof GiggyVoiceFilters]: string[] };

export async function listGiggyReaderVoices(query: string, offset: number, signal: AbortSignal, filters?: GiggyVoiceFilters, language: string = 'es') {
  if (!supportedLanguage(language)) throw new Error('Voice catalog unavailable');
  const params = new URLSearchParams({ l2: language, q: query, offset: String(offset) });
  if (filters) {
    params.set('browse', '1');
    for (const key of ['accent', 'gender', 'useCase'] as const) if (filters[key]) params.set(key, filters[key]);
  }
  const response = await authenticatedFetch(`${PYTHON_API_URL}/reader-speech/voices?${params}`, { signal });
  if (!response.ok) throw new Error('Voice catalog unavailable');
  const body = await response.json();
  const facet = (key: keyof GiggyVoiceFilters): string[] =>
    Array.isArray(body.facets?.[key]) ? body.facets[key].filter((v: unknown) => typeof v === 'string' && v.length <= 80) : [];
  return {
    facets: { accent: facet('accent'), gender: facet('gender'), useCase: facet('useCase') },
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
  const token = currentCacheToken();
  const cacheKey = JSON.stringify([language, voice.id, voice.ticket, text]);
  const hit = token ? recentAudio.get(cacheKey) : undefined;
  if (hit) {
    recentAudio.delete(cacheKey);
    recentAudio.set(cacheKey, hit);
    return hit;
  }
  const prefetched = token ? lookahead.get(cacheKey) : undefined;
  if (prefetched) return prefetched;
  const response = await authenticatedFetch(`${PYTHON_API_URL}/reader-speech/synthesize`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ l2: language, text, voiceId: voice.id, ticket: voice.ticket }),
  });
  if (!response.ok || !response.headers.get('Content-Type')?.startsWith('audio/mpeg')) throw new Error('Unavailable');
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

/** One paid lookahead at a time, started only after real playback begins.
 * Once submitted, let it finish into the cache: aborting the client request
 * cannot reliably refund it. The next sentence joins the exact same promise
 * if it is still loading. A stopped reader never schedules another request.
 */
function prefetchNextSentence(text: string | undefined, voice: GiggyReaderVoice, language: string) {
  if (!text || !eligibleGiggySentence(text) || !currentCacheToken()) return;
  const key = JSON.stringify([language, voice.id, voice.ticket, text]);
  if (recentAudio.has(key) || lookahead.has(key) || lookahead.size > 0) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 50_000);
  const pending = loadReaderAudio(text, voice, controller.signal, language);
  lookahead.set(key, pending);
  void pending.catch(() => { /* No speculative retry or user-visible error. */ }).finally(() => {
    clearTimeout(timer);
    if (lookahead.get(key) === pending) lookahead.delete(key);
  });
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
): ReaderSpeechSession {
  const controller = new AbortController();
  let audio: HTMLAudioElement | null = null;
  let objectUrl: string | null = null;
  let paused = false;
  let closed = false;
  let started = false;
  let prefetched = false;
  let playAttempt = 0;
  const timeout = setTimeout(() => finish(false), 50_000);

  function finish(done: boolean) {
    if (closed) return;
    closed = true;
    playAttempt++;
    clearTimeout(timeout);
    controller.abort();
    if (audio) {
      audio.onplay = null;
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute('src');
    }
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    speaking(false);
    callbacks.onLoading?.(false);
    if (done && current()) callbacks.onDone();
    else callbacks.onInterrupted();
  }

  function play() {
    if (!audio || closed || paused || !current()) return;
    const attempt = ++playAttempt;
    void audio.play().catch(() => {
      if (!closed && !paused && attempt === playAttempt) finish(false);
    });
  }

  callbacks.onLoading?.(true);
  void (async () => {
    try {
      const blob = await loadReaderAudio(text, voice, controller.signal, language);
      if (closed || !current()) { finish(false); return; }
      clearTimeout(timeout);
      objectUrl = URL.createObjectURL(blob);
      audio = new Audio(objectUrl);
      audio.playbackRate = Math.max(0.25, Math.min(2, rate));
      audio.onplay = () => {
        if (closed || !current()) { finish(false); return; }
        if (paused) { audio?.pause(); return; }
        started = true;
        callbacks.onLoading?.(false);
        speaking(true);
        if (!prefetched) {
          prefetched = true;
          prefetchNextSentence(callbacks.nextText, voice, language);
        }
      };
      audio.onended = () => finish(started && !paused);
      audio.onerror = () => finish(false);
      play();
    } catch {
      if (!closed) finish(false);
    }
  })();

  return {
    pause() {
      if (closed || !current()) return false;
      paused = true;
      playAttempt++;
      audio?.pause();
      speaking(false);
      callbacks.onLoading?.(false);
      return true;
    },
    resume() {
      if (closed || !current() || !paused) return false;
      paused = false;
      if (!started) callbacks.onLoading?.(true);
      play();
      return true;
    },
    cancel() { finish(false); },
  };
}
