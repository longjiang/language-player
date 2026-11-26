import React, { useMemo, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { createAssetResolver } from '@langplayer/textbooks';
import { ASSET_BASE_URL } from '@/lib/asset-url';
import { TokenizedText } from '@/components/TokenizedText';
import { useLanguage } from '@/contexts/LanguageContext';
import { useT } from '@/hooks/use-t';

/** The caption's size, so an inline tokenized label keeps the tile's own type scale. */
const LABEL_FONT_SIZE = 14;

/**
 * One picture in a picture set: the picture, its letter and its label — a pickable option
 * in the dialog at a blank, or a plain tile in the printed reference grid.
 *
 * Extracted because two surfaces show the same picture — the reference grid the workbook
 * prints (E ➊/➋'s vocabulary), and the dialog a blank opens (SPEC-095 §Picture choices) —
 * and the fallback behaviour is the part that must not drift between them: a picture that
 * fails to load degrades to a labelled tile, and carries an **inline retry** that re-requests
 * just that image (SPEC-095 §States). In the dialog the tile stays pickable either way,
 * because the letter is the answer; on the reference grid it is not a control at all.
 *
 * **The label is tokenized, and therefore sits outside the pick button.** These captions
 * are the exercise's vocabulary — `请到检票口检票`, `请在安全白线内通行` — so a student has to
 * be able to tap a word and read what it means. A token inside the button would take the
 * tap for the dictionary *and* pick the letter, changing the answer as a side effect of
 * looking a word up. Splitting them keeps the two intentions apart — the picture picks,
 * the caption teaches — and the button still carries the whole label as its accessible
 * name, so nothing is lost to a screen reader.
 *
 * `inline` with `inlineFontSize`, because the ruby and definition paths render tokens
 * inside `View`s that a parent `Text`'s size cannot reach.
 */
export function PictureOptionTile({
  item,
  selected,
  disabled,
  used,
  interactive = true,
  onPick,
}: {
  /**
   * The option as a tile shows it: `letter` is what a pick records — a `pictureSet`'s letter, or
   * a bank's own item — and `image` is optional, because a bank's options may be words alone.
   */
  item: { letter: string; label: string; image?: string };
  /** The current answer names this option. */
  selected?: boolean;
  disabled?: boolean;
  /**
   * Another blank has already used this option, and the bank does not allow reuse. Dimmed and
   * struck through, still tappable — the same treatment the pool gave a spent word, because a
   * student may be moving an answer from one blank to another.
   */
  used?: boolean;
  /**
   * Whether the tile is a control. The dialog's options are; E ➊/➋'s printed vocabulary is
   * not — it shows the picture and its caption to learn from, and has nothing to choose.
   * Defaults to true so every existing pick site stays a pick site.
   */
  interactive?: boolean;
  onPick?: (letter: string) => void;
}) {
  const t = useT();
  const { l2Lang } = useLanguage();
  const resolve = useMemo(() => createAssetResolver(ASSET_BASE_URL), []);
  const [broken, setBroken] = useState(false);
  // A different URI is what makes RN Image fetch again rather than reuse the failure.
  const [retryToken, setRetryToken] = useState(0);

  // An option with no picture at all is not a failed load: it shows its label and offers no
  // retry, because there is nothing to re-request.
  const hasPicture = Boolean(item.image);
  const url = item.image ? resolve(item.image) : '';
  const uri = retryToken === 0 ? url : `${url}${url.includes('?') ? '&' : '?'}retry=${retryToken}`;
  const placeholder = broken || !hasPicture;

  /** The picture (or its labelled fallback), shared by the pickable and reference tiles. */
  const pictureContents = (
    <View className="aspect-[4/3] w-full items-center justify-center overflow-hidden">
      {placeholder ? (
        // RN allows a nested Pressable, so the retry lives with the fallback. In the dialog
        // the tile stays pickable either way: the letter is the answer.
        <Pressable
          onPress={() => {
            if (!hasPicture) return;
            setBroken(false);
            setRetryToken((n) => n + 1);
          }}
          disabled={!hasPicture}
          accessibilityRole={hasPicture ? 'button' : undefined}
          accessibilityLabel={t('action.retry')}
          className="items-center gap-1 px-2"
        >
          <Text className="text-center text-xs text-muted-foreground">{item.label}</Text>
          {hasPicture ? <Text className="text-xs text-primary">{t('action.retry')}</Text> : null}
        </Pressable>
      ) : (
        <Image
          source={{ uri }}
          // `contain`, never `cover`: the sets mix aspect ratios (a wide plane, a tall
          // scooter), and a cropped option is a different picture from the one the answer
          // names. The box keeps its size and the picture letterboxes inside it.
          resizeMode="contain"
          className="h-full w-full"
          onError={() => setBroken(true)}
        />
      )}
    </View>
  );

  return (
    <View className="relative h-full">
      <View
        // `h-full` and `justify-between`: the dialog wraps its choices into rows, and a row's
        // tiles must share its height — a two-line statement next to one-line ones otherwise
        // leaves the short ones as visibly smaller boxes. Writing at the top, statement at the
        // bottom, so a row's text lines up however many lines each option takes.
        className={`h-full gap-1.5 justify-between rounded-lg border p-2 ${
          selected ? 'border-primary bg-primary/10' : 'border-border bg-card'
        } ${used ? 'opacity-60' : ''}`}
      >
        {/* A picture tile is a picture that picks, with its caption outside the button. A
            label-only option — every bank except B ➌'s photographed seat classes — has no
            picture to be the button, so the letter chip is: the statement stays tokenized text
            beside it, where a word can be looked up without picking the option.

            A reference tile (E ➊/➋'s printed vocabulary) is the same picture and caption
            without a control: there is nothing there to pick. */}
        {hasPicture ? (
          interactive ? (
            <Pressable
              onPress={() => onPick?.(item.letter)}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityState={{ selected: !!selected, disabled: !!disabled }}
              accessibilityLabel={`${item.label ? `${item.letter}. ${item.label}` : item.letter}`}
              className="w-full overflow-hidden rounded bg-muted/50"
            >
              {pictureContents}
            </Pressable>
          ) : (
            <View className="w-full overflow-hidden rounded bg-muted/50">{pictureContents}</View>
          )
        ) : interactive ? (
          <Pressable
            onPress={() => onPick?.(item.letter)}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityState={{ selected: !!selected, disabled: !!disabled }}
            accessibilityLabel={`${item.label ? `${item.letter}. ${item.label}` : item.letter}`}
            className={`self-start rounded border px-2 py-0.5 ${selected ? 'border-primary bg-primary/10' : 'border-border'}`}
          >
            <Text className="text-sm font-semibold text-primary">{item.letter}</Text>
          </Pressable>
        ) : (
          <View className="self-start rounded border border-border px-2 py-0.5">
            <Text className="text-sm font-semibold text-primary">{item.letter}</Text>
          </View>
        )}

        <View className="flex-row flex-wrap items-baseline gap-x-1">
          {/* The letter is part of the button's accessible name; here it is the caption's
              marker, matching what the workbook prints beside the picture. */}
          {hasPicture ? <Text className="text-sm font-semibold text-primary">{item.letter}</Text> : null}
          {/* A spent option is dimmed (the tile carries `opacity-60`); React Native has no
              inherited strike-through for tokenized text, so the dim is the marker here. */}
          <TokenizedText
            text={item.label}
            l2Code={l2Lang.code}
            inline
            inlineFontSize={LABEL_FONT_SIZE}
          />
        </View>
      </View>
    </View>
  );
}
