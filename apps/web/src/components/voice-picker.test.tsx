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

it('separates Spanish pronunciation settings from the continuous-reading dialog', async () => {
  const { waitFor } = await import('@testing-library/react');
  const giggy = await import('@/lib/giggy-reader');
  vi.spyOn(giggy, 'giggyReaderPilot').mockImplementation(code => code === 'es');
  const list = vi.spyOn(giggy, 'listGiggyReaderVoices').mockResolvedValue({
    voices: [], nextOffset: null, facets: { accent: [], gender: [], useCase: [] },
  });
  const monica = { name: 'Mónica', voiceURI: 'monica', lang: 'es-ES' };
  vi.stubGlobal('speechSynthesis', Object.assign(new EventTarget(), {
    getVoices: () => [monica], cancel: vi.fn(), speak: vi.fn(),
  }));
  try {
    const main = render(<VoicePicker />);
    expect(main.getAllByRole('combobox')).toHaveLength(1);
    expect(main.getAllByRole('combobox')[0]?.textContent).toContain('Mónica');
    expect(main.queryByLabelText('Continuous reading voice')).toBeNull();
    expect(list).not.toHaveBeenCalled();
    main.unmount();
    const reader = render(<VoicePicker scope="reader" />);
    expect(list).not.toHaveBeenCalled();
    expect(reader.getAllByRole('combobox')).toHaveLength(1);
    expect(reader.getByLabelText('Continuous reading voice').textContent).toContain('System voice');
    expect(reader.queryByText('label.play_pronunciation_for')).toBeNull();
    fireEvent.click(reader.getByRole('combobox'));
    await waitFor(() => expect(list).toHaveBeenCalledWith('', 0, expect.any(AbortSignal), { accent: '', gender: '', useCase: '' }, 'es'));
    reader.unmount();
    const fallback = render(<VoicePicker scope="reader" languageCode="fr" />);
    expect(fallback.getAllByRole('combobox')).toHaveLength(1);
    expect(fallback.queryByLabelText('Continuous reading voice')).toBeNull();
    fallback.unmount();
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
