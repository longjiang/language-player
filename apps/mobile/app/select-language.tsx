/**
 * Onboarding language selection screen (ADR-0017).
 *
 * Replaces the two-screen select-l1 → select-l2 flow with a single
 * responsive LanguagePicker. Shows the welcome title and redirects
 * to the main tabs on confirmation.
 */

import React from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { LanguagePicker } from '@/components/LanguagePicker';
import { e2e } from '@/lib/e2e';
import { log } from '@/lib/logger';
import { readLevelForGate } from '@/hooks/use-progress-level';

export default function SelectLanguageScreen() {
  const { setL1Lang, setL2Lang } = useLanguage();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();

  async function handleConfirm(l1: string, l2: string) {
    await setL1Lang(l1);
    await setL2Lang(l2);
    // The level drives the video filter, hard-word highlighting and review
    // ordering, so a language with no level gets asked once before the tabs.
    const { level, source } = await readLevelForGate(l2, { authenticated: !!user });
    log('[LP Mobile] [level-gate] onboarding confirm', { l1, l2, level, source });
    if (level === undefined) {
      router.replace('/level-setup' as any);
      return;
    }
    // Land on the Dashboard (SPEC-146) after onboarding, not the bare tabs stack.
    router.replace('/(tabs)/(media)/dashboard' as any);
  }

  return (
    <View
      className="flex-1 bg-background"
      style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
      {...e2e('select-language-screen')}
    >
      <LanguagePicker
        onConfirm={handleConfirm}
        showTitle
        variant="fullscreen"
      />
    </View>
  );
}
