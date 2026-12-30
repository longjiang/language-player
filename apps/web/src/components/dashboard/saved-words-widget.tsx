'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { BookOpen } from 'lucide-react';
import {
  dashboardWordColumns,
  decomposeWordId,
  type DictionaryEntry,
  type SavedLexicalItemRecord,
} from '@langplayer/shared';
import { lowestEntryLevel, resolveSavedEntries } from '@langplayer/utils';
import { useLanguage } from '@/providers/language-provider';
import { useSavedWordsContext } from '@/providers/saved-words-provider';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import { PYTHON_API_URL } from '@/lib/api-url';
import {
  buildEntryRouteWithList,
  savedWordToNavItem,
  setWordListNav,
} from '@/lib/word-list-navigation';

import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetMessage, WidgetSignInState, WidgetSkeleton } from './widget-state';
import { shortLevelLabel } from './level-badge';
import { levelBgClass } from '@/lib/level-colors';
import { cn } from '@/lib/utils';
import type { DashboardWidgetProps } from './widget-types';

function useSavedEntries(l2Code: string, words: readonly SavedLexicalItemRecord[]) {
  const [entries, setEntries] = useState(new Map<string, DictionaryEntry>());
  const key = JSON.stringify(words.map(word => ({
    id: word.id,
    text: word.forms?.[0] || word.context?.form || word.id,
  })));
  useEffect(() => {
    const controller = new AbortController();
    void resolveSavedEntries(JSON.parse(key), l2Code, PYTHON_API_URL, controller.signal, setEntries);
    return () => controller.abort();
  }, [key, l2Code]);
  return entries;
}

/** Saved Words — words left, short level badge right, total count as a badge. */
export function SavedWordsWidget({ size }: DashboardWidgetProps) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const { status } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const { getSavedWords, loaded } = useSavedWordsContext();
  const l2Code = baseCode(l2.code);
  const allWords = useMemo(() => getSavedWords(l2Code), [getSavedWords, l2Code]);
  const signedIn = status === 'authenticated';
  const listHref = `/${l1.code}/${l2.code}/saved-words`;
  const exploreHref = `/${l1.code}/${l2.code}/explore`;
  const doubled = size?.cols === 2 && size?.rows === 2;
  const columns = dashboardWordColumns(allWords.map(w => w.forms?.[0] || ''), doubled);
  const wordsPerPage = columns * (doubled ? 4 : 3);
  // The count is personal data: only show it once the signed-in store has
  // settled, never in the signed-out/sign-in state.
  const countBadge = loaded && signedIn ? (
    <span
      aria-label={t('dashboard.saved_words_count', { count: allWords.length })}
      title={t('dashboard.saved_words_count', { count: allWords.length })}
      className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold tabular-nums text-muted-foreground"
    >
      {allWords.length}
    </span>
  ) : undefined;

  return (
    <DashboardWidgetShell
      id="saved-words"
      title={t('title.saved_words')}
      titleHref={listHref}
      icon={BookOpen}
      badge={countBadge}
      badgeInline
      bodyClassName="px-1.5 pb-1.5"
    >
      {status === 'loading' || (signedIn && !loaded) ? (
        <WidgetSkeleton variant="grid" columns={columns} rows={doubled ? 4 : 3} />
      ) : !signedIn ? (
        <WidgetSignInState
          compact
          onSignIn={() => router.push(`/login?callbackUrl=${encodeURIComponent(pathname)}`)}
        />
      ) : allWords.length === 0 ? (
        <WidgetMessage
          compact
          icon={BookOpen}
          message={t('msg.no_saved_words')}
          action={{ label: t('action.save_words_from_explore'), href: exploreHref }}
        />
      ) : (
        <WidgetCarousel
          items={allWords}
          stateKey={`saved-words:${l2Code}`}
          ariaLabel={t('title.saved_words')}
          itemsPerPage={wordsPerPage}
          renderPage={(pageItems) => (
            <SavedWordsPage columns={columns} words={pageItems} doubled={doubled} allWords={allWords} />
          )}
        />
      )}
    </DashboardWidgetShell>
  );
}

function SavedWordsPage({ columns, words, doubled, allWords }: {
  words: readonly SavedLexicalItemRecord[];
  columns: number;
  doubled: boolean;
  allWords: SavedLexicalItemRecord[];
}) {
  const { l1, l2 } = useLanguage();
  const l2Code = baseCode(l2.code);
  const entries = useSavedEntries(l2Code, words);
  return (
    <div
      className={cn(
        'grid h-full min-h-0 gap-1.5 py-1',
        allWords.length > words.length ? 'px-7' : 'px-1',
        doubled ? 'grid-rows-4' : 'grid-rows-3',
        columns === 3 ? 'grid-cols-3' : columns === 2 ? 'grid-cols-2' : 'grid-cols-1',
      )}
    >
      {words.map((word) => {
        const decomposed = decomposeWordId(word.id, l2Code);
        const entry = entries.get(word.id);
        const head = entry?.head || (word.forms?.[0] ?? word.context?.form ?? word.id);
        const href = decomposed
          ? buildEntryRouteWithList(l1.code, l2.code, decomposed.dict, decomposed.id, word.id)
          : `/${l1.code}/${l2.code}/dictionary?q=${encodeURIComponent(head)}`;
        const level = entry ? lowestEntryLevel([entry]) : null;
        const hint = doubled ? (entry?.pronunciation || entry?.definitions?.[0]) : undefined;
        const badge = level != null ? shortLevelLabel(level, l2Code) : null;
        return (
          <Link
            key={word.id}
            href={href}
            title={badge ? `${head} — ${badge}` : head}
            aria-label={badge ? `${head} — ${badge}` : head}
            onClick={() =>
              setWordListNav(
                allWords.map((item) => savedWordToNavItem(item, l2Code)),
                word.id,
                'saved',
              )
            }
            className="flex min-h-0 min-w-0 items-center justify-between gap-1 overflow-hidden rounded-md border border-border bg-muted/40 px-1.5 text-xs font-medium text-foreground motion-safe:transition-colors motion-safe:ease-out hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight-foreground"
          >
            <span className="min-w-0 flex-1 text-start">
                <bdi lang={l2.code} className="block truncate text-sm font-semibold">{head}</bdi>
                {hint && <bdi className="block truncate text-xs text-muted-foreground">{hint}</bdi>}
              </span>
            {level != null && badge && (
              <span
                className={cn(
                  'shrink-0 rounded px-1 py-0.5 text-[11px] font-semibold leading-none text-primary-foreground',
                  levelBgClass(level),
                )}
              >
                {badge}
              </span>
            )}
          </Link>
        );
      })}
    </div>
  );
}
