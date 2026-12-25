import { makeMobileSnippet } from '@/lib/saved-source-navigation';
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { TokenizedText } from '@/components/TokenizedText';
import { useLanguage } from '@/contexts/LanguageContext';
import { ICON_PRIMARY } from '@/lib/theme-colors';

/** The option's size, so an inline tokenized statement keeps the row's own type scale. */
const LABEL_FONT_SIZE = 14;

/**
 * One text option in the blank-choice dialog, as a row: a bordered pick control and the
 * tokenized statement beside it.
 *
 * The dialog used to render a word option as one bordered tile with its word inside, which
 * made the whole statement the pick target: tapping a word to look it up and answering with
 * that option were the same gesture, and a student comparing seven statements could not
 * study their wording without choosing one. Splitting the row fixes both — the marker is
 * the only thing that picks, and everything to its right is ordinary tokenized L2 text, so
 * a token opens the dictionary and cannot reach the pick control.
 *
 * **The marker is the option's letter when the bank names one** (B ➏'s A–G statements, B ➊'s
 * a–f train types) and a check box when the bank's item *is* the word and has no separate
 * marker (B ➋'s 快 / 免费Wi-Fi / 充电口 / 新). In both cases it is the only control: bordered,
 * pressed-highlighted, and carrying the option's full wording as its accessible name.
 *
 * `used` follows the tile's rule: another blank has spent the option and the bank does not
 * allow reuse, so it is dimmed but still pickable — the student may be moving the answer
 * from one blank to the other. (React Native has no inherited strike-through for tokenized
 * text, so the dim is the marker on this platform.)
 */
export function TextOptionRow({
  item,
  selected,
  disabled,
  used,
  onPick,
}: {
  /**
   * The option as the dialog shows it: `letter` is what a pick records — a bank item's letter,
   * or the word itself when the bank has no separate marker — and `label` is the statement
   * beside it (empty when the item is already the word).
   */
  item: { letter: string; label: string };
  /** The current answer names this option. */
  selected?: boolean;
  /** The dialog is a worked example being read, so picking does nothing. */
  disabled?: boolean;
  /** Another blank has spent this option, and the bank does not allow reuse. */
  used?: boolean;
  onPick?: (letter: string) => void;
}) {
  const { l2Lang } = useLanguage();
  // A bank with `optionLabels` prints a marker (letter, or a short item) and a statement;
  // without them the item *is* the statement, so the marker is a check box instead of a
  // letter that would merely repeat the text.
  const hasMarker = Boolean(item.label);
  const pickLabel = hasMarker ? `${item.letter}. ${item.label}` : item.letter;

  return (
    <View className={`flex-row items-start gap-3 rounded-md px-1 py-1 ${used ? 'opacity-60' : ''}`}>
      <Pressable
        // No `disabled` prop: a read-only dialog still shows the choice that was given, and
        // the statement beside the marker must stay tappable for the dictionary. The pick is
        // ignored instead, and the accessibility state still announces the option as disabled.
        onPress={disabled ? undefined : () => onPick?.(item.letter)}
        accessibilityRole="button"
        accessibilityState={{ selected: !!selected, disabled: !!disabled }}
        accessibilityLabel={pickLabel}
        hitSlop={8}
        className={`mt-0.5 h-8 w-8 items-center justify-center rounded-md border ${
          selected ? 'border-primary bg-primary/10' : 'border-border'
        } ${disabled ? '' : 'active:bg-primary/10'}`}
      >
        {hasMarker ? (
          <Text
            className={`text-sm font-semibold ${selected ? 'text-primary' : 'text-foreground'}`}
          >
            {item.letter}
          </Text>
        ) : (
          // An unlettered option's marker is its check box: empty until chosen, then a check.
          <Check size={16} color={selected ? ICON_PRIMARY : 'transparent'} />
        )}
      </Pressable>

      <View className="flex-1">
        <TokenizedText ctx={{source:makeMobileSnippet('textbook')}}
          text={item.label || item.letter}
          l2Code={l2Lang.code}
          inline
          inlineFontSize={LABEL_FONT_SIZE}
        />
      </View>
    </View>
  );
}
