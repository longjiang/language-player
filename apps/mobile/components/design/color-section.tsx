import React from 'react';
import { Text, View } from 'react-native';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import {
  VISUAL_STATE_LABEL_KEYS,
  VISUAL_STATE_PAIRS,
  VISUAL_STATES,
  pairUsesRawColor,
  resolveVisualPair,
  rgbToHex,
  type VisualStatePair,
  type VisualTheme,
} from '@langplayer/shared';

function classHint(pair: VisualStatePair): string {
  return [pair.foreground.asClass, pair.background.asClass]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Color section: every required mobile state pair with its current rendered
 * colors, computed WCAG ratio, and pass/fail result. The theme follows the
 * app's color scheme (the Workbench does not change it).
 */
export function ColorSection({ theme }: { theme: VisualTheme }) {
  const t = useT();
  const { l1Lang } = useLanguage();
  const pairs = VISUAL_STATE_PAIRS.filter((pair) => pair.platform === 'mobile');

  return (
    <View style={{ direction: l1Lang.direction }}>
      <Text className="self-start text-xl font-semibold text-foreground">{t('label.color')}</Text>
      <Text className="mt-1 self-start text-xs text-muted-foreground">
        {t('label.contrast_ratio')} · WCAG 2.1 AA (4.5:1 / 3:1)
      </Text>
      <View className="mt-4 gap-5">
        {VISUAL_STATES.map((state) => {
          const statePairs = pairs.filter((pair) => pair.state === state.id);
          if (statePairs.length === 0) return null;

          return (
            <View key={state.id}>
              <Text className="self-start text-base font-semibold text-foreground">
                {t(VISUAL_STATE_LABEL_KEYS[state.id])}
              </Text>
              <View className="mt-2 gap-1">
                {statePairs.map((pair) => {
                  const resolved = resolveVisualPair(pair, theme);
                  const raw = pairUsesRawColor(pair);
                  return (
                    <View
                      key={pair.id}
                      className="flex-row flex-wrap items-center gap-2 rounded-md border border-border px-3 py-2"
                    >
                      <View
                        className="h-8 w-16 items-center justify-center rounded px-2"
                        style={{ backgroundColor: rgbToHex(resolved.background) }}
                      >
                        <Text
                          className="font-mono text-xs"
                          style={{ color: rgbToHex(resolved.foreground) }}
                        >
                          Aa
                        </Text>
                      </View>
                      <View className="min-w-0 flex-1">
                        <Text className="self-start text-xs text-muted-foreground">
                          {pair.label}
                        </Text>
                        <Text
                          className="self-start text-xs text-foreground"
                          numberOfLines={1}
                        >
                          {classHint(pair)}
                        </Text>
                      </View>
                      <View className="items-end">
                        <Text className="font-mono text-xs text-foreground">
                          {resolved.ratio.toFixed(2)}:1
                        </Text>
                        <Text className="text-[10px] text-muted-foreground">
                          ≥ {resolved.required}:1
                        </Text>
                      </View>
                      <Text
                        accessibilityLabel={
                          resolved.passes ? t('label.passed') : t('label.failed')
                        }
                        className={
                          resolved.passes
                            ? 'text-foreground'
                            : 'text-destructive'
                        }
                      >
                        {resolved.passes ? '✓' : '✗'}
                      </Text>
                      {raw ? (
                        <Text className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                          {t('label.raw_color')}
                        </Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}
