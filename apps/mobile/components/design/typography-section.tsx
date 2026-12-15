import React from 'react';
import { Text, View } from 'react-native';
import { useT } from '@/hooks/use-t';
import {
  VISUAL_SAMPLE_SENTENCES,
  remToPx,
  typography,
} from '@langplayer/shared';

const TYPE_SCALE = [
  { id: 'xs', className: 'text-xs' },
  { id: 'sm', className: 'text-sm' },
  { id: 'base', className: 'text-base' },
  { id: 'lg', className: 'text-lg' },
  { id: '2xl', className: 'text-2xl' },
] as const;

function writingDirection(lang: string): 'rtl' | 'ltr' {
  return lang === 'ar' ? 'rtl' : 'ltr';
}

/**
 * Typography section: the type scale with the px values from the shared
 * tokens, plus multi-script line samples. React Native cannot query computed
 * styles, so the applied values come from the shared size/line-height map.
 */
export function TypographySection() {
  const t = useT();

  return (
    <View>
      <Text className="text-xl font-semibold text-foreground">
        {t('label.typography')}
      </Text>
      <View className="mt-4 gap-3">
        {TYPE_SCALE.map((step) => (
          <View
            key={step.id}
            className="rounded-md border border-border px-3 py-2"
          >
            <View className="flex-row flex-wrap items-baseline justify-between gap-2">
              <Text
                className={`${step.className} font-medium text-foreground`}
              >
                {VISUAL_SAMPLE_SENTENCES[0].text}
              </Text>
              <Text className="text-xs text-muted-foreground">
                {step.className}
              </Text>
            </View>
            <Text className="mt-1 font-mono text-[11px] text-muted-foreground">
              font-size: {remToPx(typography.fontSize[step.id])}px ·{' '}
              {t('label.line_height')}:{' '}
              {remToPx(typography.lineHeightForStep[step.id])}px
            </Text>
          </View>
        ))}
      </View>

      <View className="mt-6">
        <Text className="text-sm font-semibold text-foreground">
          {t('label.sample')}
        </Text>
        <View className="mt-2 gap-2">
          {VISUAL_SAMPLE_SENTENCES.map((sample) => (
            <Text
              key={sample.id}
              className="text-base text-foreground"
              style={{
                writingDirection: writingDirection(sample.lang),
                textAlign: sample.lang === 'ar' ? 'right' : 'left',
              }}
            >
              {sample.text}
            </Text>
          ))}
        </View>
      </View>
    </View>
  );
}
