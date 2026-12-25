import { makeMobileSnippet } from '@/lib/saved-source-navigation';
import React from 'react';
import { View, Text } from 'react-native';
import type { WordListWord } from '@langplayer/shared';
import { DictionaryEntryCard } from '@/components/dictionary/DictionaryEntryCard';
import { useGlyphLang } from '@/hooks/use-glyph-lang';

/**
 * Cards fill the grid cell they sit in, so every card in a row shares the
 * row's height (SPEC-126 § Grid). A stable object keeps the style prop from
 * changing identity on every render.
 */
const FILL_CELL = { flexGrow: 1 } as const;

interface WordListCardProps {
  word: WordListWord;
  l1Code: string;
  l2Code: string;
  onPress: (word: WordListWord) => void;
}

/**
 * One word on the Word List grid (SPEC-126 § Word card).
 *
 * The card *is* the saved-words card: the same `DictionaryEntryCard` compact
 * variant, fed by the entry the endpoint already resolved. `hideSourceName` /
 * `hideGoogleImages` make it a word card rather than a dictionary
 * advertisement — no dictionary name, Bing Images only (ADR-0046's
 * 2026-12-04 amendment).
 *
 * `entry` is typed nullable, but the endpoint only indexes headwords its
 * dictionary has; the fallback is for a row whose entry disappeared between
 * indexing and the request.
 */
export function WordListCard({ word, l1Code, l2Code, onPress }: WordListCardProps) {
  // SPEC-080 Rule 10 (mobile parity): tag the fallback's phonetic reading.
  const glyphLang = useGlyphLang(l2Code);
  if (!word.entry) {
    return (
      <View className="rounded-xl border border-border bg-card px-4 py-3">
        <Text className="text-lg font-bold text-foreground" numberOfLines={1}>
          {word.head}
        </Text>
        {!!word.pronunciation && (
          <Text className="mt-0.5 text-sm text-muted-foreground font-ipa" numberOfLines={1} lang={glyphLang}>
            {word.pronunciation}
          </Text>
        )}
      </View>
    );
  }

  return (
    <DictionaryEntryCard
      entry={word.entry}
      variant="compact"
      l2Code={l2Code}
      l1Code={l1Code}
      onPress={() => onPress(word)}
      saveContext={{ source:makeMobileSnippet('dictionary'), form: word.head, text: word.head, textTitle: '' }}
      hideSourceName
      hideGoogleImages
      rootStyle={FILL_CELL}
    />
  );
}
