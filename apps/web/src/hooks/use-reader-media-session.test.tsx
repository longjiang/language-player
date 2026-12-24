// @vitest-environment jsdom
import { renderHook, act } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useReaderMediaSession } from './use-reader-media-session';
import type { ReaderPlayback } from '@langplayer/utils';

function mockSession() {
  const handlers = new Map<MediaSessionAction, MediaSessionActionHandler>();
  const session = {
    playbackState: 'none',
    setActionHandler: vi.fn((action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {if(handler) handlers.set(action,handler);else handlers.delete(action);}),
  };
  Object.defineProperty(navigator,'mediaSession',{configurable:true,value:session});
  return {session,handlers,remove:()=>{Reflect.deleteProperty(navigator,'mediaSession');}};
}
const state = {id:'s1',text:'one',page:1,playing:true};
const controls=()=>({state,waiting:false,toggle:vi.fn(),pause:vi.fn(),move:vi.fn(),close:vi.fn()}) as unknown as ReaderPlayback;
it('maps physical media actions to the active sentence controller and releases them on close',()=>{
  const {session,handlers,remove}=mockSession();const playback=controls();
  const hook=renderHook(({p,enabled})=>useReaderMediaSession(p,{enabled}),{initialProps:{p:playback,enabled:true}});
  try {
    expect(session.playbackState).toBe('playing');
    handlers.get('play')!({action:'play'});expect(playback.toggle).not.toHaveBeenCalled();
    handlers.get('pause')!({action:'pause'});expect(playback.pause).toHaveBeenCalledOnce();
    handlers.get('previoustrack')!({action:'previoustrack'});expect(playback.move).toHaveBeenCalledWith(-1,false,state);
    handlers.get('nexttrack')!({action:'nexttrack'});expect(playback.move).toHaveBeenCalledWith(1,false,state);
    handlers.get('seekbackward')!({action:'seekbackward'});expect(playback.move).toHaveBeenCalledTimes(3);
    hook.rerender({p:{...playback,state:{...state,playing:false}},enabled:true});
    expect(session.playbackState).toBe('paused');
    handlers.get('play')!({action:'play'});expect(playback.toggle).toHaveBeenCalledOnce();
    handlers.get('pause')!({action:'pause'});expect(playback.pause).toHaveBeenCalledOnce();
    const stale=handlers.get('nexttrack')!;
    hook.rerender({p:{...playback,state:null},enabled:true});
    expect(handlers.size).toBe(0);expect(session.playbackState).toBe('none');
    stale({action:'nexttrack'});expect(playback.move).toHaveBeenCalledTimes(3);
  } finally {hook.unmount();remove();}
});
it('does not unregister another speech bar’s handlers when the previous bar unmounts',()=>{
  const {handlers,remove}=mockSession();const a=controls(),b=controls();
  const first=renderHook(()=>useReaderMediaSession(a,{enabled:true}));
  const second=renderHook(()=>useReaderMediaSession(b,{enabled:true}));
  try {
    first.unmount();
    handlers.get('nexttrack')!({action:'nexttrack'});expect(a.move).not.toHaveBeenCalled();expect(b.move).toHaveBeenCalledOnce();
  } finally {second.unmount();remove();}
});
it('suspends controls in settings and only intercepts delivered media keys as fallback',()=>{
  const p=controls();
  const hook=renderHook(({enabled})=>useReaderMediaSession(p,{enabled}),{initialProps:{enabled:true}});
  try {
    act(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',cancelable:true})));
    expect(p.move).not.toHaveBeenCalled();
    act(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'MediaTrackNext',cancelable:true})));
    expect(p.move).toHaveBeenCalledOnce();
    hook.rerender({enabled:false});
    act(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'MediaTrackNext',cancelable:true})));
    expect(p.move).toHaveBeenCalledOnce();
  } finally {hook.unmount();}
});
