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
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => ({'reader_voice.selector':'Continuous reading voice','reader_voice.system':'System voice'} as Record<string,string>)[key] ?? key }));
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
  giggy.selectGiggyReaderVoice(null,'es');
  const list = vi.spyOn(giggy, 'listGiggyReaderVoices').mockResolvedValue({
    voices: [], nextOffset: null, facets: { accent: [], gender: [], useCase: [], energy: [] },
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
    await waitFor(() => expect(list).toHaveBeenCalledWith('', 0, expect.any(AbortSignal), { accent: '', gender: '', useCase: '', energy: '' }, 'es'));
    reader.unmount();
    const fallback = render(<VoicePicker scope="reader" languageCode="fr" />);
    expect(fallback.getAllByRole('combobox')).toHaveLength(1);
    expect(fallback.queryByLabelText('Continuous reading voice')).toBeNull();
    fallback.unmount();
  } finally {
    window.sessionStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it('replaces enhanced picker offline, restores it online, and retains the selected voice', async () => {
  const { act } = await import('@testing-library/react');
  const giggy = await import('@/lib/giggy-reader');
  vi.spyOn(giggy, 'giggyReaderPilot').mockImplementation(code => code === 'zh');
  const voice = {id:'07689490-9698-43dc-9861-39d077b2d7bd',name:'Standard Mandarin',accent:'Standard Mandarin',gender:'female',useCase:'narrator',ticket:'a'.repeat(64)};
  giggy.selectGiggyReaderVoice(voice,'zh');
  const online = vi.spyOn(navigator,'onLine','get').mockReturnValue(true);
  vi.stubGlobal('speechSynthesis', Object.assign(new EventTarget(), {
    getVoices: () => [{name:'System Mandarin',voiceURI:'zh',lang:'zh-CN',localService:true}],cancel:vi.fn(),speak:vi.fn(),
  }));
  try {
    const view = render(<VoicePicker scope="reader" languageCode="zh" />);
    expect(view.getByLabelText('Continuous reading voice').textContent).toContain('Standard Mandarin');
    act(() => { online.mockReturnValue(false); window.dispatchEvent(new Event('offline')); });
    expect(view.queryByLabelText('Continuous reading voice')).toBeNull();
    expect(view.getByText('label.play_pronunciation_for')).toBeTruthy();
    expect(giggy.getGiggyReaderVoice('zh')).toEqual(voice);
    act(() => { online.mockReturnValue(true); window.dispatchEvent(new Event('online')); });
    expect(view.getByLabelText('Continuous reading voice').textContent).toContain('Standard Mandarin');
    view.unmount();
  } finally {
    window.sessionStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
