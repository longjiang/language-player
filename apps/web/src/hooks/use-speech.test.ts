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
    act(() => view.result.current.speak('La biblioteca abre muy temprano.', 'es', undefined, callbacks));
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
