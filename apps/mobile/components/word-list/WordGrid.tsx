import React from 'react';
import { View } from 'react-native';
import { cn } from '@/lib/utils';

/**
 * One row of a word-card grid (SPEC-126 § Grid).
 *
 * The saved-words grid and the Word List used to build their rows separately,
 * each doing its own column arithmetic. SPEC-126 requires equal-height cards
 * per row on both clients; the saved-words grid never passed the card the
 * `flexGrow` opt-in and kept a ragged bottom edge next to a long definition.
 * Both grids now go through this component, so the layout rule lives in one
 * place:
 *
 * - every cell is `flex: 1`, so a row divides the width evenly whatever the
 *   content (no `width: 50%` + `gap` overflow);
 * - the row's cells stretch to the tallest cell (flex-row's default
 *   `alignItems: 'stretch'`), and the card itself fills that height because
 *   the card components opt in with `rootStyle={{ flexGrow: 1 }}`;
 * - trailing empty cells are rendered as spacers, so a last row with a single
 *   card keeps its column width instead of stretching across the screen.
 *
 * `children` must contain exactly one card per cell, each with a stable `key`.
 */
interface WordGridRowProps {
  numColumns: number;
  children: React.ReactNode;
  /** Layout overrides (the categories view nests rows inside a bordered card). */
  className?: string;
}

export function WordGridRow({ numColumns, children, className }: WordGridRowProps) {
  // `Children.toArray` already drops null/undefined children; it also gives
  // every remaining card its own stable key.
  const cards = React.Children.toArray(children);
  const emptyCells = Math.max(0, numColumns - cards.length);

  return (
    <View
      className={cn('mb-3 flex-row px-4', className)}
      style={{ gap: numColumns > 1 ? 8 : 0 }}
    >
      {cards.map((card, index) => (
        <View
          // Prefer the card's own key so a re-chunked row does not depend on
          // the position of the card inside it.
          key={(React.isValidElement(card) && card.key) || `cell-${index}`}
          style={{ flex: 1, minWidth: 0 }}
        >
          {card}
        </View>
      ))}
      {Array.from({ length: emptyCells }, (_, index) => (
        <View key={`empty-${index}`} style={{ flex: 1 }} />
      ))}
    </View>
  );
}

/**
 * Stable FlatList key for a grid row. Position-derived keys (`row-3`) make
 * every later row change identity when an earlier one disappears, which
 * unmounts and remounts every card below it — and a card mount is not free
 * (SRS hydration, TTS voice enumeration). Key on the row's first item instead.
 */
export function wordGridRowKey(primaryKey: string | undefined, index: number): string {
  return primaryKey ? `row-${primaryKey}` : `row-index-${index}`;
}

/** Split a flat word list into grid rows of at most `numColumns` cards. */
export function chunkWordGridRows<T>(items: readonly T[], numColumns: number): T[][] {
  const rows: T[][] = [];
  for (let index = 0; index < items.length; index += numColumns) {
    rows.push(items.slice(index, index + numColumns));
  }
  return rows;
}
