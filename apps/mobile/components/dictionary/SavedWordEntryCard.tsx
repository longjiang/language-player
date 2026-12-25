import React, { useEffect, useMemo } from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { useT } from '@/hooks/use-t';
import { resolveSavedEntrySnapshot, type DictionaryEntry, type SavedWordContext } from '@langplayer/shared';
import type { SavedWordMeta } from '@/contexts/SavedWordsContext';
import { DictionaryEntryCard } from '@/components/dictionary/DictionaryEntryCard';
import { CompactSavedWordContext } from './CompactSavedWordContext';
import { SavedWordBookmark } from './SavedWordBookmark';
import { ICON_MUTED } from '@/lib/theme-colors';
import { log } from '@/lib/logger';
import type { SrsReviewStatus } from '@langplayer/utils';

/**
 * The card fills the grid cell it sits in, so every card in a row shares the
 * row's height (SPEC-126 § Grid). Same opt-in as `WordListCard`.
 */
const FILL_CELL = { flexGrow: 1 } as const;

interface SavedWordEntryCardProps {
  word: SavedWordMeta;
  l1Code: string;
  l2Code: string;
  /**
   * Review status resolved once by the page's SRS store — passed down so each
   * card does not mount its own `useSrs()` / `GET /srs` (ADR-0040 § one-time
   * hydration). `null` means "looked up, no card".
   */
  srsStatus?: SrsReviewStatus;
  /** Called when the card is tapped (navigates to entry detail page). */
  onClick: () => void;
  /** Called when the user removes the word from saved words. */
  onRemove?: () => void;
}

/**
 * A single saved word on the saved-words page — the full DictionaryEntryCard
 * (compact variant) built from the lazily-enriched entry, with the saved word's
 * metadata (date/source/context) surfaced on the card. Mirrors the web
 * SavedWordEntryCard.
 *
 * Records that haven't been enriched yet render as a minimal head card with a
 * spinner; unresolvable records fall back to a head + remove row.
 */
export function SavedWordEntryCard({
  word,
  l1Code,
  l2Code,
  srsStatus,
  onClick,
  onRemove,
}: SavedWordEntryCardProps) {
  const t = useT();

  // Diagnostic at LOG_LEVEL=3: a card mount is not free (SRS hydration, TTS
  // voice enumeration), so the grid must keep card identity stable when a
  // sibling is removed. Pair these lines to see whether that holds.
  useEffect(() => {
    log('[SavedWords] card mount', word.id);
    return () => log('[SavedWords] card unmount', word.id);
  }, [word.id]);

  const head = word.head || word.forms?.[0] || word.id;
  const savedSnapshot = useMemo(() => resolveSavedEntrySnapshot(word.id, l2Code, word.entrySnapshot), [word.id, l2Code, word.entrySnapshot]);
  const entry = word.canonicalEntry ?? savedSnapshot?.entry ?? null;
  const entryL1 = word.canonicalEntry ? word.canonicalEntryL1 : savedSnapshot?.l1;
  const fallbackLanguage = entryL1 && entryL1 !== l1Code ? entryL1 : null;

  // Normalize the enriched entry's id to the saved word's id so the card's
  // bookmark state + saved-metadata lookup (keyed on entry.id) stay tied to
  // the saved record (matches web's fetchSavedWordEntry normalization).
  // Keep the entry object's identity when the ids already match: a fresh
  // object each render re-runs the card's per-entry effects and defeats the
  // memoized subtrees for no benefit.
  const entryForCard = useMemo<DictionaryEntry | null>(() => {
    if (!entry) return null;
    return entry.id === word.id ? entry : { ...entry, id: word.id };
  }, [entry, word.id]);

  const hasContext = !!(word.context && (word.context as unknown as SavedWordContext).form);
  const safeCtx: SavedWordContext | undefined =
    word.context && hasContext
      ? (word.context as unknown as SavedWordContext)
      : { form: head, text: head, textTitle: '' };

  const latest=word.instances?.at(-1);
  const displayContext=latest?.context??(word.context as SavedWordContext|undefined);
  const compactContext=displayContext?.text?<CompactSavedWordContext context={displayContext} l2Code={l2Code} form={latest?.form ?? word.forms?.[0] ?? head}
    date={latest?.timestamp??word.date??(word.savedAt?Date.parse(word.savedAt):undefined)}/>:null;
  // Not yet enriched — loading placeholder while a lookup is in flight.
  // Known-unresolvable records (offline + online both missed) render a plain
  // head + remove row instead of spinning forever.
  if (!entryForCard && word.unresolvable) {
    return (
      <View className="rounded-xl border border-border bg-card p-4" style={FILL_CELL}>
        <View className="flex-row items-center gap-2">
          <Text className="flex-1 text-lg font-bold text-muted-foreground/60" numberOfLines={1}>
            {head}
          </Text>
          {onRemove && (
            <Pressable onPress={onRemove} className="rounded p-1" accessibilityLabel={t('action.remove_from_saved')}>
              <SavedWordBookmark saved size={20} />
            </Pressable>
          )}
        </View>
        {compactContext}
      </View>
    );
  }

  if (!entryForCard) {
    return (
      <View className="rounded-xl border border-border bg-card p-4" style={FILL_CELL}>
        <View className="flex-row items-center gap-2">
          <Text className="flex-1 text-lg font-bold text-muted-foreground/60" numberOfLines={1}>
            {head}
          </Text>
          <ActivityIndicator size="small" color={ICON_MUTED} />
        </View>
        {compactContext}
        {onRemove && (
          <View className="mt-2 flex-row items-center justify-end">
            <Pressable onPress={onRemove} className="rounded p-1" accessibilityLabel={t('action.remove_from_saved')}>
              <SavedWordBookmark saved size={20} />
            </Pressable>
          </View>
        )}
      </View>
    );
  }

  return (
    <View style={FILL_CELL}>
    {(word.canonicalEntryRecovered || savedSnapshot?.recovered) && <Text className="text-xs text-muted-foreground">{t('review.recovered_definition')}</Text>}
    {fallbackLanguage && <Text className="text-xs text-muted-foreground">{fallbackLanguage.toUpperCase()}</Text>}
    <DictionaryEntryCard
      entry={entryForCard}
      variant="compact"
      l2Code={l2Code}
      l1Code={l1Code}
      saveContext={safeCtx}
      onPress={onClick}
      hideSourceName
      hideGoogleImages
      srsStatus={srsStatus}
      rootStyle={FILL_CELL}
    />
    </View>
  );
}
