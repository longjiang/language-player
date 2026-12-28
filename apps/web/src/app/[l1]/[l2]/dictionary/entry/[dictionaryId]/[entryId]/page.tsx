'use client';
import { useStudySurface } from '@/lib/study-time';
import { snippetContext } from '@/lib/saved-source-navigation';

import { useEffect, useState, useCallback } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { useLanguage } from '@/providers/language-provider';
import { useDictionaryContext } from '@/providers/dictionary-provider';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import { PYTHON_API_URL } from '@/lib/api-url';
import { getWordListNav, savedWordToNavItem } from '@/lib/word-list-navigation';
import { useSavedWordsContext } from '@/providers/saved-words-provider';
import { log } from '@/lib/logger';
import type { DictionaryEntry } from '@langplayer/shared';
import { Loader2, AlertCircle, BookOpen } from 'lucide-react';
import { DictionaryEntryCard } from '@/components/dictionary-entry-card';
import { DictionaryEntryTabs } from '@/components/dictionary-entry-tabs';

// Remember the last entry-detail tab the user opened (localStorage) so the
// same tab opens automatically next time. 'word' is excluded — the entry
// page doesn't render the embedded Dictionary tab.
const ENTRY_TAB_KEY = 'lp-entry-tab';
const ENTRY_TAB_OPTIONS = ['examples', 'inflections', 'deepseek', 'external', 'corpus'];

/**
 * Single dictionary or LLM entry page.
 *
 * Route: /[l1]/[l2]/dictionary/entry/[dictionaryId]/[entryId]
 *
 * Renders two sibling panels (ADR 0007):
 *   - Definitions panel (head, pronunciation, meanings, classifiers, source) — DictionaryEntryCard
 *   - Tabs panel (Examples from Videos, Conjugations, DeepSeek) — DictionaryEntryTabs
 *
 * On wide screens (≥ lg), they sit side-by-side.
 * On narrow screens, they stack vertically.
 */
export default function DictionaryEntryPage() {
  const params = useParams<{
    l1: string;
    l2: string;
    dictionaryId: string;
    entryId: string;
  }>();
  const { l1, l2 } = useLanguage();
  const t = useT();
  const searchParams = useSearchParams();

  const { setDetailHead, setSidebarSource } = useDictionaryContext();
  const { getSavedWords } = useSavedWordsContext();

  const [entry, setEntry] = useState<DictionaryEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useStudySurface('dictionary',l2.code,!!entry&&!loading);

  const [activeTab, setActiveTabState] = useState<string>('examples');

  // Restore the remembered tab after mount — reading localStorage during the
  // useState initializer would mismatch the server-rendered HTML.
  useEffect(() => {
    try {
      const stored = localStorage.getItem(ENTRY_TAB_KEY);
      if (stored && ENTRY_TAB_OPTIONS.includes(stored)) {
        setActiveTabState(stored);
      }
    } catch { /* storage unavailable */ }
  }, []);

  const setActiveTab = useCallback((key: string) => {
    setActiveTabState(key);
    try {
      localStorage.setItem(ENTRY_TAB_KEY, key);
    } catch { /* private mode / storage unavailable */ }
  }, []);

  const fetchEntry = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const queryL2 = baseCode(params.l2);
      const queryL1 = params.l1;  // keep BCP 47 subtag (e.g. "zh-Hans") — backend cache is keyed by full l1
      const entryId = decodeURIComponent(params.entryId).replace(/~/g, ',');
      const url = `${PYTHON_API_URL}/dictionary/entry?l2=${queryL2}&dict=${encodeURIComponent(params.dictionaryId)}&id=${encodeURIComponent(entryId)}&l1=${queryL1}`;
      const res = await fetch(url);
      if (!res.ok) {
        setError(res.status === 404 ? t('error.entry_not_found') : `HTTP ${res.status}`);
        setLoading(false);
        return;
      }
      const data = await res.json();
      const entryData: DictionaryEntry | undefined = data.entry;
      setEntry(entryData ?? null);

      if (entryData?.head) {
        setDetailHead(entryData.head);
      }
    } catch (err: any) {
      setError(err?.message ?? 'Failed to load entry');
    }
    setLoading(false);
  }, [params.l2, params.l1, params.dictionaryId, params.entryId, t, setDetailHead]);

  useEffect(() => {
    fetchEntry();
  }, [fetchEntry]);

  // The sidebar shows the word list the user navigated here from (search
  // results, saved words, or related words). When that list is gone (a direct
  // link, a refreshed/new tab, or cleared storage) it falls back to the user's
  // saved words — ADR-0007: the sidebar is always present and its default
  // content is saved words. Also logs every dictionary nav from a wordlist.
  useEffect(() => {
    const listCurrent = searchParams.get('listCurrent');
    let nav = listCurrent ? getWordListNav() : null;

    // Fallback 1: the stored nav can be lost (opened in a new tab, storage
    // cleared, or a write race). When the tapped word is one of the user's
    // saved words, rebuild the saved-words list from the provider so the
    // sidebar still appears instead of silently disappearing.
    if (listCurrent && (!nav || nav.items.length === 0)) {
      const saved = getSavedWords(l2.code);
      if (saved.some((w) => w.id === listCurrent)) {
        nav = {
          items: saved.map((w) => savedWordToNavItem(w, l2.code)),
          currentEntryId: listCurrent,
          source: 'saved',
        };
      }
    }

    // Fallback 2 (ADR-0007): no stored list at all — the sidebar defaults to
    // the saved-words list, even when this entry wasn't opened from it (e.g.
    // reached from a video, or the list was never written). `currentEntryId`
    // stays empty when the viewed entry isn't saved, so no card is falsely
    // highlighted and prev/next stay disabled.
    if (!nav) {
      const saved = getSavedWords(l2.code);
      if (saved.length > 0) {
        nav = {
          items: saved.map((w) => savedWordToNavItem(w, l2.code)),
          currentEntryId: listCurrent && saved.some((w) => w.id === listCurrent) ? listCurrent : '',
          source: 'saved',
        };
      }
    }

    if (nav) {
      log('Dictionary nav from wordlist', {
        source: nav.source,
        count: nav.items.length,
        sidebarShown: nav.items.length > 1,
        currentId: nav.currentEntryId,
      });
    } else {
      log('Dictionary sidebar unavailable', {
        listCurrent,
        savedCount: getSavedWords(l2.code).length,
        reason: 'no stored list and no saved words',
      });
    }
    if (nav && nav.items.length > 1) {
      setSidebarSource({ kind: 'list', items: nav.items, currentId: nav.currentEntryId, source: nav.source });
    } else {
      setSidebarSource({ kind: 'none' });
    }
  }, [searchParams, setSidebarSource, getSavedWords, l2.code]);

  const saveContext = {
    form: entry?.head ?? '',
    text: entry?.head ?? '',
    ...snippetContext('dictionary',t('title.dictionary')),
  };

  // ── Loading ──
  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // ── Error ──
  if (error) {
    return (
      <div className="p-6">
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
          <AlertCircle className="h-4 w-4 flex-shrink-0" />
          {error}
        </div>
      </div>
    );
  }

  // ── No entry ──
  if (!entry) {
    return (
      <div className="p-6">
        <div className="rounded-2xl border-2 border-dashed border-border p-12 text-center">
          <BookOpen className="mx-auto h-12 w-12 text-muted-foreground/50" />
          <p className="mt-4 text-muted-foreground">{t('error.entry_not_found')}</p>
        </div>
      </div>
    );
  }

  // ── Entry detail: definitions card + tabs panel (siblings) ──
  return (
    <div>
      {/* Two-column on lg+, stacked on smaller */}
      <div className="flex flex-col lg:flex-row lg:gap-4 gap-4">
        {/* Definitions card */}
        <div className="lg:flex-1 lg:min-w-0 rounded-xl border border-border bg-card p-6">
          <DictionaryEntryCard
            entry={entry}
            variant="full"
            collapsibleDefinitions
            l2Code={l2.code}
            l1Code={l1.code}
            saveContext={saveContext}
            headingLevel="h1"
          />
        </div>

        {/* Tabs panel */}
        <div className="lg:flex-[2] lg:min-w-0 flex flex-col">
          <DictionaryEntryTabs
            entry={entry}
            l2Code={l2.code}
            l1Code={l1.code}
            showDefinitionTab={false}
            activeTab={activeTab}
            onTabChange={setActiveTab}
          />
        </div>
      </div>
    </div>
  );
}
