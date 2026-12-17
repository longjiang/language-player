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
