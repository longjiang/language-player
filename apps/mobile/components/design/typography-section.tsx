import React from 'react';
import { Text, View } from 'react-native';
import { useT } from '@/hooks/use-t';
import {
  VISUAL_RUBY_SAMPLE,
  VISUAL_SAMPLE_SENTENCES,
  remToPx,
  typography,
} from '@langplayer/shared';
import { RubyText } from '@/components/RubyText';
import { useMobileRubyColors } from '@/lib/ruby-layout';
import {
  READER_DEFAULT_LEADING,
  readerLeadingPx,
} from '@/lib/reader-layout';

const TYPE_SCALE = [
  { id: 'xs', className: 'text-xs' },
  { id: 'sm', className: 'text-sm' },
  { id: 'base', className: 'text-base' },
  { id: 'lg', className: 'text-lg' },
  { id: 'xl', className: 'text-xl' },
  { id: '2xl', className: 'text-2xl' },
  { id: '3xl', className: 'text-3xl' },
  { id: '4xl', className: 'text-4xl' },
  { id: '5xl', className: 'text-5xl' },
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
  const rubyColors = useMobileRubyColors();
  const baseFontPx = remToPx(typography.fontSize.base);
  const baseLeading = readerLeadingPx(0, READER_DEFAULT_LEADING);
  const readingSize = Math.max(8, Math.round(baseFontPx * 0.55));

  return (
    <View>
      <Text className="self-start text-xl font-bold text-foreground">
        {t('label.typography')}
      </Text>
      <View className="mt-4 gap-3">
        {TYPE_SCALE.map((step) => (
          <View
            key={step.id}
            className="rounded-xl border border-border bg-card p-4"
          >
            <View className="flex-row flex-wrap items-baseline justify-between gap-2">
              <Text
                className={`${step.className} font-medium text-foreground`}
              >
                {VISUAL_SAMPLE_SENTENCES[0].text}
              </Text>
              <Text className="rounded-md bg-highlight/40 px-2 py-1 text-xs font-semibold text-highlight-foreground">
                {step.className}
              </Text>
            </View>
            <Text className="mt-2 font-mono text-xs text-muted-foreground">
              font-size: {remToPx(typography.fontSize[step.id])}px ·{' '}
              {t('label.line_height')}:{' '}
              {remToPx(typography.lineHeightForStep[step.id])}px{' '}
              (×{(remToPx(typography.lineHeightForStep[step.id]) / remToPx(typography.fontSize[step.id])).toFixed(2)})
            </Text>
          </View>
        ))}
      </View>

      <View className="mt-6 rounded-xl border border-border bg-card p-4">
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
          <View className="mt-3">
            <View className="flex-row items-end">
              <RubyText
                segment={{
                  text: VISUAL_RUBY_SAMPLE.text,
                  reading: VISUAL_RUBY_SAMPLE.reading,
                }}
                reserveReadingSlot
                readingSize={readingSize}
                rubyPull={0.5}
                baseLeading={baseLeading}
                textStyle={{ fontSize: baseFontPx, lineHeight: baseLeading }}
                colorHex={rubyColors.foreground}
                readingColorHex={rubyColors.mutedForeground}
                fallbackBaseClassName="text-foreground"
                fallbackReadingClassName="text-muted-foreground"
              />
            </View>
            <Text className="text-[10px] text-muted-foreground">
              ja · ruby · reader leading {baseLeading}px
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
}
