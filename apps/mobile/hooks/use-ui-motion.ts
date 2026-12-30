import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Animated, Easing } from 'react-native';

// Start static until the platform answers. Share one native listener between
// mounted overlays, including those rendered outside the navigation tree.
const listeners = new Set<() => void>();
let reduced = true;
let subscription: ReturnType<typeof AccessibilityInfo.addEventListener> | undefined;

function update(value: boolean) {
  if (value === reduced) return;
  reduced = value;
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!subscription) {
    let changed = false;
    const current = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      changed = true;
      update(value);
    });
    subscription = current;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (!changed && current === subscription) update(value);
    }).catch(() => { /* Keep the static fallback if the OS is unavailable. */ });
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      subscription?.remove();
      subscription = undefined;
      reduced = true;
    }
  };
}

const getSnapshot = () => reduced;
export function useReducedMotion() {
  return useSyncExternalStore(subscribe, getSnapshot);
}

export const motionMs = { feedback: 150, panel: 200, exit: 100 } as const;

/** Animate only opacity and transforms. Interrupt cleanly on dismissal or a
 * preference change. Do not replay an entrance after the OS query resolves. */
export function useUiMotion(from: number, to: number, duration: number,
  { onFinish, curve = 'surface' }: { onFinish?: () => void; curve?: 'surface' | 'native' } = {}) {
  const reduce = useReducedMotion();
  const [value] = useState(() => new Animated.Value(reduce ? to : from));
  const settled = useRef<number | null>(reduce ? to : from);
  const finish = useRef(onFinish);
  const notified = useRef(false);
  useLayoutEffect(() => { finish.current = onFinish; }, [onFinish]);
  useLayoutEffect(() => {
    function complete() {
      settled.current = to;
      if (notified.current) return;
      notified.current = true;
      finish.current?.();
    }
    // A closing portal can remount at a breakpoint with zero progress.
    if (settled.current === to) return complete();
    notified.current = false;
    if (reduce) {
      value.setValue(to);
      return complete();
    }
    settled.current = null;
    let active = true;
    const animation = Animated.timing(value, {
      toValue: to,
      duration,
      easing: curve === 'native' ? undefined
        : duration === motionMs.exit ? Easing.in(Easing.quad) : Easing.out(Easing.quad),
      useNativeDriver: true,
      isInteraction: false,
    });
    animation.start(({ finished }) => {
      if (!active || !finished) return;
      complete();
    });
    return () => {
      active = false;
      animation.stop();
    };
  }, [curve, duration, reduce, to, value]);
  return value;
}

/** Opt in only when the owner can keep its content intact during a user
 * dismissal. Navigation, confirmations and external unmounts stay immediate. */
export function useDismissal(open: boolean, onClose: () => void) {
  const [closing, setClosing] = useState(false);
  useLayoutEffect(() => { if (!open) setClosing(false); }, [open]);
  const dismiss = useCallback(() => setClosing(true), []);
  return { closing, dismiss, onClose };
}

export type Dismissal = ReturnType<typeof useDismissal>;
export type SurfaceKind = 'dialog' | 'dictionary' | 'sheet';

/** Mount inside the portal so the first frame is attached to the native view.
 * One progress value keeps opacity and transforms in sync while content loads. */
export function useSurfaceMotion(kind: SurfaceKind, dismissal?: Dismissal) {
  const closing = dismissal?.closing;
  const enter = kind === 'dialog' ? motionMs.feedback : motionMs.panel;
  const progress = useUiMotion(0, closing ? 0 : 1, closing ? motionMs.exit : enter,
    { onFinish: closing ? dismissal.onClose : undefined });
  return useMemo(() => {
    const from = (start: number, end: number) =>
      progress.interpolate({ inputRange: [0, 1], outputRange: [start, end] });
    if (kind === 'sheet') {
      return { opacity: progress, transform: [{ translateY: from(36, 0) }] };
    }
    if (kind === 'dictionary') {
      // Grow from the fixed top edge. Never measure or animate the changing height.
      return { opacity: progress, transformOrigin: 'center top',
        transform: [{ translateY: from(12, 0) }, { scale: from(0.94, 1) }] };
    }
    return { opacity: progress, transform: [{ scale: from(0.98, 1) }] };
  }, [progress, kind]);
}

/** One native loop per mounted placeholder. A sequence would schedule each
 * half-cycle on JS, competing with tokenization and virtualized lists. */
export function useLoadingPulse(kind: 'reader' | 'dictionary' = 'reader') {
  const reduce = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(0));
  const opacity = useMemo(() => progress.interpolate({
    inputRange: [0, 0.5, 1],
    // The card starts solid as its parent fades in. Preserve the reader's
    // original 650 ms half-cycle for loading text and translation bars.
    outputRange: kind === 'dictionary' ? [1, 0.5, 1] : [0.4, 1, 0.4],
  }), [progress, kind]);
  useEffect(() => {
    if (reduce) return;
    progress.setValue(0);
    const loop = Animated.loop(Animated.timing(progress, {
      toValue: 1, duration: kind === 'dictionary' ? 2000 : 1300,
      easing: Easing.linear, useNativeDriver: true, isInteraction: false,
    }));
    loop.start();
    return () => loop.stop();
  }, [progress, reduce, kind]);
  return reduce ? 1 : opacity;
}
