import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deferReaderBlankTap, suppressReaderTap } from './reader-tap-guard';

describe('native reader tap arbitration', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 1000);
  });
  afterEach(() => {
    vi.advanceTimersByTime(1000);
    vi.useRealTimers();
  });
  it('toggles on a genuine blank tap', () => {
    const toggle = vi.fn();
    deferReaderBlankTap(toggle);
    vi.advanceTimersByTime(100);
    expect(toggle).toHaveBeenCalledOnce();
  });
  it('suppresses the parent press before or after the word event', () => {
    const toggle = vi.fn();
    deferReaderBlankTap(toggle);
    vi.advanceTimersByTime(10);
    suppressReaderTap();
    vi.advanceTimersByTime(100);
    expect(toggle).not.toHaveBeenCalled();
    deferReaderBlankTap(toggle);
    vi.advanceTimersByTime(100);
    expect(toggle).not.toHaveBeenCalled();
  });
  it('cancels a queued tap when reader unmounts', () => {
    vi.advanceTimersByTime(500);
    const toggle = vi.fn();
    const cancel = deferReaderBlankTap(toggle);
    cancel();
    vi.advanceTimersByTime(100);
    expect(toggle).not.toHaveBeenCalled();
  });
});
