// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eligibleGiggySentence, getGiggyReaderVoice, selectGiggyReaderVoice, startGiggyReaderSpeech, listGiggyReaderVoices, type GiggyReaderVoice } from './giggy-reader';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { setAuthTokens } from '@/lib/auth-tokens';

vi.mock('@/lib/authenticated-fetch', () => ({ authenticatedFetch: vi.fn() }));
const fetchMock = vi.mocked(authenticatedFetch);
const VOICE: GiggyReaderVoice = { id: '07689490-9698-43dc-9861-39d077b2d7bd', name: 'Mateo', accent: 'Latin American', gender: 'male', useCase: 'narrator', ticket: 'a'.repeat(64) };
const SENTENCE = 'La biblioteca abre muy temprano todos los días.';

class FakeAudio {
  static created: FakeAudio[] = [];
  onplay: (() => void) | null = null;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  playbackRate = 1;
  play = vi.fn(async () => { this.onplay?.(); });
  pause = vi.fn();
  removeAttribute = vi.fn();
  constructor(public src: string) { FakeAudio.created.push(this); }
}
const settle = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };
const mp3 = () => ({ ok: true, headers: new Headers({ 'Content-Type': 'audio/mpeg' }), blob: async () => new Blob(['ID3']) } as Response);

describe('Giggy Spanish continuous-reader pilot', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    FakeAudio.created = [];
    vi.stubGlobal('Audio', FakeAudio);
    Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => 'blob:audio'), configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    window.sessionStorage.clear();
    setAuthTokens(null, null);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete (URL as unknown as Record<string, unknown>).createObjectURL;
    delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
  });

  it('supports short phrases and single words while excluding empty or oversized inputs', () => {
    expect(eligibleGiggySentence('Hola amigo')).toBe(true);
    expect(eligibleGiggySentence('¡Hola!')).toBe(true);
    expect(eligibleGiggySentence('2026')).toBe(true);
    expect(eligibleGiggySentence('  ')).toBe(false);
    expect(eligibleGiggySentence('...')).toBe(false);
    expect(eligibleGiggySentence('sí '.repeat(200))).toBe(false);
    expect(eligibleGiggySentence(SENTENCE)).toBe(true);
    expect(getGiggyReaderVoice()).toBeNull();
    selectGiggyReaderVoice(VOICE);
    expect(getGiggyReaderVoice()).toEqual(VOICE);
    selectGiggyReaderVoice(null);
    expect(getGiggyReaderVoice()).toBeNull();
  });

  it('sends a Spanish-only query and validates catalog records', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ voices: [VOICE, { id: 'invalid' }], nextOffset: 30 }) } as Response);
    const result = await listGiggyReaderVoices('narrator', 0, new AbortController().signal);
    expect(result).toEqual({ voices: [VOICE], nextOffset: 30, facets: { accent: [], gender: [], useCase: [] } });
    expect(fetchMock.mock.calls[0]![0]).toContain('l2=es&q=narrator&offset=0');
  });

  it('pauses during generation, resumes the same audio, and advances only once', async () => {
    let resolve!: (r: Response) => void;
    fetchMock.mockReturnValue(new Promise(r => { resolve = r; }));
    const callbacks = { onDone: vi.fn(), onInterrupted: vi.fn() };
    const speaking = vi.fn();
    const session = startGiggyReaderSpeech(SENTENCE, VOICE, 0.8, callbacks, () => true, speaking);
    expect(session.pause()).toBe(true);
    resolve(mp3());
    await settle();
    expect(FakeAudio.created[0]!.play).not.toHaveBeenCalled();
    expect(session.resume()).toBe(true);
    expect(FakeAudio.created[0]!.play).toHaveBeenCalledOnce();
    expect(FakeAudio.created[0]!.playbackRate).toBe(0.8);
    FakeAudio.created[0]!.onended?.();
    expect(callbacks.onDone).toHaveBeenCalledOnce();
    expect(callbacks.onInterrupted).not.toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:audio');
    session.cancel();
    expect(callbacks.onDone).toHaveBeenCalledOnce();
  });

  it('cancels pending audio and ignores late responses without advancing', async () => {
    let resolve!: (r: Response) => void;
    fetchMock.mockReturnValue(new Promise(r => { resolve = r; }));
    const callbacks = { onDone: vi.fn(), onInterrupted: vi.fn() };
    const session = startGiggyReaderSpeech(SENTENCE, VOICE, 1, callbacks, () => true, vi.fn());
    session.cancel();
    expect(fetchMock.mock.calls[0]![1]?.signal?.aborted).toBe(true);
    resolve(mp3());
    await settle();
    expect(FakeAudio.created).toHaveLength(0);
    expect(callbacks.onDone).not.toHaveBeenCalled();
    expect(callbacks.onInterrupted).toHaveBeenCalledOnce();
  });

  it('stops on provider failure without retry or advancing', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 402 } as Response);
    const callbacks = { onDone: vi.fn(), onInterrupted: vi.fn() };
    startGiggyReaderSpeech(SENTENCE, VOICE, 1, callbacks, () => true, vi.fn());
    await settle();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(callbacks.onDone).not.toHaveBeenCalled();
    expect(callbacks.onInterrupted).toHaveBeenCalledOnce();
  });

  it('replays the same sentence and voice from browser memory; account changes bypass it', async () => {
    setAuthTokens('test-owner-session-a', null);
    fetchMock.mockImplementation(async () => mp3());
    const first = startGiggyReaderSpeech(SENTENCE, VOICE, 1, { onDone: vi.fn(), onInterrupted: vi.fn() }, () => true, vi.fn());
    await settle();
    await settle();
    FakeAudio.created[0]!.onended?.();
    const next = startGiggyReaderSpeech(SENTENCE, VOICE, 0.75, { onDone: vi.fn(), onInterrupted: vi.fn() }, () => true, vi.fn());
    await settle();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(FakeAudio.created[1]!.playbackRate).toBe(0.75);
    next.cancel();
    setAuthTokens('test-owner-session-b', null);
    const other = startGiggyReaderSpeech(SENTENCE, VOICE, 1, { onDone: vi.fn(), onInterrupted: vi.fn() }, () => true, vi.fn());
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    first.cancel();
    other.cancel();
    setAuthTokens(null, null);
  });


  it('starts one lookahead after playback starts and joins it when advancing', async () => {
    setAuthTokens('lookahead-session', null);
    const nextText = '¡Hola!';
    let nextResolve!: (r: Response) => void;
    fetchMock.mockImplementation((_url, init) => {
      const body = JSON.parse(String(init?.body));
      return body.text === nextText ? new Promise<Response>(resolve => { nextResolve = resolve; }) : Promise.resolve(mp3());
    });
    const loading = vi.fn();
    const callbacks = { onDone: vi.fn(), onInterrupted: vi.fn(), onLoading: loading, nextText };
    const first = startGiggyReaderSpeech(SENTENCE, VOICE, 1, callbacks, () => true, vi.fn());
    expect(loading).toHaveBeenLastCalledWith(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await settle();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[1]![1]?.body)).text).toBe(nextText);
    expect(loading).toHaveBeenLastCalledWith(false);
    expect(first.pause()).toBe(true);
    expect(first.resume()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    FakeAudio.created[0]!.onended?.();
    const nextLoading = vi.fn();
    const second = startGiggyReaderSpeech(nextText, VOICE, 1, { onDone: vi.fn(), onInterrupted: vi.fn(), onLoading: nextLoading }, () => true, vi.fn());
    expect(nextLoading).toHaveBeenLastCalledWith(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    nextResolve(mp3());
    await settle();
    await settle();
    expect(FakeAudio.created).toHaveLength(2);
    expect(nextLoading).toHaveBeenLastCalledWith(false);
    second.cancel();
    first.cancel();
    setAuthTokens(null, null);
  });

  it('pause during generation clears loading and prevents lookahead until resume', async () => {
    setAuthTokens('pause-lookahead-session', null);
    let resolve!: (r: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise(r => { resolve = r; })).mockResolvedValue(mp3());
    const loading = vi.fn();
    const callbacks = { onDone: vi.fn(), onInterrupted: vi.fn(), onLoading: loading, nextText: 'La niña encontró un libro muy interesante.' };
    const session = startGiggyReaderSpeech(SENTENCE, VOICE, 1, callbacks, () => true, vi.fn());
    expect(loading).toHaveBeenLastCalledWith(true);
    expect(session.pause()).toBe(true);
    expect(loading).toHaveBeenLastCalledWith(false);
    resolve(mp3());
    await settle();
    await settle();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(FakeAudio.created[0]!.play).not.toHaveBeenCalled();
    session.resume();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(loading).toHaveBeenLastCalledWith(false);
    await settle();
    session.cancel();
    setAuthTokens(null, null);
  });

});
