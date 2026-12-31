// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import type { ReaderPlayback } from '@langplayer/utils';
import { deferReaderBlankTap, suppressReaderTap } from '../lib/reader-tap-guard';

// Exercise the actual pill's handlers rather than duplicate them in a test.
// The DOM harness cannot simulate UIKit/Android hit-testing; the hierarchy
// regression below independently checks that the pill is not a descendant
// of the full-page blank Pressable (the original failure path).
vi.mock('@/components/docs/ContextHelp', () => ({ ContextHelp: () => null }));
vi.mock('react-native',()=>({
  View: ({children,pointerEvents,collapsable,onStartShouldSetResponder,onTouchStart,onTouchEnd,onTouchCancel}: any) =>
    React.createElement('div',{'data-testid':'speech-pill','data-pointer-events':pointerEvents,'data-materialized':String(collapsable===false),
      'data-claims-touch':String(onStartShouldSetResponder?.()===true),onTouchStart,onTouchEnd,onTouchCancel},children),
  ScrollView: ({children}:any)=>React.createElement('div',null,children),
  Animated:{View:'div'}, Easing:{},
}));
vi.mock('@/components/ui/pressable',()=>({Pressable:({children,onPress,onPressIn,accessibilityLabel,disabled}:any)=>
  React.createElement('button',{'aria-label':accessibilityLabel,disabled,onMouseDown:onPressIn,onClick:onPress},children)}));
vi.mock('lucide-react-native',()=>({ChevronLeft:'span',ChevronRight:'span',Pause:'span',Play:'span',Speech:'span',X:'span'}));
vi.mock('@/components/ui/dialog',()=>({Root:()=>null,Portal:()=>null,Content:()=>null,Title:()=>null,Close:()=>null}));
vi.mock('@/components/VoicePicker',()=>({VoicePicker:()=>null}));
vi.mock('@/components/reader/VoiceAvatar',()=>({VoiceAvatar:()=>null}));
vi.mock('@/hooks/use-reader-media-session',()=>({useReaderMediaSession:()=>{}}));
// The recorder itself has independent state-machine and device coverage;
// this jsdom fixture owns only speech-pill touch behavior.
vi.mock('@/lib/study-time',()=>({useStudyListening:()=>{}}));
vi.mock('@/hooks/use-t',()=>({useT:()=> (key:string)=>key}));
vi.mock('@/hooks/use-speech',()=>({useSpeech:()=>({stop:vi.fn()})}));
vi.mock('@/contexts/SyncStatusContext',()=>({useEffectiveOffline:()=>true}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({user:null})}));
vi.mock('@/lib/giggy-reader',()=>({giggyReaderPilot:()=>false,useReaderVoice:()=>null,useReaderAvailability:()=>({cloudAvailable:false})}));
vi.mock('@/lib/theme-colors',()=>({ICON_MUTED:'muted',ICON_PRIMARY:'primary'}));
vi.mock('@/lib/logger',()=>({readerLogger:{log:vi.fn()}}));
vi.mock('react-native-toast-message',()=>({default:{show:vi.fn()}}));
import { ReaderSpeechPlaybackBar } from '../components/reader/ReaderSpeechPlaybackBar';

function playback(waiting=false) {
  return {state:{id:'sentence',page:0,text:'Hola.',playing:false},waiting,audioLoading:false,
    move:vi.fn(),pause:vi.fn(),toggle:vi.fn(),close:vi.fn()} as unknown as ReaderPlayback;
}

describe('native reader speech pill touch ownership',()=>{
  beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(Date.now()+1000);});
  afterEach(()=>{cleanup();vi.advanceTimersByTime(1000);vi.useRealTimers();});
  it('puts the live overlay after the full-area tap surface as its sibling, preserving its measured offset',()=>{
    const source=readFileSync('apps/mobile/components/reader/PaginatedReader.tsx','utf8');
    const paginated=source.slice(source.indexOf('// ── Paginated mode ──'),source.indexOf('function TapSurfaceView'));
    expect(paginated).toMatch(/<\/TapSurfaceView>\s*\{speechControls\}\s*<\/View>/);
    expect(paginated.slice(0,paginated.indexOf('</TapSurfaceView>'))).not.toContain('{speechControls}');
    const overlay=source.slice(source.indexOf('const speechControls ='),source.indexOf('// ── Guard: measuring'));
    expect(overlay).toContain('pointerEvents="box-none"');
    expect(overlay).toContain('bottom: speechBarBottom, zIndex: 30');
    expect(overlay).toContain('onInteract={suppressReaderTap}');
    expect(source).toContain('Math.max(72, readerChromeHeight + 16)');
    const fixedLayout=readFileSync('apps/mobile/components/reader/PdfReaderPanel.tsx','utf8');
    expect(fixedLayout).toContain('<PaginatedReader');
    expect(fixedLayout).toContain('nextPageFirstSentences={nextPageFirstSentences}');
    expect(fixedLayout).toContain('readerSpeechEmbeddedNextPage(fixedLayout?.pages, currentPage');
    expect(fixedLayout).toContain('bottomPanel={chromeVisible ? pageCarousel : null}');
  });
  it('claims the pill including disabled controls and suppresses touch start/end/cancel without blocking later blank taps',()=>{
    const p=playback(true);const toggleChrome=vi.fn();
    render(React.createElement(ReaderSpeechPlaybackBar,{language:'es',playback:p,onInteract:suppressReaderTap}));
    const pill=screen.getByTestId('speech-pill');
    expect(pill.getAttribute('data-pointer-events')).toBe('auto');
    expect(pill.getAttribute('data-materialized')).toBe('true');
    expect(pill.getAttribute('data-claims-touch')).toBe('true');
    deferReaderBlankTap(toggleChrome);
    fireEvent.touchStart(pill); // gap/disabled control shares this boundary
    vi.advanceTimersByTime(600); // touch held past the normal guard window
    fireEvent.touchEnd(pill);
    deferReaderBlankTap(toggleChrome);
    fireEvent.click(screen.getByRole('button',{name:'action.next'}));
    expect(p.move).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(toggleChrome).not.toHaveBeenCalled();
    fireEvent.touchCancel(pill);
    deferReaderBlankTap(toggleChrome);
    vi.advanceTimersByTime(500);
    expect(toggleChrome).not.toHaveBeenCalled();
    deferReaderBlankTap(toggleChrome);
    vi.advanceTimersByTime(100);
    expect(toggleChrome).toHaveBeenCalledOnce();
  });
  it('delivers Next and Close once and suppresses blank taps even when Close unmounts the pill',()=>{
    const p=playback();const toggleChrome=vi.fn();
    const onClose=vi.fn(()=>view.unmount());
    const view=render(React.createElement(ReaderSpeechPlaybackBar,{language:'es',playback:p,onClose,onInteract:suppressReaderTap}));
    const next=screen.getByRole('button',{name:'action.next'});
    fireEvent.mouseDown(next);
    fireEvent.click(next);
    expect(p.move).toHaveBeenCalledOnce();
    expect(p.move).toHaveBeenCalledWith(1,false,p.state);
    deferReaderBlankTap(toggleChrome);
    const close=screen.getByRole('button',{name:'action.close'});
    fireEvent.mouseDown(close);
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(100);
    expect(toggleChrome).not.toHaveBeenCalled();
  });
});
