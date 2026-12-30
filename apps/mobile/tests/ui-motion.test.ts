// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useReducedMotion, useUiMotion } from '../hooks/use-ui-motion';

const os = vi.hoisted(() => ({
  read: vi.fn<() => Promise<boolean>>(),
  subscribe: vi.fn(),
  remove: vi.fn(),
  stop: vi.fn(),
  timing: vi.fn(),
}));

vi.mock('react-native', () => ({
  AccessibilityInfo: {
    isReduceMotionEnabled: os.read,
    addEventListener: os.subscribe,
  },
  Animated: {
    Value: class {
      constructor(public current: number) {}
      setValue(value: number) { this.current = value; }
    },
    timing: os.timing,
  },
  Easing: { quad: 'quad', in: () => 'in', out: () => 'out' },
}));

afterEach(() => { cleanup(); vi.resetAllMocks(); });

it('starts static and gives preference changes priority over a stale OS read', async () => {
  let resolve!: (value: boolean) => void;
  os.read.mockReturnValue(new Promise(done => { resolve = done; }));
  os.subscribe.mockReturnValue({ remove: os.remove });
  const first = renderHook(useReducedMotion);
  const second = renderHook(useReducedMotion);
  expect(first.result.current).toBe(true);
  expect(os.subscribe).toHaveBeenCalledOnce();
  expect(os.read).toHaveBeenCalledOnce();
  const changed = os.subscribe.mock.calls[0]![1];
  act(() => changed(false));
  await act(async () => resolve(true));
  expect(second.result.current).toBe(false);
  first.unmount();
  expect(os.remove).not.toHaveBeenCalled();
  second.unmount();
  expect(os.remove).toHaveBeenCalledOnce();
});

it('interrupts native motion immediately and keeps the final state when motion is reduced', async () => {
  os.read.mockResolvedValue(false);
  os.subscribe.mockReturnValue({ remove: os.remove });
  os.timing.mockReturnValue({ start: vi.fn(), stop: os.stop });
  const { result, rerender } = renderHook(
    (open: boolean) => useUiMotion(0, open ? 1 : 0, open ? 150 : 100),
    { initialProps: false },
  );
  await act(async () => { await Promise.resolve(); });
  rerender(true);
  expect(os.timing).toHaveBeenLastCalledWith(result.current, {
    duration: 150, easing: 'out', toValue: 1, useNativeDriver: true,
  });
  os.stop.mockClear();
  os.timing.mockClear();
  act(() => os.subscribe.mock.calls[0]![1](true));
  expect(os.stop).toHaveBeenCalledOnce();
  expect(result.current).toMatchObject({ current: 1 });
  rerender(false);
  expect(result.current).toMatchObject({ current: 0 });
  expect(os.timing).not.toHaveBeenCalled();
});
