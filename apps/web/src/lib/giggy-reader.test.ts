// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eligibleGiggySentence, getGiggyReaderVoice, getGiggyReaderSelection, resolveGiggyReaderVoice, selectGiggyReaderVoice, startGiggyReaderSpeech, listGiggyReaderVoices, giggyReaderPilot, isProductionReaderApi, GIGGY_READER_PREVIEWS, type GiggyReaderVoice } from './giggy-reader';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { setAuthTokens } from '@/lib/auth-tokens';

vi.mock('@/lib/authenticated-fetch', () => ({ authenticatedFetch: vi.fn() }));
const fetchMock = vi.mocked(authenticatedFetch);
const VOICE: GiggyReaderVoice = { id: '07689490-9698-43dc-9861-39d077b2d7bd', name: 'Mateo', accent: 'Latin American', gender: 'male', useCase: 'narrator', ticket: 'a'.repeat(64) };
const SENTENCE = 'La biblioteca abre muy temprano todos los días.';

class FakeAudio {
  static created: FakeAudio[] = [];
  onplaying: (() => void) | null = null;
  static stall = false;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  playbackRate = 1;
  play = vi.fn(async () => { if (FakeAudio.stall) await new Promise<void>(() => {}); else this.onplaying?.(); });
  pause = vi.fn();
  removeAttribute = vi.fn();
  constructor(public src: string) { FakeAudio.created.push(this); }
}
const settle = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };
const mp3 = () => ({ ok: true, headers: new Headers({ 'Content-Type': 'audio/mpeg' }), blob: async () => new Blob(['ID3']) } as Response);

describe('Giggy continuous-reader pilot', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    FakeAudio.created = [];
    FakeAudio.stall = false;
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

  it('retains the selected voice after generation quota denial and attempts free cached sentences without prefetch', async () => {
    const g=await import('./giggy-reader');
    selectGiggyReaderVoice(VOICE,'es');
    setAuthTokens('quota-cached-session',null);
    const denied=()=>new Response(JSON.stringify({code:'reader_usage_limit',limit_reason:'account_24h'}),{status:429});
    const fallback=vi.fn();
    fetchMock.mockResolvedValueOnce(denied()).mockResolvedValueOnce(mp3()).mockResolvedValueOnce(denied());
    const callbacks={onDone:vi.fn(),onInterrupted:vi.fn(),nextTexts:['Never prefetch under quota.']};
    startGiggyReaderSpeech('Uncached sentence.',VOICE,1,callbacks,()=>true,vi.fn(),'es',fallback);
    await settle();await settle();await settle();
    expect(fallback).toHaveBeenCalledOnce();
    expect(g.giggyReaderGenerationLimited('es')).toBe(true);
    expect(g.giggyReaderCoolingDown('es')).toBe(false);
    expect(g.getEffectiveGiggyReaderVoice('es')).toEqual(VOICE);
    const cached=startGiggyReaderSpeech('Server cached sentence.',VOICE,1,callbacks,()=>true,vi.fn(),'es',fallback);
    await settle();await settle();await settle();
    expect(FakeAudio.created).toHaveLength(1);
    expect(FakeAudio.created[0]!.play).toHaveBeenCalled();
    expect(g.giggyReaderGenerationLimited('es')).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    cached.cancel();
    startGiggyReaderSpeech('Another uncached sentence.',VOICE,1,callbacks,()=>true,vi.fn(),'es',fallback);
    await settle();await settle();await settle();
    expect(fallback).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    g.clearGiggyReaderPlaybackCooldown('es');
  });

  it('times out a Safari audio play promise after the MP3 arrives, without invalidating the catalog', async () => {
    const giggy = await import('./giggy-reader');
    vi.useFakeTimers();
    try {
      selectGiggyReaderVoice(VOICE, 'es');
      fetchMock.mockResolvedValue(mp3()); FakeAudio.stall = true;
      const callbacks = { onDone: vi.fn(), onInterrupted: vi.fn(), onLoading: vi.fn() };
      const fallback = vi.fn();
      const session = startGiggyReaderSpeech(SENTENCE, VOICE, 1, callbacks, () => true, vi.fn(), 'es', fallback);
      await settle(); await settle();
      const late = FakeAudio.created[0]!.onplaying!;
      expect(callbacks.onLoading).toHaveBeenLastCalledWith(true);
      vi.advanceTimersByTime(20_000);
      expect(callbacks.onLoading).toHaveBeenLastCalledWith(false);
      expect(fallback).toHaveBeenCalledOnce();
      expect(callbacks.onDone).not.toHaveBeenCalled();
      expect(giggy.giggyReaderPlaybackUnavailable('es')).toBe(true);
      expect(giggy.giggyReaderPlaybackCoolingDown('es')).toBe(false);
      expect(giggy.giggyReaderUnavailable('es')).toBe(false);
      expect(getGiggyReaderVoice('es')).toEqual(VOICE);
      late(); session.cancel();
      expect(callbacks.onDone).not.toHaveBeenCalled(); expect(fallback).toHaveBeenCalledOnce();
      giggy.clearGiggyReaderPlaybackCooldown('es');
    } finally { vi.useRealTimers(); }
  });

  it('re-arms audio-start timeout when a downloaded clip is resumed', async () => {
    const giggy = await import('./giggy-reader');
    vi.useFakeTimers();
    try {
      fetchMock.mockResolvedValue(mp3()); FakeAudio.stall = true;
      const callbacks = { onDone: vi.fn(), onInterrupted: vi.fn(), onLoading: vi.fn() };
      const session = startGiggyReaderSpeech(SENTENCE, VOICE, 1, callbacks, () => true, vi.fn());
      session.pause(); await settle(); await settle();
      vi.advanceTimersByTime(60_000);
      expect(callbacks.onInterrupted).not.toHaveBeenCalled();
      expect(session.resume()).toBe(true); vi.advanceTimersByTime(20_000);
      expect(callbacks.onLoading).toHaveBeenLastCalledWith(false);
      expect(callbacks.onInterrupted).toHaveBeenCalledOnce();
      giggy.clearGiggyReaderPlaybackCooldown('es');
    } finally { vi.useRealTimers(); }
  });

  it('waits twenty seconds for a fresh cloud response before falling back', async () => {
    vi.useFakeTimers();
    try {
      fetchMock.mockImplementation(() => new Promise<Response>(() => {}));
      const fallback = vi.fn();
      const callbacks = { onDone: vi.fn(), onInterrupted: vi.fn(), onLoading: vi.fn() };
      const session = startGiggyReaderSpeech(SENTENCE, VOICE, 1, callbacks, () => true, vi.fn(), 'es', fallback);
      vi.advanceTimersByTime(19_999);
      expect(fallback).not.toHaveBeenCalled();
      expect(callbacks.onLoading).toHaveBeenLastCalledWith(true);
      vi.advanceTimersByTime(1);
      expect(fallback).toHaveBeenCalledOnce();
      expect(callbacks.onLoading).toHaveBeenLastCalledWith(false);
      session.cancel();
    } finally { vi.useRealTimers(); }
  });

  it('distinguishes a queue-busy response from a usage limit and preserves the selected voice',async()=>{
    const giggy = await import('./giggy-reader');
    selectGiggyReaderVoice(VOICE,'es');
    fetchMock.mockResolvedValueOnce({ok:false,status:429,json:async()=>({code:'reader_queue_busy'})} as Response);
    const callbacks={onDone:vi.fn(),onInterrupted:vi.fn()};
    startGiggyReaderSpeech(SENTENCE,VOICE,1,callbacks,()=>true,vi.fn(),'es',vi.fn());
    for(let i=0;i<5;i++)await settle();
    expect(giggy.giggyReaderPlaybackCoolingDown('es')).toBe(false);
    expect(giggy.giggyReaderPlaybackLimited('es')).toBe(false);
    fetchMock.mockResolvedValueOnce({ok:false,status:429,json:async()=>({code:'reader_usage_limit'})} as Response);
    startGiggyReaderSpeech('Otra frase.',VOICE,1,callbacks,()=>true,vi.fn(),'es',vi.fn());
    for(let i=0;i<5;i++)await settle();
    expect(giggy.giggyReaderPlaybackCoolingDown('es')).toBe(true);
    expect(giggy.giggyReaderPlaybackLimited('es')).toBe(true);
    expect(getGiggyReaderVoice('es')).toEqual(VOICE);
    giggy.clearGiggyReaderPlaybackCooldown('es');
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

  it('sends a Spanish query and validates catalog records', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ voices: [VOICE, { id: 'invalid' }], nextOffset: 30 }) } as Response);
    const result = await listGiggyReaderVoices('narrator', 0, new AbortController().signal);
    expect(result).toEqual({ voices: [VOICE], nextOffset: 30, facets: { accent: [], gender: [], useCase: [], energy: [] } });
    expect(fetchMock.mock.calls[0]![0]).toContain('l2=es&q=narrator&offset=0');
  });

  it('enables all verified development pilot languages', () => {
    vi.stubEnv('NODE_ENV','development');
    try {
      for (const lang of Object.keys(GIGGY_READER_PREVIEWS)) expect(giggyReaderPilot(lang)).toBe(true);
      expect(Object.keys(GIGGY_READER_PREVIEWS)).toHaveLength(90);
      for (const lang of ['ca','eu','gl','lv','ase','zh-HK',undefined]) expect(giggyReaderPilot(lang)).toBe(false);
      vi.stubEnv('NODE_ENV','production');
      for (const lang of ['es','en','zh','ja']) expect(giggyReaderPilot(lang)).toBe(false);
    } finally { vi.unstubAllEnvs(); }
  });

  it('permits only canonical production HTTPS backend for enhanced speech', () => {
    expect(isProductionReaderApi('https://pythonvps.zerotohero.ca')).toBe(true);
    expect(isProductionReaderApi('https://pythonvps.zerotohero.ca/')).toBe(true);
    for (const url of ['http://pythonvps.zerotohero.ca','https://pythonvps.zerotohero.ca.evil.test',
      'https://evil.test/pythonvps.zerotohero.ca','http://127.0.0.1:5001','https://pythonvps.zerotohero.ca@evil.test']) {
      expect(isProductionReaderApi(url)).toBe(false);
    }
  });

  it('keeps each language choice and catalog query separate', async () => {
    const mandarin = {...VOICE, name: 'Mandarin', ticket:'b'.repeat(64)};
    const japanese = {...VOICE, name: 'Japanese', ticket:'c'.repeat(64)};
    selectGiggyReaderVoice(VOICE);
    selectGiggyReaderVoice(mandarin,'zh');
    selectGiggyReaderVoice(japanese,'ja');
    expect(getGiggyReaderVoice('es')).toEqual(VOICE);
    expect(getGiggyReaderVoice('zh')).toEqual(mandarin);
    expect(getGiggyReaderVoice('ja')).toEqual(japanese);
    expect(getGiggyReaderVoice('en')).toBeNull();
    selectGiggyReaderVoice(null,'zh');
    expect(getGiggyReaderVoice('zh')).toBeNull();
    expect(getGiggyReaderVoice('ja')).toEqual(japanese);
    fetchMock.mockResolvedValue({ok:true,json:async()=>({voices:[japanese]})} as Response);
    await listGiggyReaderVoices('',0,new AbortController().signal,{accent:'Standard',gender:'',useCase:'',energy:''},'ja');
    expect(fetchMock.mock.calls[0]![0]).toContain('l2=ja&q=&offset=0&browse=1&accent=Standard');
  });

  it('uses exact fixed preview phrases and never reuses audio across languages', async () => {
    expect(GIGGY_READER_PREVIEWS.zh).toBe('社区图书馆每天都很早开门。');
    expect(GIGGY_READER_PREVIEWS.ja).toBe('近所の図書館は毎日早く開きます。');
    expect(GIGGY_READER_PREVIEWS.en).toBe('The neighborhood library opens early every day.');
    setAuthTokens('language-cache-owner', null);
    fetchMock.mockImplementation(async () => mp3());
    const callbacks = {onDone:vi.fn(),onInterrupted:vi.fn()};
    const first = startGiggyReaderSpeech('2026',VOICE,1,callbacks,()=>true,vi.fn(),'zh');
    await settle();
    FakeAudio.created[0]!.onended?.();
    const second = startGiggyReaderSpeech('2026',VOICE,1,callbacks,()=>true,vi.fn(),'ja');
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)).l2).toBe('zh');
    expect(JSON.parse(String(fetchMock.mock.calls[1]![1]?.body)).l2).toBe('ja');
    first.cancel(); second.cancel();
    setAuthTokens(null,null);
  });

  it('resolve default only on first use and preserve an explicit System choice', async () => {
    fetchMock.mockResolvedValue({ok:true,json:async()=>({voices:[VOICE]})} as Response);
    expect(getGiggyReaderSelection('en')).toBeUndefined();
    expect(await resolveGiggyReaderVoice('en',new AbortController().signal)).toEqual(VOICE);
    expect(fetchMock.mock.calls[0]![0]).toContain('l2=en&default=1');
    expect(getGiggyReaderSelection('en')).toEqual(VOICE);
    selectGiggyReaderVoice(null,'en');
    expect(getGiggyReaderSelection('en')).toBeNull();
    expect(await resolveGiggyReaderVoice('en',new AbortController().signal)).toBeNull();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(getGiggyReaderSelection('es')).toBeUndefined();
  });

  it('does not overwrite a voice or System selected during default lookup, or save after cancellation', async () => {
    let complete!: (r:Response)=>void;
    fetchMock.mockReturnValue(new Promise(resolve => { complete=resolve; }));
    const first = resolveGiggyReaderVoice('zh',new AbortController().signal);
    selectGiggyReaderVoice(null,'zh');
    complete({ok:true,json:async()=>({voices:[VOICE]})} as Response);
    expect(await first).toBeNull();
    expect(getGiggyReaderSelection('zh')).toBeNull();
    const secondController = new AbortController();
    const second = resolveGiggyReaderVoice('ja',secondController.signal);
    secondController.abort();
    complete({ok:true,json:async()=>({voices:[VOICE]})} as Response);
    await expect(second).rejects.toThrow('cancelled');
    expect(getGiggyReaderSelection('ja')).toBeUndefined();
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
    const giggy = await import('./giggy-reader');
    expect(giggy.giggyReaderPlaybackCoolingDown('es')).toBe(true);
    giggy.clearGiggyReaderPlaybackCooldown('es');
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


  it('starts one speculative request at a time across a rolling three-sentence window after playback starts and joins it when advancing', async () => {
    setAuthTokens('lookahead-session', null);
    const nextText = '¡Hola!';
    let nextResolve!: (r: Response) => void;
    fetchMock.mockImplementation((_url, init) => {
      const body = JSON.parse(String(init?.body));
      return body.text === nextText ? new Promise<Response>(resolve => { nextResolve = resolve; }) : Promise.resolve(mp3());
    });
    const loading = vi.fn();
    const callbacks = { onDone: vi.fn(), onInterrupted: vi.fn(), onLoading: loading, nextTexts: [nextText, "Segunda frase.", "Tercera frase.", "No solicitar."] };
    const first = startGiggyReaderSpeech(SENTENCE, VOICE, 1, callbacks, () => true, vi.fn());
    expect(loading).toHaveBeenLastCalledWith(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await settle();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.slice(1).map(call => JSON.parse(String(call[1]?.body)).text)).toEqual([nextText]);
    expect(loading).toHaveBeenLastCalledWith(false);
    expect(first.pause()).toBe(true);
    expect(first.resume()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    FakeAudio.created[0]!.onended?.();
    const nextLoading = vi.fn();
    const second = startGiggyReaderSpeech(nextText, VOICE, 1, { onDone: vi.fn(), onInterrupted: vi.fn(), onLoading: nextLoading, nextTexts: ["Segunda frase.", "Tercera frase.", "Cuarta frase."] }, () => true, vi.fn());
    expect(nextLoading).toHaveBeenLastCalledWith(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    nextResolve(mp3());
    for(let i=0;i<12;i++)await settle();
    expect(FakeAudio.created).toHaveLength(2);
    expect(fetchMock.mock.calls.map(call => JSON.parse(String(call[1]?.body)).text)).toEqual([SENTENCE, nextText, "Segunda frase.", "Tercera frase.", "Cuarta frase."]);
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
    const callbacks = { onDone: vi.fn(), onInterrupted: vi.fn(), onLoading: loading, nextTexts: ['La niña encontró un libro muy interesante.'] };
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


it('rejects previously saved or returned owner-excluded voices', async () => {
  const { validGiggyVoice, getGiggyReaderSelection } = await import('./giggy-reader');
  const blocked = { ...VOICE, id: '77b713d0-047a-5a06-845f-9ae7b81f57ab', name: 'Renamed voice' };
  expect(validGiggyVoice(blocked)).toBe(false);
  expect(validGiggyVoice({ ...VOICE, name: 'Trevor K.' })).toBe(false);
  window.sessionStorage.setItem('lp:experimental:reader-giggy-en',JSON.stringify(blocked));
  expect(getGiggyReaderSelection('en')).toBeUndefined();
  window.sessionStorage.removeItem('lp:experimental:reader-giggy-en');
});


it('primes one Safari audio element on a tap, then reuses it after the tap expires', async () => {
  const giggy = await import('./giggy-reader');
  const activation = {isActive:true,hasBeenActive:true};
  const ua = vi.spyOn(navigator,'userAgent','get').mockReturnValue('Mozilla/5.0 (iPad) AppleWebKit Safari');
  Object.defineProperty(navigator,'userActivation',{value:activation,configurable:true});
  FakeAudio.created = [];
  FakeAudio.stall = false;
  vi.stubGlobal('Audio', FakeAudio);
  Object.defineProperty(URL,'createObjectURL',{value:vi.fn(()=> 'blob:authorized'),configurable:true});
  Object.defineProperty(URL,'revokeObjectURL',{value:vi.fn(),configurable:true});
  try {
    fetchMock.mockReset();
    let resolve!: (r:Response)=>void;
    fetchMock.mockImplementationOnce(()=>new Promise<Response>(r=>{resolve=r;})).mockResolvedValue(mp3());
    giggy.prepareGiggyReaderAudio();
    expect(FakeAudio.created).toHaveLength(1);
    expect(FakeAudio.created[0]!.play).toHaveBeenCalledOnce();
    const first = startGiggyReaderSpeech(SENTENCE,VOICE,1,{onDone:vi.fn(),onInterrupted:vi.fn()},()=>true,vi.fn());
    activation.isActive=false;
    await settle();
    resolve(mp3());await settle();await settle();
    const authorized = FakeAudio.created[0]!;
    expect(authorized.src).toBe('blob:authorized');
    expect(authorized.play).toHaveBeenCalledTimes(2);
    expect(FakeAudio.created).toHaveLength(1);
    authorized.onended?.();
    const second = startGiggyReaderSpeech('Otra oración.',VOICE,1,{onDone:vi.fn(),onInterrupted:vi.fn()},()=>true,vi.fn());
    await settle();await settle();
    expect(FakeAudio.created).toHaveLength(1);
    expect(authorized.play).toHaveBeenCalledTimes(3);
    first.cancel();second.cancel();
  } finally {
    ua.mockRestore();delete (navigator as unknown as Record<string,unknown>).userActivation;
    vi.unstubAllGlobals();delete (URL as unknown as Record<string,unknown>).createObjectURL;delete (URL as unknown as Record<string,unknown>).revokeObjectURL;
  }
});

it('resolves a synced ID with a fresh ticket, isolates accounts, and retains System through a race', async () => {
  const g = await import('./giggy-reader');
  fetchMock.mockReset();
  window.sessionStorage.clear();
  g.applyGiggyReaderSettings('sync-a', {es: VOICE.id});
  expect(g.getGiggyReaderSelection('es')).toBeUndefined();
  fetchMock.mockResolvedValueOnce({ok:true,json:async()=>({voices:[VOICE]})} as Response);
  expect(await g.resolveGiggyReaderVoice('es', new AbortController().signal)).toEqual(VOICE);
  expect(fetchMock.mock.calls[0]![0]).toContain('voiceId='+VOICE.id);
  g.applyGiggyReaderSettings('sync-b', {es: VOICE.id, ja: null});
  expect(g.getGiggyReaderSelection('es')).toBeUndefined();
  expect(g.getGiggyReaderSelection('ja')).toBeNull();
  let finish!: (value: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise(resolve => { finish=resolve; }));
  const pending=g.resolveGiggyReaderVoice('es',new AbortController().signal);
  g.chooseGiggyReaderVoice(null,'es');
  finish({ok:true,json:async()=>({voices:[VOICE]})} as Response);
  expect(await pending).toBeNull();
  expect(g.getGiggyReaderSelection('es')).toBeNull();
});
