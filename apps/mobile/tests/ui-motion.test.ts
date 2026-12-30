// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useDismissal, useLoadingPulse, useReducedMotion, useSurfaceMotion, useUiMotion, type SurfaceKind } from '../hooks/use-ui-motion';

const os = vi.hoisted(() => ({
  read: vi.fn<() => Promise<boolean>>(),
  subscribe: vi.fn(),
  remove: vi.fn(),
  stop: vi.fn(),
  timing: vi.fn(),
  loop: vi.fn(),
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
      interpolate(config: unknown) { return config; }
    },
    timing: os.timing,
    loop: os.loop,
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
    duration: 150, easing: 'out', toValue: 1, useNativeDriver: true, isInteraction: false,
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

async function enableMotion() {
  os.read.mockResolvedValue(false);
  os.subscribe.mockReturnValue({ remove: os.remove });
  const callbacks: Array<(result: { finished: boolean }) => void> = [];
  os.timing.mockImplementation(() => ({
    start: (complete: typeof callbacks[number]) => callbacks.push(complete),
    stop: os.stop,
  }));
  // The mounted header keeps the OS preference available to new portals.
  renderHook(useReducedMotion);
  await act(async () => { await Promise.resolve(); });
  return callbacks;
}

it.each([
  ['dictionary', 200, [{ translateY: { outputRange: [12, 0] } }, { scale: { outputRange: [0.94, 1] } }]],
  ['sheet', 200, [{ translateY: { outputRange: [36, 0] } }]],
  ['dialog', 150, [{ scale: { outputRange: [0.98, 1] } }]],
] as const)('animates the %s once and closes only after its exit', async (kind, duration, transform) => {
  const callbacks = await enableMotion();
  const onClose = vi.fn();
  const { result, rerender } = renderHook(() => {
    const dismissal = useDismissal(true, onClose);
    return { style: useSurfaceMotion(kind, dismissal), dismiss: dismissal.dismiss };
  });
  expect(result.current.style).toMatchObject({ transform, opacity: { current: 0 } });
  if (kind === 'dictionary') expect(result.current.style).toHaveProperty('transformOrigin', 'center top');
  expect(os.timing).toHaveBeenCalledWith(result.current.style.opacity, {
    duration, easing: 'out', useNativeDriver: true, isInteraction: false, toValue: 1,
  });
  act(() => callbacks[0]!({ finished: true }));
  rerender(); // Content hydration and Context lookups leave the surface mounted.
  expect(os.timing).toHaveBeenCalledOnce();
  act(() => { result.current.dismiss(); result.current.dismiss(); });
  expect(onClose).not.toHaveBeenCalled();
  expect(os.timing).toHaveBeenLastCalledWith(result.current.style.opacity, {
    duration: 100, easing: 'in', useNativeDriver: true, isInteraction: false, toValue: 0,
  });
  act(() => callbacks[1]!({ finished: true }));
  expect(onClose).toHaveBeenCalledOnce();
});

it('ignores interrupted entry and old exit callbacks after unmount', async () => {
  const callbacks = await enableMotion();
  const onClose = vi.fn();
  const { result, unmount } = renderHook(() => {
    const dismissal = useDismissal(true, onClose);
    useSurfaceMotion('dictionary', dismissal);
    return dismissal;
  });
  act(() => result.current.dismiss());
  act(() => callbacks[0]!({ finished: true }));
  unmount();
  act(() => callbacks[1]!({ finished: true }));
  expect(onClose).not.toHaveBeenCalled();
  expect(os.stop).toHaveBeenCalledTimes(2);
});

it('settles an interrupted exit once when Reduce Motion is enabled', async () => {
  const callbacks = await enableMotion();
  const onClose = vi.fn();
  const { result } = renderHook(() => {
    const dismissal = useDismissal(true, onClose);
    return { style: useSurfaceMotion('sheet', dismissal), dismiss: dismissal.dismiss };
  });
  act(() => result.current.dismiss());
  act(() => os.subscribe.mock.calls[0]![1](true));
  expect(result.current.style.opacity).toMatchObject({ current: 0 });
  act(() => callbacks[1]!({ finished: true }));
  expect(onClose).toHaveBeenCalledOnce();
});

it('finishes a dismissal even if the closing surface remounts at the tablet breakpoint', async () => {
  await enableMotion();
  const onClose = vi.fn();
  const { rerender } = renderHook((kind: SurfaceKind) =>
    useSurfaceMotion(kind, { closing: true, dismiss: vi.fn(), onClose }),
    { initialProps: 'sheet' as SurfaceKind });
  rerender('dialog');
  expect(onClose).toHaveBeenCalledOnce();
  expect(os.timing).not.toHaveBeenCalled();
});

it.each([
  ['reader', 1300, [0.4, 1, 0.4]],
  ['dictionary', 2000, [1, 0.5, 1]],
] as const)('keeps the %s placeholder visible and stops the pulse under Reduce Motion', async (kind, duration, range) => {
  await enableMotion();
  const start = vi.fn();
  os.loop.mockReturnValue({ start, stop: os.stop });
  const { result } = renderHook(() => useLoadingPulse(kind));
  expect(result.current).toMatchObject({ outputRange: range });
  expect(os.timing.mock.calls[0]![1]).toMatchObject({ duration, useNativeDriver: true, isInteraction: false });
  expect(start).toHaveBeenCalledOnce();
  act(() => os.subscribe.mock.calls[0]![1](true));
  expect(os.stop).toHaveBeenCalledOnce();
  expect(result.current).toBe(1);
});

it('does not replay a static entrance when the OS answers or start a reduced exit', async () => {
  os.read.mockResolvedValue(false);
  os.subscribe.mockReturnValue({ remove: os.remove });
  const onClose = vi.fn();
  const { result } = renderHook(() => {
    const dismissal = useDismissal(true, onClose);
    return { style: useSurfaceMotion('dictionary', dismissal), dismiss: dismissal.dismiss };
  });
  await act(async () => { await Promise.resolve(); });
  expect(result.current.style.opacity).toMatchObject({ current: 1 });
  act(() => os.subscribe.mock.calls[0]![1](true));
  act(() => result.current.dismiss());
  expect(onClose).toHaveBeenCalledOnce();
  expect(result.current.style.opacity).toMatchObject({ current: 0 });
  expect(os.timing).not.toHaveBeenCalled();
});

it('keeps the native reader curve and stops an interrupted chrome slide', async () => {
  await enableMotion();
  const { result, rerender } = renderHook((shown: boolean) =>
    useUiMotion(-160, shown ? 0 : -160, 250, { curve: 'native' }), { initialProps: false });
  rerender(true);
  expect(os.timing).toHaveBeenCalledWith(result.current, {
    duration: 250, easing: undefined, useNativeDriver: true, isInteraction: false, toValue: 0,
  });
  act(() => os.subscribe.mock.calls[0]![1](true));
  expect(os.stop).toHaveBeenCalledOnce();
  expect(result.current).toMatchObject({ current: 0 });
});
