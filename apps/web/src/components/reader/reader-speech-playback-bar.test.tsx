// @vitest-environment jsdom
import { act, render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ReaderSpeechRequestError, type ReaderPlayback } from '@langplayer/utils';
import { ReaderSpeechPlaybackBar } from './reader-speech-playback-bar';
import * as giggy from '@/lib/giggy-reader';

const notifyLimit=vi.hoisted(()=>vi.fn());
vi.mock('sonner',()=>({toast:{error:notifyLimit}}));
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


it('shows a visible limit notice once without changing the saved voice',()=>{
  vi.spyOn(giggy,'giggyReaderPilot').mockImplementation(code=>code==='es');
  const voice={id:'07689490-9698-43dc-9861-39d077b2d7bd',name:'Mateo Reyes',accent:'Mexican',gender:'male',useCase:'narrative_story',ticket:'a'.repeat(64)};
  const playback={state:{id:'one',text:'Hola.',page:1,playing:true},waiting:false,audioLoading:false,toggle:vi.fn(),close:vi.fn(),move:vi.fn()} as unknown as ReaderPlayback;
  try {
    notifyLimit.mockClear();
    giggy.selectGiggyReaderVoice(voice);
    const view=render(<ReaderSpeechPlaybackBar playback={playback} onSettings={vi.fn()} language="es"/>);
    act(()=>giggy.markGiggyReaderPlaybackUnavailable('es',true,true));
    expect(notifyLimit).toHaveBeenCalledWith('reader_voice.usage_limit',{id:'reader-speech-usage-limit'});
    act(()=>giggy.markGiggyReaderPlaybackUnavailable('es',true,true));
    expect(notifyLimit).toHaveBeenCalledOnce();
    expect(giggy.getGiggyReaderVoice('es')).toEqual(voice);
    view.unmount();
  } finally {giggy.selectGiggyReaderVoice(null);vi.restoreAllMocks();}
});

it('keeps clicks in the whole speech pill from reaching reader chrome; outside taps still propagate',()=>{
  const toggleChrome=vi.fn();
  const close=vi.fn();
  const playback={state:{id:'one',text:'Hola.',page:0,playing:false},waiting:true,audioLoading:false,toggle:vi.fn(),close,move:vi.fn()} as unknown as ReaderPlayback;
  const view=render(<div onClick={toggleChrome}>
    <ReaderSpeechPlaybackBar playback={playback} onSettings={vi.fn()} language="es"/>
    <div data-testid="blank-page">Page</div>
  </div>);
  act(()=>view.getByRole('group').click()); // gaps and disabled controls hit the pill
  act(()=>view.getByRole('button',{name:'action.close'}).click());
  expect(close).toHaveBeenCalledOnce();
  expect(toggleChrome).not.toHaveBeenCalled();
  act(()=>view.getByTestId('blank-page').click());
  expect(toggleChrome).toHaveBeenCalledOnce();
});

it('shows the personal limit and credit count rather than a generic warning',()=>{
  vi.spyOn(giggy,'giggyReaderPilot').mockImplementation(code=>code==='es');
  const playback={state:{id:'one',text:'Hola.',page:1,playing:true},waiting:false,audioLoading:false,toggle:vi.fn(),close:vi.fn(),move:vi.fn()} as unknown as ReaderPlayback;
  try{
    notifyLimit.mockClear();
    giggy.clearGiggyReaderPlaybackCooldown('es');
    const view=render(<ReaderSpeechPlaybackBar playback={playback} onSettings={vi.fn()} language="es"/>);
    act(()=>giggy.markGiggyReaderPlaybackUnavailable('es',true,true,new ReaderSpeechRequestError(429,false,'account_24h',{used:19999,limit:20000,remaining:1,next_release_at:null,next_release_credits:0})));
    expect(notifyLimit).toHaveBeenCalledWith('reader_voice.quota_account_24h',{id:'reader-speech-usage-limit',description:'reader_voice.quota_used'});
    view.unmount();
  }finally{giggy.clearGiggyReaderPlaybackCooldown('es');vi.restoreAllMocks();}
});
