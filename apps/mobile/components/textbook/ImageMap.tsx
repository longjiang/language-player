import { makeMobileSnippet } from '@/lib/saved-source-navigation';
import React, { useMemo, useState } from 'react';
import { Image, View, type ViewStyle } from 'react-native';
import { createAssetResolver, type ImageMapStimulus } from '@langplayer/textbooks';
import { ASSET_BASE_URL } from '@/lib/asset-url';
import { useLanguage } from '@/contexts/LanguageContext';
import { TokenizedText } from '@/components/TokenizedText';
import { useTextbookTask } from './task-provider';
import { BlankField } from './BlankField';

/**
 * An image with interactive blanks and their labels positioned over it.
 *
 * A ➊'s map is drawn **without** city names, `( )` brackets or leader lines: it is the
 * country and ten dots. A pin carries the dot's name and the blank that answers it, and
 * `placement` says which side of the dot the pair goes on — above, below, or to the right —
 * so a label can be kept where there is room instead of pinned to a line that a narrow
 * screen squeezes.
 *
 * A label is tokenized L2 text, so a word can be looked up before it is answered; the
 * blank is the compact `cell` printing the workbook gives a picture-set answer. The
 * brackets were the workbook's; the cell is its own affordance and does not need them.
 *
 * Pin coordinates are percentages of the image, and the image is laid out at the ratio the
 * content declares (`aspectRatio`) so `onLayout` can convert those percentages into points.
 * Positioning RN children by percentage strings is unreliable across platforms, so the
 * measured size is used explicitly. A group placed above or below is given a fixed width
 * and centred on the dot; the label is at most three characters, so one width fits all.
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
                <TokenizedText ctx={{source:makeMobileSnippet('textbook')}}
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
            const placement = pin.placement ?? 'above';
            const dotX = (pin.x / 100) * size.width;
            const dotY = (pin.y / 100) * size.height;
            // A fixed box for the above/below placements, so centring needs no measurement;
            // the widest label is three characters, which fits with slack.
            const groupWidth = 120;
            const style: ViewStyle =
              placement === 'right'
                ? { position: 'absolute', left: dotX + 10, top: dotY - 17 }
                : {
                    position: 'absolute',
                    left: dotX - groupWidth / 2,
                    // 10px clear of the dot; the group is ~34px tall (a one-line label with
                    // its ruby), so `above` starts one group-height plus the gap higher.
                    top: placement === 'below' ? dotY + 10 : dotY - 44,
                    width: groupWidth,
                  };

            return (
              <View
                key={pin.blankId}
                style={style}
                className="flex-row items-center justify-center gap-1.5"
              >
                {pin.label ? (
                  // A chip, not bare text: a label that lands on the map has to stay
                  // readable against the greens, and a look-up must still reach the word.
                  <View className="rounded bg-background/90 px-1.5 py-0.5">
                    <TokenizedText ctx={{source:makeMobileSnippet('textbook')}}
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
