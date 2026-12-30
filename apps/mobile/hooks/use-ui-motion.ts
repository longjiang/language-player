import { useEffect, useState, useSyncExternalStore } from 'react';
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

/** Animate only opacity and transforms. Interrupt cleanly on dismissal or a
 * preference change. Do not replay an entrance after the OS query resolves. */
export function useUiMotion(from: number, to: number, duration: number) {
  const reduce = useReducedMotion();
  const [value] = useState(() => new Animated.Value(reduce ? to : from));
  useEffect(() => {
    if (reduce) {
      value.setValue(to);
      return;
    }
    const animation = Animated.timing(value, {
      toValue: to,
      duration,
      easing: duration === 100 ? Easing.in(Easing.quad) : Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [duration, reduce, to, value]);
  return value;
}
