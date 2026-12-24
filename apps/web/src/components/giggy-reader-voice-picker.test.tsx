// @vitest-environment jsdom
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { GiggyReaderVoicePicker, voiceInitials } from './giggy-reader-voice-picker';
import * as giggy from '@/lib/giggy-reader';

const VOICE = { id: '07689490-9698-43dc-9861-39d077b2d7bd', name: 'Mateo Reyes', accent: 'Mexican', gender: 'male', useCase: 'narrative_story', ticket: 'a'.repeat(64) };
const facets = { accent: ['Mexican', 'Peninsular'], gender: ['male', 'female'], useCase: ['narrative_story'] };
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); window.sessionStorage.clear(); });

it('generates initials without breaking East Asian scripts, one-word names or accents', () => {
  expect(voiceInitials('Mateo Reyes')).toBe('MR');
  expect(voiceInitials('Élodie')).toBe('É');
  expect(voiceInitials('李 小龙')).toBe('李');
  expect(voiceInitials('김민준')).toBe('김');
  expect(voiceInitials('山田太郎')).toBe('山');
  expect(voiceInitials('123 —')).toBe('');
});

it('only fetches on open, filters on server, selects a voice, and places test after rate', async () => {
  const list = vi.spyOn(giggy,'listGiggyReaderVoices').mockResolvedValue({voices:[VOICE],nextOffset:null,facets});
  giggy.selectGiggyReaderVoice(null,'es');
  const preview = vi.fn();
  const view = render(<GiggyReaderVoicePicker locale="en" preview={preview} stop={vi.fn()} isSpeaking={false}><input aria-label="Speech rate" type="range" /></GiggyReaderVoicePicker>);
  expect(list).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole('combobox'));
  await waitFor(() => expect(view.getByRole('option',{name:/Mateo Reyes/})).toBeTruthy());
  fireEvent.click(view.getByRole('button',{name:'Filter voices'}));
  fireEvent.change(view.getByLabelText('Accent'),{target:{value:'Mexican'}});
  await waitFor(() => expect(list).toHaveBeenLastCalledWith('',0,expect.any(AbortSignal),{accent:'Mexican',gender:'',useCase:''},'es'));
  fireEvent.click(view.getByRole('option',{name:/Mateo Reyes/}));
  expect(giggy.getGiggyReaderVoice()?.id).toBe(VOICE.id);
  const button = view.getByRole('button',{name:'Test cloud voice'});
  expect(view.getByLabelText('Speech rate').compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(button);
  expect(preview).toHaveBeenCalledOnce();
  view.unmount();
});

it('debounces new search and appends the next page on scroll sentinel', async () => {
  let observe!: IntersectionObserverCallback;
  vi.stubGlobal('IntersectionObserver', class { constructor(cb: IntersectionObserverCallback) {observe=cb;} observe(){} disconnect(){} });
  const other={...VOICE,id:'e76eb3d3-b76d-40ec-8415-8f41177b40f0',name:'Ana Sol'};
  const list=vi.spyOn(giggy,'listGiggyReaderVoices').mockImplementation(async (q,offset) => ({voices:offset ? [other] : [VOICE],nextOffset:offset || q ? null : 30,facets}));
  giggy.selectGiggyReaderVoice(null,'es');
  const view=render(<GiggyReaderVoicePicker locale="en" preview={vi.fn()} stop={vi.fn()} isSpeaking={false}><div/></GiggyReaderVoicePicker>);
  fireEvent.click(view.getByRole('combobox'));
  await waitFor(()=>expect(observe).toBeTypeOf('function'));
  act(() => observe([{isIntersecting:true} as IntersectionObserverEntry], {} as IntersectionObserver));
  await waitFor(()=>expect(view.getByRole('option',{name:/Ana Sol/})).toBeTruthy());
  expect(view.getByRole('option',{name:/Mateo Reyes/})).toBeTruthy();
  fireEvent.change(view.getByRole('searchbox'), {target:{value:'narrator'}});
  await waitFor(()=>expect(list).toHaveBeenLastCalledWith('narrator',0,expect.any(AbortSignal),{accent:'',gender:'',useCase:''},'es'));
  expect(view.queryByRole('option',{name:/Ana Sol/})).toBeNull();
  view.unmount();
});

it('opens the requested language catalog and saves only that language', async () => {
  const voice = {...VOICE, name:'Akiko Tanaka'};
  const list = vi.spyOn(giggy,'listGiggyReaderVoices').mockResolvedValue({voices:[voice],nextOffset:null,facets});
  giggy.selectGiggyReaderVoice(VOICE,'es');
  giggy.selectGiggyReaderVoice(null,'ja');
  const view = render(<GiggyReaderVoicePicker locale="en" language="ja" preview={vi.fn()} stop={vi.fn()} isSpeaking={false}><div/></GiggyReaderVoicePicker>);
  expect(view.getByRole('combobox').textContent).toContain('System voice');
  fireEvent.click(view.getByRole('combobox'));
  await waitFor(()=>expect(view.getByRole('option',{name:/Akiko Tanaka/})).toBeTruthy());
  expect(list).toHaveBeenCalledWith('',0,expect.any(AbortSignal),{accent:'',gender:'',useCase:''},'ja');
  fireEvent.click(view.getByRole('option',{name:/Akiko Tanaka/}));
  expect(giggy.getGiggyReaderVoice('ja')).toEqual(voice);
  expect(giggy.getGiggyReaderVoice('es')).toEqual(VOICE);
  view.unmount();
});

it('shows a default cloud voice on first open, before any browse', async () => {
  vi.spyOn(giggy,'resolveGiggyReaderVoice').mockImplementation(async language => {
    giggy.selectGiggyReaderVoice(VOICE,language); return VOICE;
  });
  const list = vi.spyOn(giggy,'listGiggyReaderVoices');
  const view = render(<GiggyReaderVoicePicker locale="en" language="es" preview={vi.fn()} stop={vi.fn()} isSpeaking={false}><div/></GiggyReaderVoicePicker>);
  await waitFor(() => expect(view.getByRole('combobox').textContent).toContain('Mateo Reyes'));
  expect(list).not.toHaveBeenCalled();
  expect(view.getByRole('button',{name:'Test cloud voice'})).toBeTruthy();
  view.unmount();
});

it('shows cancellable preparation, stops on playback, and ignores stale preview callbacks', () => {
  giggy.selectGiggyReaderVoice(VOICE,'es');
  const preview = vi.fn<(done: () => void, interrupted: () => void, loading: (value: boolean) => void) => void>();
  const stop = vi.fn();
  const view = render(<GiggyReaderVoicePicker locale="en" preview={preview} stop={stop} isSpeaking={false}><div/></GiggyReaderVoicePicker>);
  fireEvent.click(view.getByRole('button',{name:'Test cloud voice'}));
  expect(view.getByRole('button',{name:'Stop preview'}).textContent).toContain('Preparing preview');
  const first = preview.mock.calls[0]!;
  fireEvent.click(view.getByRole('button',{name:'Stop preview'}));
  expect(stop).toHaveBeenCalledOnce();
  fireEvent.click(view.getByRole('button',{name:'Test cloud voice'}));
  act(() => first[1]());
  expect(view.getByRole('button',{name:'Stop preview'}).textContent).toContain('Preparing preview');
  expect(view.queryByRole('status')).toBeNull();
  const [, interrupted, loading] = preview.mock.calls[1]!;
  act(() => loading(false));
  expect(view.getByRole('button',{name:'Stop preview'}).textContent).toBe('Stop preview');
  act(() => interrupted());
  expect(view.getByRole('status').textContent).toContain('unavailable');
  view.unmount();
});
