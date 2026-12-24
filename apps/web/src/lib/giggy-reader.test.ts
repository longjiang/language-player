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

  it('keeps short, oversized and unsupported inputs off the paid path', () => {
    expect(eligibleGiggySentence('Hola amigo')).toBe(false);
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
    expect(result).toEqual({ voices: [VOICE], nextOffset: 30 });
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

});
