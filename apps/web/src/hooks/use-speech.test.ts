// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useSpeech } from './use-speech';

vi.mock('@/providers/settings-provider', () => ({ useSettingsContext: () => ({ loaded: false }) }));
vi.mock('@/providers/language-provider', () => ({ useLanguage: () => ({ l2: { code: 'es' } }) }));

it('keeps Review usable when browser voice enumeration throws and recovers later', () => {
  const synth = Object.assign(new EventTarget(), {
    getVoices: vi.fn((): unknown[] => { throw new TypeError('Object.getPrototypeOf(voice)'); }),
    cancel: vi.fn(),
    speak: vi.fn(),
  });
  vi.stubGlobal('speechSynthesis', synth);
  try {
    const view = renderHook(() => useSpeech());
    expect(view.result.current.getAllVoices()).toEqual([]);
    view.result.current.speak('sino', 'es');
    expect(synth.speak).not.toHaveBeenCalled();
    const voice = { lang: 'es-ES', name: 'Spanish', voiceURI: 'es' };
    synth.getVoices.mockReturnValue([undefined, voice]);
    expect(view.result.current.getVoicesForLang('es')).toEqual([voice]);
    view.unmount();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('does not advance Safari reader speech when cancellation emits an immediate end', async () => {
  const { act } = await import('@testing-library/react');
  vi.useFakeTimers();
  type FakeUtterance = { text: string; onstart?: () => void; onend?: () => void; onerror?: () => void };
  class MockUtterance { constructor(public text: string) {} }
  const spoken: FakeUtterance[] = [];
  const synth = Object.assign(new EventTarget(), {
    getVoices: () => [{ lang: 'es-ES', name: 'Spanish', voiceURI: 'es', localService: true }],
    cancel: vi.fn(() => spoken.at(-1)?.onend?.()),
    speak: vi.fn((u: FakeUtterance) => { spoken.push(u); }),
  });
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);
  const first = { onDone: vi.fn(), onInterrupted: vi.fn() };
  const second = { onDone: vi.fn(), onInterrupted: vi.fn() };
  const view = renderHook(() => useSpeech());
  try {
    act(() => view.result.current.speak('Estoy seguro de que mañana', 'es', undefined, first));
    act(() => spoken[0]!.onstart?.());
    act(() => view.result.current.speak('Eso espero, dijo Cronito', 'es', undefined, second));
    expect(first.onDone).not.toHaveBeenCalled();
    expect(spoken).toHaveLength(1);
    act(() => vi.advanceTimersByTime(120));
    expect(spoken).toHaveLength(2);
    // The replacement was cancelled before it started: retry, never advance.
    act(() => spoken[1]!.onend?.());
    expect(second.onDone).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(120));
    expect(spoken).toHaveLength(3);
    act(() => spoken[2]!.onstart?.());
    // Simulate real elapsed playback independently of fake timers.
    const now = vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 2000);
    act(() => spoken[2]!.onend?.());
    now.mockRestore();
    expect(second.onDone).toHaveBeenCalledOnce();
    expect(second.onInterrupted).not.toHaveBeenCalled();
  } finally {
    act(() => view.result.current.stop());
    view.unmount();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it('owns native pause/resume, reports word boundaries, and clears pause on replacement', async () => {
  const { act } = await import('@testing-library/react');
  vi.useFakeTimers();
  type Utterance = { onstart?: () => void; onboundary?: (event: { name: string; charIndex: number }) => void };
  class MockUtterance { constructor(public text: string) {} }
  const spoken: Utterance[] = [];
  const synth = Object.assign(new EventTarget(), {
    getVoices: () => [{ lang: 'es-ES', name: 'Spanish', voiceURI: 'es', localService: true }],
    paused: false,
    cancel: vi.fn(),
    pause: vi.fn(() => { synth.paused = true; }),
    resume: vi.fn(() => { synth.paused = false; }),
    speak: vi.fn((u: Utterance) => spoken.push(u)),
  });
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);
  const callbacks = { onDone: vi.fn(), onInterrupted: vi.fn(), onBoundary: vi.fn() };
  const view = renderHook(() => useSpeech());
  try {
    let session!: ReturnType<typeof view.result.current.speak>;
    act(() => { session = view.result.current.speak('Uno dos tres cuatro.', 'es', undefined, callbacks); });
    act(() => spoken[0]!.onstart?.());
    act(() => spoken[0]!.onboundary?.({ name: 'word', charIndex: 4 }));
    expect(callbacks.onBoundary).toHaveBeenCalledWith(4);
    act(() => { expect(session?.pause()).toBe(true); });
    expect(synth.paused).toBe(true);
    act(() => { expect(session?.resume()).toBe(true); });
    expect(synth.speak).toHaveBeenCalledOnce();
    expect(synth.paused).toBe(false);
    act(() => { expect(session?.pause()).toBe(true); });
    act(() => view.result.current.speak('Hola', 'es'));
    expect(synth.paused).toBe(false);
    expect(session?.resume()).toBe(false);
    const cancels = synth.cancel.mock.calls.length;
    session?.cancel();
    expect(synth.cancel).toHaveBeenCalledTimes(cancels);
  } finally {
    act(() => view.result.current.stop());
    view.unmount();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it('routes only eligible Spanish reader sessions to Giggy, never one-shot dictionary speech', async () => {
  const { act } = await import('@testing-library/react');
  const giggy = await import('@/lib/giggy-reader');
  vi.spyOn(giggy, 'giggyReaderPilot').mockImplementation(code => code === 'es');
  vi.spyOn(giggy, 'getGiggyReaderVoice').mockReturnValue({
    id: '07689490-9698-43dc-9861-39d077b2d7bd', name: 'Mateo', accent: '', gender: '', useCase: '', ticket: 'a'.repeat(64),
  });
  const owned = { pause: vi.fn(() => true), resume: vi.fn(() => true), cancel: vi.fn() };
  const cloud = vi.spyOn(giggy, 'startGiggyReaderSpeech').mockReturnValue(owned);
  class MockUtterance { constructor(public text: string) {} }
  const synth = Object.assign(new EventTarget(), {
    getVoices: () => [{ lang: 'es-ES', name: 'Spanish', voiceURI: 'es', localService: true }],
    cancel: vi.fn(), speak: vi.fn(),
  });
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);
  const callbacks = { onDone: vi.fn(), onInterrupted: vi.fn() };
  const view = renderHook(() => useSpeech());
  try {
    act(() => view.result.current.speak('La biblioteca abre muy temprano.', 'es'));
    expect(cloud).not.toHaveBeenCalled();
    expect(synth.speak).toHaveBeenCalled();
    act(() => view.result.current.speak('galería fotográfica', 'es', undefined, callbacks));
    expect(cloud).toHaveBeenCalledOnce();
    act(() => view.result.current.speak('Hola', 'es'));
    expect(owned.cancel).toHaveBeenCalledOnce();
    expect(cloud).toHaveBeenCalledOnce();
  } finally {
    act(() => view.result.current.stop());
    view.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it('waits for the default voice, supports pause/resume, and cancels stale first-use lookup', async () => {
  const { act } = await import('@testing-library/react');
  const giggy = await import('@/lib/giggy-reader');
  window.sessionStorage.clear();
  vi.spyOn(giggy,'giggyReaderPilot').mockImplementation(code => code === 'ja');
  const voice = {id:'07689490-9698-43dc-9861-39d077b2d7bd',name:'Akiko',accent:'Standard',gender:'female',useCase:'narrator',ticket:'a'.repeat(64)};
  let resolve!: (choice: typeof voice) => void;
  const lookup = vi.spyOn(giggy,'resolveGiggyReaderVoice').mockImplementation(() => new Promise(r=>{resolve=r;}));
  const owned = {pause:vi.fn(()=>true),resume:vi.fn(()=>true),cancel:vi.fn()};
  const cloud = vi.spyOn(giggy,'startGiggyReaderSpeech').mockReturnValue(owned);
  const synth = Object.assign(new EventTarget(),{getVoices:()=>[{lang:'ja-JP',name:'Japanese',voiceURI:'ja',localService:true}],cancel:vi.fn(),speak:vi.fn()});
  vi.stubGlobal('speechSynthesis',synth);
  const view = renderHook(()=>useSpeech('ja'));
  try {
    const callbacks = {onDone:vi.fn(),onInterrupted:vi.fn(),onLoading:vi.fn()};
    let session: ReturnType<typeof view.result.current.speak>;
    act(()=>{session=view.result.current.speak('こんにちは','ja',undefined,callbacks);});
    expect(callbacks.onLoading).toHaveBeenLastCalledWith(true);
    expect(cloud).not.toHaveBeenCalled(); expect(synth.speak).not.toHaveBeenCalled();
    act(()=>{expect(session?.pause()).toBe(true);});
    await act(async()=>{resolve(voice);});
    expect(cloud).not.toHaveBeenCalled(); expect(synth.speak).not.toHaveBeenCalled();
    act(()=>{expect(session?.resume()).toBe(true);});
    expect(cloud).toHaveBeenCalledOnce();
    act(()=>view.result.current.stop());
    act(()=>{view.result.current.speak('こんにちは','ja',undefined,callbacks);});
    const signal=lookup.mock.calls.at(-1)![1];
    act(()=>view.result.current.stop());
    expect(signal.aborted).toBe(true);
    await act(async()=>{resolve(voice);});
    expect(cloud).toHaveBeenCalledOnce();
  } finally {
    act(()=>view.result.current.stop());view.unmount();
    window.sessionStorage.clear();vi.restoreAllMocks();vi.unstubAllGlobals();
  }
});

it('uses system speech offline or for a transient failure, then retries the preferred cloud voice on the next sentence', async () => {
  const {act}=await import('@testing-library/react');
  const giggy=await import('@/lib/giggy-reader');
  window.sessionStorage.clear();
  vi.spyOn(giggy,'giggyReaderPilot').mockImplementation(code=>code==='en');
  const voice={id:'07689490-9698-43dc-9861-39d077b2d7bd',name:'Charlotte',accent:'US General',gender:'female',useCase:'narrator',ticket:'a'.repeat(64)};
  giggy.selectGiggyReaderVoice(voice,'en');
  const online=vi.spyOn(navigator,'onLine','get').mockReturnValue(false);
  const owned={pause:vi.fn(()=>true),resume:vi.fn(()=>true),cancel:vi.fn()};
  let unavailable: (()=>void)|undefined;
  const cloud=vi.spyOn(giggy,'startGiggyReaderSpeech').mockImplementation((...args)=>{ unavailable=args[7];return owned; });
  const synth=Object.assign(new EventTarget(),{
    getVoices:()=>[{lang:'en-US',name:'System English',voiceURI:'en',localService:true}],
    cancel:vi.fn(),speak:vi.fn(),
  });
  vi.stubGlobal('speechSynthesis',synth);
  vi.stubGlobal('SpeechSynthesisUtterance',class {constructor(public text:string){}});
  const view=renderHook(()=>useSpeech('en'));
  try {
    const callbacks={onDone:vi.fn(),onInterrupted:vi.fn()};
    act(()=>view.result.current.speak('First offline sentence','en',undefined,callbacks));
    expect(cloud).not.toHaveBeenCalled();
    expect(synth.speak).toHaveBeenCalledOnce();
    expect(giggy.getGiggyReaderVoice('en')).toEqual(voice);
    act(()=>view.result.current.stop());
    act(()=>{online.mockReturnValue(true);window.dispatchEvent(new Event('online'));});
    act(()=>view.result.current.speak('Online sentence','en',undefined,callbacks));
    expect(cloud).toHaveBeenCalledOnce();
    act(()=>unavailable?.());
    expect(synth.speak).toHaveBeenCalledTimes(2);
    act(()=>view.result.current.stop());
    act(()=>view.result.current.speak('Next sentence','en',undefined,callbacks));
    expect(cloud).toHaveBeenCalledTimes(2);
    expect(synth.speak).toHaveBeenCalledTimes(2);
    expect(giggy.getGiggyReaderVoice('en')).toEqual(voice);
  } finally {
    act(()=>view.result.current.stop());view.unmount();
    window.sessionStorage.clear();vi.restoreAllMocks();vi.unstubAllGlobals();window.dispatchEvent(new Event('online'));
  }
});


it('clears system-reader loading if Safari never emits start, end or error', async () => {
  const { act } = await import('@testing-library/react');
  vi.useFakeTimers();
  const synth = Object.assign(new EventTarget(), { getVoices: () => [{lang:'es-ES',name:'Spanish',voiceURI:'es',localService:true}], cancel:vi.fn(),speak:vi.fn() });
  vi.stubGlobal('speechSynthesis', synth); vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text:string) {} });
  const view=renderHook(()=>useSpeech('es'));
  try {
    const callbacks = { onDone:vi.fn(),onInterrupted:vi.fn(),onLoading:vi.fn() };
    act(()=>view.result.current.speak('Una frase completa','es',undefined,callbacks,true));
    expect(callbacks.onLoading).toHaveBeenLastCalledWith(true);
    act(()=>vi.advanceTimersByTime(5_000));
    expect(callbacks.onLoading).toHaveBeenLastCalledWith(false); expect(callbacks.onInterrupted).toHaveBeenCalledOnce(); expect(callbacks.onDone).not.toHaveBeenCalled();
    expect(synth.speak).toHaveBeenCalledOnce();
  } finally { act(()=>view.result.current.stop());view.unmount();vi.useRealTimers();vi.unstubAllGlobals(); }
});
