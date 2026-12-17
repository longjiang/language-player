// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { VoicePicker } from './voice-picker';

vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => ({
    loaded: true,
    getL2: () => ({ speech: { voiceURI: 'monica', rate: 0.75 } }),
  }),
}));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en' }, l2: { code: 'es', name: 'Spanish' } }),
}));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/lib/language-data', () => ({ languageName: () => 'Spanish' }));

it('previews a Spanish sentence with the saved Mónica voice and rate', () => {
  const monica = { name: 'Mónica', voiceURI: 'monica', lang: 'es-ES' };
  const voices = [
    { name: 'Samantha', voiceURI: 'sam', lang: 'en-US', default: true },
    { name: 'Paulina', voiceURI: 'paulina', lang: 'es-MX' },
    monica,
  ];
  const speak = vi.fn();
  vi.stubGlobal('speechSynthesis', Object.assign(new EventTarget(), {
    getVoices: () => voices, cancel: vi.fn(), speak,
  }));
  vi.stubGlobal('SpeechSynthesisUtterance', class {
    constructor(public text: string) {}
  });
  try {
    const view = render(<VoicePicker />);
    fireEvent.click(view.getByText('label.play_pronunciation_for'));
    expect(speak).toHaveBeenCalledTimes(1);
    const utterance = speak.mock.calls[0]?.[0];
    expect(utterance.voice).toBe(monica);
    expect(utterance).toMatchObject({ lang: 'es-ES', rate: 0.75, text: expect.stringContaining('zorro') });
    view.unmount();
  } finally {
    vi.unstubAllGlobals();
  }
});
