import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  beginNativeMenu,
  endNativeMenu,
  isNativeMenuTapSuppressed,
} from './menu-tap-guard';

describe('menu tap guard', () => {
  let clock = 0;

  beforeEach(() => {
    // Move forward between tests: the guard's suppression deadline is module
    // state and must not carry over into the next test's clock.
    clock += 1_000_000;
    vi.useFakeTimers();
    vi.setSystemTime(clock);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('suppresses while a menu is open and for a window after it closes', () => {
    const id = {};
    expect(isNativeMenuTapSuppressed()).toBe(false);

    beginNativeMenu(id);
    expect(isNativeMenuTapSuppressed()).toBe(true);

    endNativeMenu(id, 400);
    expect(isNativeMenuTapSuppressed()).toBe(true);

    vi.advanceTimersByTime(401);
    expect(isNativeMenuTapSuppressed()).toBe(false);
  });

  it('stops suppressing when the only open menu unmounts', () => {
    const id = {};
    beginNativeMenu(id);
    endNativeMenu(id, 0);
    vi.advanceTimersByTime(1);
    expect(isNativeMenuTapSuppressed()).toBe(false);
  });
});
