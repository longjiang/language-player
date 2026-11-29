import React, { useMemo, useState } from 'react';
import { Image, View } from 'react-native';
import { createAssetResolver, type ImageMapStimulus } from '@langplayer/textbooks';
import { ASSET_BASE_URL } from '@/lib/asset-url';
import { useLanguage } from '@/contexts/LanguageContext';
import { TokenizedText } from '@/components/TokenizedText';
import { useTextbookTask } from './task-provider';
import { BlankField } from './BlankField';

/**
 * An image with interactive blanks and their labels positioned over it.
 *
 * A ➊'s map is drawn **without** city names or `( )` brackets: each leader line ends where
 * its name belongs, and a pin carries the name and the blank that answers it. The label is
 * far-end anchored — the group is right-aligned at the line's end, so the blank sits
 * nearest the line and the name to its left, and no group can run off the right edge of
 * the image.
 *
 * A label is tokenized L2 text, so a word can be looked up before it is answered; the
 * blank is the compact `cell` printing the workbook gives a picture-set answer. The
 * brackets were the workbook's; the cell is its own affordance and does not need them.
 *
 * Pin coordinates are percentages of the image, and the image is laid out at the ratio the
 * content declares (`aspectRatio`) so `onLayout` can convert those percentages into points.
 * Positioning RN children by percentage strings is unreliable across platforms, so the
 * measured size is used explicitly.
 */
export function ImageMap({ map }: { map: ImageMapStimulus }) {
  const ctx = useTextbookTask();
  const { l2Lang } = useLanguage();
  const resolve = useMemo(() => createAssetResolver(ASSET_BASE_URL), []);
  const [broken, setBroken] = useState(false);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const blanks = ctx?.task.blanks ?? {};

  if (broken) {
    // A missing map must not hide the exercise: the labels and blanks still render in a
    // list so the task stays answerable.
    return (
      <View className="flex-row flex-wrap gap-x-5 gap-y-3 rounded-lg border border-border bg-muted/20 p-4">
        {map.pins.map((pin) => {
          const blank = blanks[pin.blankId];
          if (!blank) return null;
          return (
            <View key={pin.blankId} className="flex-row items-center gap-1.5">
              {pin.label ? (
                <TokenizedText
                  text={pin.label}
                  l2Code={l2Lang.code}
                  inline
                  inlineFontSize={14}
                />
              ) : null}
              <BlankField blank={blank} variant="cell" />
            </View>
          );
        })}
      </View>
    );
  }

  return (
    <View className="overflow-hidden rounded-lg border border-border bg-muted/20">
      <View
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          setSize({ width, height });
        }}
      >
        <Image
          source={{ uri: resolve(map.image) }}
          accessible
          accessibilityLabel={map.alt ?? ''}
          resizeMode="contain"
          style={{ width: '100%', aspectRatio: map.aspectRatio ?? 640 / 400 }}
          onError={() => setBroken(true)}
        />

        {size &&
          map.pins.map((pin) => {
            const blank = blanks[pin.blankId];
            if (!blank) return null;
            return (
              <View
                key={pin.blankId}
                style={{
                  position: 'absolute',
                  // Right edge at the leader line's end; the group grows leftwards, which
                  // keeps the right-edge pins (北京, 上海, 哈尔滨) inside the frame.
                  right: size.width - (pin.x / 100) * size.width,
                  // Clamped so a label whose line ends right at the top or bottom edge is
                  // not half-clipped by the frame's `overflow-hidden`.
                  top: Math.max(20, Math.min(size.height - 20, (pin.y / 100) * size.height)),
                  // Half the group's height, so its centre sits on the line's end.
                  transform: [{ translateY: -20 }],
                }}
                className="flex-row items-center gap-1.5"
              >
                {pin.label ? (
                  // A chip, not bare text: a label that lands on the map has to stay
                  // readable against the greens, and a look-up must still reach the word.
                  <View className="rounded bg-background/90 px-1.5 py-0.5">
                    <TokenizedText
                      text={pin.label}
                      l2Code={l2Lang.code}
                      inline
                      inlineFontSize={14}
                    />
                  </View>
                ) : null}
                <BlankField blank={blank} variant="cell" />
              </View>
            );
          })}
      </View>
    </View>
  );
}
