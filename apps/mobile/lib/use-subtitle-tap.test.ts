// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useSubtitleTap } from './use-subtitle-tap';

it('protects word and selection gestures in either event order and allows the next blank tap', () => {
  vi.useFakeTimers();
  const pause = vi.fn();
  const seek = vi.fn();
  const { result, unmount } = renderHook(() => useSubtitleTap(pause, seek));
  const tap = result.current;
  try {
    tap.seek(51);
    tap.selection();
    vi.advanceTimersByTime(60);
    tap.selection();
    tap.seek(51);
    vi.advanceTimersByTime(300);
    expect(pause).toHaveBeenCalledTimes(1);
    tap.selection();
    tap.seek(51);
    vi.advanceTimersByTime(300);
    tap.seek(51);
    tap.word();
    vi.advanceTimersByTime(300);
    expect(seek).not.toHaveBeenCalled();
    expect(pause).toHaveBeenCalledTimes(3);
    tap.seek(51);
    vi.advanceTimersByTime(150);
    expect(seek).toHaveBeenCalledTimes(1);
    expect(seek).toHaveBeenCalledWith(51);
  } finally {
    unmount();
    vi.useRealTimers();
  }
});
