import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated } from 'react-native';
import { useColorScheme } from 'nativewind';
import { createReaderOverlayTimer, semanticColorsForMobile } from '@langplayer/shared';

export function useReaderOverlayForeground() {
  const { colorScheme } = useColorScheme();
  return semanticColorsForMobile(colorScheme === 'dark' ? 'dark' : 'light').foreground;
}

export function useReaderOverlay(scope: string | undefined, chromeVisible: boolean) {
  const token = useMemo(() => ({ scope }), [scope]);
  const [revealedToken, setRevealedToken] = useState<typeof token>();
  const [screenReader, setScreenReader] = useState(false);
  const opacity = useRef(new Animated.Value(1)).current;
  const timer = useMemo(() => createReaderOverlayTimer(visible => {
    setRevealedToken(visible ? token : undefined);
  }), [token]);
  useEffect(() => timer.cancel, [timer]);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isScreenReaderEnabled().then(enabled => { if (active) setScreenReader(enabled); });
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', setScreenReader);
    return () => { active = false; subscription.remove(); };
  }, []);
  const shown = scope === undefined || chromeVisible || screenReader || revealedToken === token;
  useEffect(() => {
    const animation = Animated.timing(opacity, { toValue: shown ? 1 : 0, duration: 220, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [opacity, shown]);
  return { shown, opacity, reveal: timer.reveal };
}
