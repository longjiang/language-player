import React from 'react';
import { isReaderTapSuppressed } from './reader-tap-guard';

// Native paragraph taps can arrive just after the enclosing row press.
export function useSubtitleTap(onWordPress?: () => void, onSeek?: (time: number) => void) {
  const pending = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastInteraction = React.useRef(-Infinity);
  React.useEffect(() => () => clearTimeout(pending.current), []);
  const cancel = React.useCallback(() => {
    lastInteraction.current = Date.now();
    clearTimeout(pending.current);
  }, []);
  const word = React.useCallback(() => {
    cancel();
    onWordPress?.();
  }, [cancel, onWordPress]);
  const selection = React.useCallback(() => {
    // Native handles emit every range adjustment, without a collapse event.
    // Cancel any row press each time, but avoid pausing on every drag tick.
    const fresh = Date.now() - lastInteraction.current >= 180;
    cancel();
    if (fresh) onWordPress?.();
  }, [cancel, onWordPress]);
  function seek(time: number) {
    if (isReaderTapSuppressed() || Date.now() - lastInteraction.current < 180) return;
    clearTimeout(pending.current);
    pending.current = setTimeout(() => onSeek?.(time), 120);
  }
  return { word, seek, cancel, selection };
}
