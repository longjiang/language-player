import { motionMs, useDismissal, useUiMotion } from '@/hooks/use-ui-motion';
import React, { useState, useEffect } from 'react';
import { View, Text, Animated } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { router, useSegments } from 'expo-router';
import { ChevronDown } from 'lucide-react-native';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useResponsive } from '@/hooks/use-responsive';
import * as Dialog from '@/components/ui/dialog';
import { LanguagePicker } from '@/components/LanguagePicker';
import { usePalette } from '@/hooks/use-palette';
import { log } from '@/lib/logger';
import { readLevelForGate, readStoredLevels } from '@/hooks/use-progress-level';

import { mobileRedirectTarget } from '@/lib/dashboard-navigation';

/** True when the user is on a page that stays put for the new pair. */
function stayTarget(segments: string[]): string | null {
  return mobileRedirectTarget(segments);
}

export function LanguageSwitcher() {
  const { l1Lang, l2Lang, setL1Lang, setL2Lang } = useLanguage();
  const { user } = useAuth();
  const segments = useSegments();
  const colors = usePalette();
  const { isMd } = useResponsive();
  const [open, setOpen] = useState(false);
  const [storedLevels, setStoredLevels] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!open) return;
    let active = true;
    void readStoredLevels().then(levels => { if (active) setStoredLevels(levels); });
    return () => { active = false; };
  }, [open]);
  const [pickerInitialL1, setPickerInitialL1] = useState(l1Lang.code);
  const dismissal = useDismissal(open, () => setOpen(false));
  const expanded = open && !dismissal.closing;
  const spinAnim = useUiMotion(0, expanded ? 1 : 0, expanded ? motionMs.feedback : motionMs.exit);

  const spin = spinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '180deg'],
  });

  async function handleConfirm(l1: string, l2: string) {
    const l2Changed = l2 !== l2Lang.code;
    await setL1Lang(l1);
    await setL2Lang(l2);
    setOpen(false);
    // Ask once on the way into a language that has no level yet.
    const gate = l2Changed
      ? await readLevelForGate(l2, { authenticated: !!user })
      : null;
    log('[LP Mobile] [level-gate] switch', {
      from: l2Lang.code,
      to: l2,
      l2Changed,
      level: gate?.level,
      source: gate?.source,
    });
    if (l2Changed && gate?.level === undefined) {
      router.push('/level-setup' as never);
      return;
    }
    // SPEC-146: a universal page (Dashboard, Explore, Saved Words, …) stays
    // for the new pair; content pages (a video, a word entry, a reader
    // article) fall back to the dashboard. The dashboard's own widgets reload
    // with the new L2 because their data scopes include it. An L1-only change
    // keeps the user on the same page.
    if (l2Changed && !stayTarget(segments)) {
      // Content-bound page (a video, a dictionary entry, an article…): fall
      // back to the dashboard for the new pair. A universal page (Dashboard,
      // Explore, Saved Words, Review, …) stays put and re-renders from the
      // language state change above, exactly like web's pickRedirectTarget.
      router.replace('/(tabs)/(media)/dashboard' as any);
    }
  }

  function handleOpen() {
    setPickerInitialL1(l1Lang.code);
    setStoredLevels({});
    setOpen(true);
  }

  return (
    <View className="min-w-0 shrink">
      <Pressable onPress={handleOpen} accessibilityRole="button" accessibilityLabel={l2Lang.name}
        accessibilityState={{ expanded: open }} testID="header-language-switcher"
        className="min-h-11 min-w-11 flex-row items-center justify-center gap-1 rounded-lg px-1.5 active:bg-muted">
        <Text className="shrink text-sm font-semibold text-foreground" numberOfLines={1}>
          {l2Lang.name}
        </Text>
        <Animated.View style={{ transform: [{ rotate: spin }] }}>
          <ChevronDown size={14} color={colors.mutedForeground} />
        </Animated.View>
      </Pressable>

      {/* Single dialog — same LanguagePicker as onboarding */}
      <Dialog.Root open={open} onOpenChange={next => next ? setOpen(true) : dismissal.dismiss()}>
        <Dialog.Portal dismissal={dismissal}>
          {isMd ? (
            /* Web parity: centered dialog on wide screens (apps/web uses DialogContent). */
            <Dialog.Content className="max-h-[90%] px-4 pb-4 pt-1">
              <LanguagePicker
                initialL1={pickerInitialL1}
                initialL2={l2Lang.code}
                onConfirm={handleConfirm}
                onDismiss={dismissal.dismiss}
                showClose
                variant="dialog"
                storedLevels={storedLevels}
              />
            </Dialog.Content>
          ) : (
            /* Phone/split-view: bottom sheet. */
            <Dialog.SheetContent className="pt-1">
              <LanguagePicker
                initialL1={pickerInitialL1}
                initialL2={l2Lang.code}
                onConfirm={handleConfirm}
                onDismiss={dismissal.dismiss}
                showClose
                variant="dialog"
                storedLevels={storedLevels}
              />
            </Dialog.SheetContent>
          )}
        </Dialog.Portal>
      </Dialog.Root>
    </View>
  );
}
