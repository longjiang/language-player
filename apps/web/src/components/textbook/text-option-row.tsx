'use client';

import React from 'react';
import { Check } from 'lucide-react';
import { TextbookTokenizedText as TokenizedText } from './textbook-tokenized-text';
import { useLanguage } from '@/providers/language-provider';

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
 * hover-highlighted, and carrying the option's full wording as its accessible name.
 *
 * `used` follows the tile's rule: another blank has spent the option and the bank does not
 * allow reuse, so it is dimmed and struck through but still pickable — the student may be
 * moving the answer from one blank to the other.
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
  const { l2 } = useLanguage();
  // A bank with `optionLabels` prints a marker (letter, or a short item) and a statement;
  // without them the item *is* the statement, so the marker is a check box instead of a
  // letter that would merely repeat the text.
  const hasMarker = Boolean(item.label);
  const pickLabel = hasMarker ? `${item.letter}. ${item.label}` : item.letter;

  return (
    <div
      data-used={used ? 'true' : undefined}
      className={`flex items-start gap-3 rounded-md px-1 py-1 ${used ? 'opacity-60' : ''}`}
    >
      <button
        type="button"
        // Nothing is picked in a read-only (worked-example) dialog, but the row stays
        // rendered so the student can read what the given answer was chosen from. Like the
        // tile, it is `aria-disabled` rather than `disabled`: the statement beside it must
        // stay lookable, and the tap is simply ignored.
        onClick={disabled ? undefined : () => onPick?.(item.letter)}
        aria-pressed={selected}
        aria-disabled={disabled ? true : undefined}
        aria-label={pickLabel}
        className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border text-sm font-semibold transition-colors ${
          selected ? 'border-primary bg-primary/10 text-primary' : 'border-border text-foreground'
        } ${
          disabled
            ? 'cursor-default'
            : 'cursor-pointer hover:border-primary hover:bg-primary/10 hover:text-primary'
        }`}
      >
        {hasMarker ? (
          item.letter
        ) : (
          // An unlettered option's marker is its checkbox: empty until chosen, then a check.
          <Check className={`h-4 w-4 ${selected ? '' : 'opacity-0'}`} aria-hidden />
        )}
      </button>

      <span
        className={`min-w-0 flex-1 text-sm leading-relaxed ${
          used ? 'text-muted-foreground line-through' : 'text-foreground'
        }`}
      >
        <TokenizedText text={item.label || item.letter} l2Code={l2.code} inline />
      </span>
    </div>
  );
}
