import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { router } from 'expo-router';
import { BookOpen } from 'lucide-react-native';
import {
  dashboardWordColumns,
  decomposeWordId,
  type SavedLexicalItemRecord,
} from '@langplayer/shared';
import { getCachedEntryById, getCachedEntries, enqueueLookupWords } from '@langplayer/utils';
import { baseCode } from '@langplayer/utils';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useSavedWordsContext, type SavedWordMeta } from '@/contexts/SavedWordsContext';
import { useDictionaryContext } from '@/contexts/DictionaryContext';
import { useT } from '@/hooks/use-t';
import { PYTHON_API_URL } from '@/lib/api-url';
import { levelBgClass } from '@/lib/level-colors';
import {
  resolveSavedWordLevels,
  shortLevelLabel,
  sortSavedWordsNewestFirst,
} from '@/lib/dashboard-format';
import { log } from '@/lib/logger';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetMessage, WidgetSignInState, WidgetSkeleton } from './widget-state';
import type { DashboardWidgetProps } from './widget-types';

function toRecord(word: SavedWordMeta): SavedLexicalItemRecord {
  return {
    id: word.id,
    forms: word.forms?.length ? word.forms : [word.head ?? word.id],
    date: typeof word.date === 'number' ? word.date : 0,
    context: word.context as unknown as SavedLexicalItemRecord['context'],
    instances: word.instances as unknown as SavedLexicalItemRecord['instances'],
  };
}

/**
 * Resolve level badges from the shared dictionary cache with one batched
 * lookup for whatever is not cached yet (same mechanism the review page and
 * the web widget use). Saved records do not store a level themselves.
 */
function useSavedWordLevels(l2Code: string, words: readonly SavedWordMeta[]) {
  const [levels, setLevels] = useState<Record<string, number | null>>({});
  const wordKey = words.map((word) => word.id).join('|');
  const records = useMemo(() => words.map(toRecord), [words]);

  useEffect(() => {
    const initial = resolveSavedWordLevels(l2Code, records);
    setLevels(initial.known);
    if (initial.pending.length === 0) return;
    let cancelled = false;
    const lookup = initial.pending
      .map((word) => ({
        text: (word.forms ?? []).find(Boolean) || (word.context?.form as string | undefined) || word.id,
        l2Code,
      }))
      .filter((item) => item.text);
    void enqueueLookupWords(lookup, PYTHON_API_URL)
      .then(() => {
        if (cancelled) return;
        const resolved = resolveSavedWordLevels(l2Code, records).known;
        setLevels(resolved);
      })
      .catch(() => {
        // Levels are optional badges; a failed lookup leaves them off.
      });
    return () => { cancelled = true; };
  }, [l2Code, wordKey, records]);

  return levels;
}

/** Saved Words — word left, short level badge right, total count as a header badge. */
export function SavedWordsWidget({ size }: DashboardWidgetProps) {
  const { l2Lang } = useLanguage();
  const t = useT();
  const { user, loading: authLoading } = useAuth();
  const { savedWords, loaded } = useSavedWordsContext();
  const { setDetailHead, setSidebarSource, setCameFromSearch } = useDictionaryContext();
  const l2Code = baseCode(l2Lang.code);
  // Newest first, exactly like web's getSavedWords and the Saved Words page.
  const allWords = useMemo<SavedWordMeta[]>(
    () => sortSavedWordsNewestFirst(savedWords[l2Code] ?? []),
    [savedWords, l2Code],
  );
  const signedIn = !authLoading && !!user;
  const doubled = size?.cols === 2 && size?.rows === 2;
  const columns = dashboardWordColumns(allWords.map(w => w.head || w.forms?.[0] || ''), doubled);
  const wordsPerPage = columns * (doubled ? 4 : 3);
  // The count is personal data: only show it once the signed-in store has
  // settled, never in the signed-out/sign-in state.
  const countBadge = loaded && signedIn ? (
    <View
      accessibilityLabel={t('dashboard.saved_words_count', { count: allWords.length })}
      className="shrink-0 rounded-full bg-muted px-2 py-0.5"
    >
      <Text className="text-[10px] font-semibold tabular-nums text-muted-foreground">
        {allWords.length}
      </Text>
    </View>
  ) : undefined;

  const openWord = (word: SavedWordMeta) => {
    const head = word.head || word.forms?.[0] || word.id;
    const decomposed = decomposeWordId(word.id, l2Code);
    log('[LP Mobile] saved-words widget: open word', {
      id: word.id, head, decomposed, l2: l2Code,
    });
    if (!decomposed) {
      // Web parity: a saved id that cannot be resolved to dictionary + entry
      // opens a dictionary search for the head word instead of a dead entry
      // page. The mobile dictionary route's query param is `query`.
      router.push(`/(tabs)/(vocab)?query=${encodeURIComponent(head)}` as any);
      return;
    }
    setDetailHead(head);
    // Surface the saved-words list in the entry-page sidebar (like the saved
    // words screen's own row press) so prev/next stay available.
    setSidebarSource({
      kind: 'wordlist',
      source: 'saved',
      currentId: word.id,
      items: allWords.map((w) => {
        const dec = decomposeWordId(w.id, l2Code);
        return {
          id: w.id,
          head: w.head || w.forms?.[0] || w.id,
          dictionaryId: dec?.dict ?? 'unknown',
          entryId: dec?.id ?? w.id,
        };
      }),
    });
    setCameFromSearch(false);
    const safeId = word.id.replace(/,/g, '~');
    router.push(`/(tabs)/(vocab)/word/${safeId}` as any);
  };

  return (
    <DashboardWidgetShell
      id="saved-words"
      title={t('title.saved_words')}
      onTitlePress={() => router.push('/(tabs)/(vocab)/saved-words' as any)}
      icon={BookOpen}
      badge={countBadge}
      badgeInline
      bodyClassName="px-1.5 pb-1.5"
    >
      {authLoading || (signedIn && !loaded) ? (
        <WidgetSkeleton variant="grid" columns={columns} rows={doubled ? 4 : 3} />
      ) : !signedIn ? (
        <WidgetSignInState compact onSignIn={() => router.push('/login' as any)} />
      ) : allWords.length === 0 ? (
        <WidgetMessage
          compact
          icon={BookOpen}
          message={t('msg.no_saved_words')}
          action={{ label: t('action.save_words_from_explore'), onPress: () => router.push('/(tabs)/(media)' as any) }}
        />
      ) : (
        <WidgetCarousel
          items={allWords}
          stateKey={`saved-words:${l2Code}`}
          ariaLabel={t('title.saved_words')}
          itemsPerPage={wordsPerPage}
          renderPage={(pageItems) => (
            <SavedWordsPage columns={columns} words={pageItems} doubled={doubled} openWord={openWord} />
          )}
        />
      )}
    </DashboardWidgetShell>
  );
}

function SavedWordsPage({ columns, words, doubled, openWord }: {
  words: readonly SavedWordMeta[];
  columns: number;
  doubled: boolean;
  openWord: (word: SavedWordMeta) => void;
}) {
  const { l2Lang } = useLanguage();
  const l2Code = baseCode(l2Lang.code);
  const levels = useSavedWordLevels(l2Code, words);
  return (
    <View className="h-full w-full flex-row flex-wrap px-1 py-0.5">
      {words.map((word) => {
        const head = word.head || word.forms?.[0] || (word.context?.form as string | undefined) || word.id;
        const level = levels[word.id] ?? null;
        const entry = doubled ? getCachedEntryById(l2Code, word.id) ?? getCachedEntries(l2Code, head)?.find(e => e.id === word.id) : undefined;
        const hint = entry?.pronunciation || entry?.definitions?.[0];
        const badge = level != null ? shortLevelLabel(level, l2Code) : null;
        return (
          <View
            key={word.id}
            style={{ width: columns === 3 ? '33.333%' : columns === 2 ? '50%' : '100%', height: doubled ? '25%' : '33.333%' }}
            className="p-[3px]"
          >
            <Pressable
              onPress={() => openWord(word)}
              accessibilityRole="link"
              accessibilityLabel={badge ? `${head} — ${badge}` : head}
              className="flex-1 min-h-0 min-w-0 flex-row items-center justify-between gap-1 overflow-hidden rounded-md border border-border bg-muted/40 px-1.5"
            >
              <View className="min-w-0 flex-1">
                <Text className="text-sm font-semibold text-foreground" numberOfLines={1}>{head}</Text>
                {!!hint && <Text className="text-xs text-muted-foreground" numberOfLines={1}>{hint}</Text>}
              </View>
              {level != null && badge && (
                <View className={`shrink-0 rounded px-1 py-0.5 ${levelBgClass(level)}`}>
                  <Text className="text-[11px] font-semibold leading-[12px] text-primary-foreground">
                    {badge}
                  </Text>
                </View>
              )}
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}
