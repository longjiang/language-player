import { afterEach, expect, it, vi } from 'vitest';
import { createReaderOverlayTimer, READER_OVERLAY_IDLE_MS } from './reader-overlay-timer';

afterEach(() => vi.useRealTimers());

it('starts hidden, and inactivity is measured from the most recent reveal', () => {
  vi.useFakeTimers();
  const visibility = vi.fn();
  const timer = createReaderOverlayTimer(visibility);
  expect(visibility).not.toHaveBeenCalled();
  timer.reveal();
  vi.advanceTimersByTime(READER_OVERLAY_IDLE_MS - 1);
  timer.reveal();
  vi.advanceTimersByTime(READER_OVERLAY_IDLE_MS - 1);
  expect(visibility.mock.calls).toEqual([[true], [true]]);
  vi.advanceTimersByTime(1);
  expect(visibility.mock.calls).toEqual([[true], [true], [false]]);
});

it('cancels pending work when leaving a reader', () => {
  vi.useFakeTimers();
  const visibility = vi.fn();
  const timer = createReaderOverlayTimer(visibility);
  timer.reveal();
  timer.cancel();
  vi.advanceTimersByTime(READER_OVERLAY_IDLE_MS);
  expect(visibility.mock.calls).toEqual([[true]]);
});
