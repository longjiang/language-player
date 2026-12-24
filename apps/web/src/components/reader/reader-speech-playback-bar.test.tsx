// @vitest-environment jsdom
import { act, render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { type ReaderPlayback } from '@langplayer/utils';
import { ReaderSpeechPlaybackBar } from './reader-speech-playback-bar';
import * as giggy from '@/lib/giggy-reader';

vi.mock('@/hooks/use-t', () => ({useT: () => (key: string) => key}));
it('uses the selected voice avatar immediately and falls back to the speaking head', () => {
  vi.spyOn(giggy,'giggyReaderPilot').mockImplementation(code => code==='es');
  const state = {id:'one',text:'La biblioteca abre temprano.',page:1,playing:false};
  const playback = {state,waiting:false,audioLoading:false,toggle:vi.fn(),close:vi.fn(),move:vi.fn()} as unknown as ReaderPlayback;
  const voice = {id:'07689490-9698-43dc-9861-39d077b2d7bd',name:'Mateo Reyes',accent:'Mexican',gender:'male',useCase:'narrative_story',ticket:'a'.repeat(64)};
  try {
    giggy.selectGiggyReaderVoice(null);
    const view = render(<ReaderSpeechPlaybackBar playback={playback} onSettings={vi.fn()} language="es"/>);
    const button = view.getByRole('button',{name:'setting.speech'});
    expect(button.querySelector('svg.lucide-speech')).toBeTruthy();
    const controls = view.getAllByRole('button');
    expect(controls).toHaveLength(5);
    for (const control of controls) {
      expect(control.classList.contains('rounded-full')).toBe(true);
      expect(control.classList.contains('rounded-lg')).toBe(false);
      expect(control.classList.contains('h-10')).toBe(true);
      expect(control.classList.contains('w-10')).toBe(true);
    }
    act(()=>giggy.selectGiggyReaderVoice(voice));
    expect(button.textContent).toContain('MR');
    act(()=>giggy.markGiggyReaderUnavailable('es'));
    expect(button.querySelector('svg.lucide-speech')).toBeTruthy();
    expect(giggy.getGiggyReaderVoice('es')).toEqual(voice);
    act(()=>giggy.markGiggyReaderAvailable('es'));
    expect(button.textContent).toContain('MR');
    act(()=>giggy.selectGiggyReaderVoice(null));
    expect(button.querySelector('svg.lucide-speech')).toBeTruthy();
    view.unmount();
  } finally {
    giggy.selectGiggyReaderVoice(null);
    vi.restoreAllMocks();
  }
});
