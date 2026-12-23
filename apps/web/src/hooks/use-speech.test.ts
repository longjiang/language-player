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
