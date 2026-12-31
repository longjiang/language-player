/**
 * The level step after switching to an L2 with no level (SPEC-127 entry points).
 *
 * Web parity: `/[l1]/[l2]/level-setup`. The same component serves onboarding —
 * both ask one question and offer the test as the escape hatch.
 */

import { ScreenHelp } from '@/components/docs/ContextHelp';
import React, { useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { baseCode } from '@langplayer/utils';
import { setLevelTestReturnTo } from '@/lib/level-test';
import { supportsLevelTest } from '@langplayer/shared';
import { useLanguage } from '@/contexts/LanguageContext';
import { useProgress } from '@/hooks/use-progress';
import { useT } from '@/hooks/use-t';
import { LevelPicker } from '@/components/settings/LevelPicker';
import { Button, buttonTextClass } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';

export default function LevelSetupScreen() {
  const insets = useSafeAreaInsets();
  const t = useT();
  const { l1Lang, l2Lang } = useLanguage();
  const l2Code = baseCode(l2Lang.code);
  const { level, setLevel } = useProgress(l2Code);
  const [selected, setSelected] = useState<number | undefined>(level);

  // The level arrives from the server after mount on a fresh device; show it
  // without ever overriding a choice the learner has already made.
  useEffect(() => {
    setSelected((prev) => (prev === undefined ? level : prev));
  }, [level]);

  const finish = () => router.replace('/(tabs)/(media)/dashboard' as never);

  return (
    <View
      className="flex-1 bg-background px-5"
      style={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }}
    >
      <View className="self-end"><ScreenHelp /></View>
      <View className="flex-1 justify-center">
        <Text className="text-center text-2xl font-semibold text-foreground">
          {t('level_setup.title')}
        </Text>
        <Text className="mt-2 text-center text-sm text-muted-foreground">
          {t('msg.set_level_for_recommendations', { l2: l2Lang.name })}
        </Text>

        <View className="mt-6">
          <LevelPicker
            l2Code={l2Code}
            value={selected}
            onChange={(next) => {
              setSelected(next);
              setLevel(next);
            }}
            t={t}
          />
        </View>

        {supportsLevelTest(l2Code) && (
          <Pressable
            className="mt-3 items-center"
            onPress={() => {
              void setLevelTestReturnTo('/(tabs)/(media)/dashboard').then(() =>
                router.push('/(tabs)/(vocab)/level-test' as never),
              );
            }}
            accessibilityRole="button"
          >
            <Text className="text-sm text-primary underline">{t('level_test.cta_profile')}</Text>
          </Pressable>
        )}
      </View>

      <View className="gap-2">
        <Button onPress={finish} disabled={selected === undefined}>
          <Text className={buttonTextClass('default')}>{t('action.save')}</Text>
        </Button>
        <Button variant="ghost" onPress={finish}>
          <Text className={buttonTextClass('ghost')}>{t('action.skip')}</Text>
        </Button>
      </View>
    </View>
  );
}
