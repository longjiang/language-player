'use client';

import { useEffect, useRef } from 'react';
import type { ReaderPlayback } from '@langplayer/utils';

type MediaControls = Pick<ReaderPlayback, 'state' | 'waiting' | 'toggle' | 'pause' | 'move' | 'close'>;
type Options = { enabled: boolean; onClose?: () => void; };
let owner: symbol | null = null;

/** Only an open, active reader speech bar may own OS media controls.
 * Do not fake or play silent audio to acquire the system audio session. */
export function useReaderMediaSession(playback: MediaControls, {enabled, onClose}: Options) {
  const current = useRef({playback, enabled, onClose});
  current.current = {playback, enabled, onClose};
  const token = useRef(Symbol('reader-media-session'));
  const hasState = !!playback.state;
  useEffect(() => {
    if (!hasState || !enabled || typeof navigator === 'undefined') return;
    const id = token.current;
    owner = id;
    const session = navigator.mediaSession;
    const registered = new Set<MediaSessionAction>();
    const run = (action: MediaSessionAction) => {
      const {playback: p, enabled: active, onClose: close} = current.current;
      if (owner !== id || !active || !p.state) return;
      switch (action) {
        case 'play': if (!p.state.playing) p.toggle(); break;
        case 'pause': if (p.state.playing) p.pause(); break;
        case 'previoustrack':
        case 'seekbackward': if (!p.waiting) p.move(-1, false, p.state); break;
        case 'nexttrack':
        case 'seekforward': if (!p.waiting) p.move(1, false, p.state); break;
        case 'stop': (close ?? p.close)(); break;
      }
    };
    const actions: MediaSessionAction[] = ['play','pause','previoustrack','nexttrack','seekbackward','seekforward','stop'];
    if (session) {
      for (const action of actions) {
        try { session.setActionHandler(action, () => run(action)); registered.add(action); } catch { /* browser doesn't support this action */ }
      }
    }
    // Media-key events may be delivered to a focused tab without Media Session.
    // Never intercept ordinary arrow/space keys or duplicate supported OS handlers.
    const keyboard = (event: KeyboardEvent) => {
      if (owner !== id || !current.current.enabled || !current.current.playback.state || event.repeat) return;
      const mapping: Record<string, MediaSessionAction> = {
        MediaPlay:'play', MediaPause:'pause', MediaPlayPause:current.current.playback.state.playing?'pause':'play',
        MediaTrackPrevious:'previoustrack', MediaRewind:'seekbackward', MediaTrackNext:'nexttrack',
        MediaFastForward:'seekforward', MediaStop:'stop',
      };
      const action = mapping[event.key];
      if (!action || registered.has(action)) return;
      event.preventDefault(); run(action);
    };
    window.addEventListener('keydown', keyboard);
    return () => {
      window.removeEventListener('keydown', keyboard);
      if (owner !== id) return;
      owner = null;
      if (session) {
        for (const action of registered) {
          try { session.setActionHandler(action, null); } catch {}
        }
        try { session.playbackState = 'none'; } catch {}
      }
    };
  }, [enabled, hasState]);
  useEffect(() => {
    if (owner !== token.current || !enabled || !playback.state || !navigator.mediaSession) return;
    try { navigator.mediaSession.playbackState = playback.state.playing ? 'playing' : 'paused'; } catch {}
  }, [enabled, playback.state?.playing, hasState]);
}
