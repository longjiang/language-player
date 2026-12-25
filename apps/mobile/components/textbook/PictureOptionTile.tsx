import { makeMobileSnippet } from '@/lib/saved-source-navigation';
import React, { useMemo, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { createAssetResolver } from '@langplayer/textbooks';
import { ASSET_BASE_URL } from '@/lib/asset-url';
import { TokenizedText } from '@/components/TokenizedText';
import { useLanguage } from '@/contexts/LanguageContext';
import { useT } from '@/hooks/use-t';

/** The option's size, so an inline tokenized word keeps the tile's own type scale. */
const LABEL_FONT_SIZE = 14;

/**
 * One option in a picture set or a dialog bank: its picture (when it has one), its letter
 * and its label — a pickable option in the dialog at a blank, or a plain tile in the
 * printed reference grid.
 *
 * Extracted because two surfaces show the same option — the reference grid the workbook
 * prints (E ➊/➋'s vocabulary), and the dialog a blank opens (SPEC-095 §Picture choices) —
 * and the fallback behaviour is the part that must not drift between them: a picture that
 * fails to load degrades to a labelled tile, and carries an **inline retry** that
 * re-requests just that image (SPEC-095 §States). In the dialog the tile stays pickable
 * either way, because the letter is the answer; on the reference grid it is not a control
 * at all.
 *
 * **The whole tile picks; a token only looks up.** A pictured option's card is one
 * control — the picture, the letter and the space around them all choose it — and its
 * tokenized caption sits inside it. A token is its own pressable, so tapping a word opens
 * the dictionary without answering; every other part of the card answers. The card is not
 * `disabled` in a read-only dialog for the same reason: a disabled Pressable would swallow
 * the caption's look-ups.
 *
 * A bank with no pictures does not come here at all: its options are one per row
 * (`TextOptionRow`), with a bordered marker as the only control. The word-tile branch below
 * is the fallback for a *mixed* bank — one whose `optionImages` covers only some items — so
 * a text-only item in a pictured bank still renders as a single tile instead of a broken
 * picture. In that fallback the word is tokenized inside the tile too, with the same
 * token-stops-the-tap rule.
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

  // An option with no picture at all is not a failed load: it shows its word and offers no
  // retry, because there is nothing to re-request.
  const hasPicture = Boolean(item.image);
  const url = item.image ? resolve(item.image) : '';
  const uri = retryToken === 0 ? url : `${url}${url.includes('?') ? '&' : '?'}retry=${retryToken}`;
  const placeholder = broken || !hasPicture;

  // The accessible name of the pick control. A word option's letter is the word itself when
  // it has no separate label, so it is not repeated.
  const pickLabel = `${item.label ? `${item.letter}. ${item.label}` : item.letter}`;

  // `h-full` and `justify-between`: the dialog wraps its choices into rows, and a row's
  // tiles must share its height — a two-line statement next to one-line ones otherwise
  // leaves the short ones as visibly smaller boxes. Writing at the top, statement at the
  // bottom, so a row's text lines up however many lines each option takes.
  const cardClass = `h-full gap-1.5 justify-between rounded-lg border p-2 ${
    selected ? 'border-primary bg-primary/10' : 'border-border bg-card'
  } ${used ? 'opacity-60' : ''}`;

  /** The word option's content: a bold letter marker when there is a label, plus the word. */
  const wordContents = (
    <View className="flex-row flex-wrap items-baseline gap-x-1">
      {/* The letter is part of the accessible name, so it is decoration here rather than a
          second reading of it. */}
      {item.label ? (
        <Text className="text-sm font-semibold text-primary" aria-hidden>
          {item.letter}
        </Text>
      ) : null}
      {/* A spent option is dimmed (the tile carries `opacity-60`); React Native has no
          inherited strike-through for tokenized text, so the dim is the marker here. */}
      <TokenizedText ctx={{source:makeMobileSnippet('textbook')}}
        text={item.label || item.letter}
        l2Code={l2Lang.code}
        inline
        inlineFontSize={LABEL_FONT_SIZE}
      />
    </View>
  );

  // A word option's only border is the tile's. The word is tokenized inside it — a token is
  // its own pressable, so looking a word up never reaches the pick control around it.
  if (!hasPicture) {
    if (!interactive) {
      return (
        <View className="relative h-full">
          <View className={cardClass}>{wordContents}</View>
        </View>
      );
    }

    return (
      <View className="relative h-full">
        <Pressable
          // No `disabled` prop: the tile keeps a live pressable around the tokenized word
          // so the word stays tappable for the dictionary. The pick is ignored instead,
          // and the accessibility state still announces the option as disabled.
          onPress={disabled ? undefined : () => onPick?.(item.letter)}
          accessibilityRole="button"
          accessibilityState={{ selected: !!selected, disabled: !!disabled }}
          accessibilityLabel={pickLabel}
          className={cardClass}
        >
          {wordContents}
        </Pressable>
      </View>
    );
  }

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

  /** The card's content: the picture, then the letter and its tokenized caption. */
  const tileContents = (
    <>
      <View className="w-full overflow-hidden rounded bg-muted/50">{pictureContents}</View>
      <View className="flex-row flex-wrap items-baseline gap-x-1">
        {/* The letter is part of the control's accessible name; here it is the caption's
            marker, matching what the workbook prints beside the picture. */}
        <Text className="text-sm font-semibold text-primary" aria-hidden>
          {item.letter}
        </Text>
        {/* A spent option is dimmed (the tile carries `opacity-60`); React Native has no
            inherited strike-through for tokenized text, so the dim is the marker here. */}
        <TokenizedText ctx={{source:makeMobileSnippet('textbook')}}
          text={item.label}
          l2Code={l2Lang.code}
          inline
          inlineFontSize={LABEL_FONT_SIZE}
        />
      </View>
    </>
  );

  return (
    <View className="relative h-full">
      {/* The whole card is the control — the picture, the letter and the blank space around
          them — so a student does not have to hit the image itself. The caption is inside
          it, and each token is its own pressable, so a look-up never picks.

          A reference tile (E ➊/➋'s printed vocabulary) is the same picture and caption
          without a control: there is nothing there to pick. */}
      {interactive ? (
        <Pressable
          // `disabled` is deliberately not passed: a disabled Pressable swallows the
          // caption's token taps, which would make a worked-example tile's words
          // unlookupable. The pick is ignored instead.
          onPress={disabled ? undefined : () => onPick?.(item.letter)}
          accessibilityRole="button"
          accessibilityState={{ selected: !!selected, disabled: !!disabled }}
          accessibilityLabel={pickLabel}
          className={cardClass}
        >
          {tileContents}
        </Pressable>
      ) : (
        <View className={cardClass}>{tileContents}</View>
      )}
    </View>
  );
}
