import { useUiMotion } from '@/hooks/use-ui-motion';
import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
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
  const opacity = useUiMotion(1, shown ? 1 : 0, 220, { curve: 'native' });
  return { shown, opacity, reveal: timer.reveal };
}
