'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { SavedWordBookmark } from './saved-word-bookmark';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log } from '@/lib/logger';
import {
  getEntryFetchQueueStats,
  withEntryFetchSlot,
} from '@/lib/entry-fetch-queue';
import { useSavedWordsContext } from '@/providers/saved-words-provider';
import { removeCardFromStorage } from '@/hooks/use-srs';
import { SavedWordSource } from '@/components/saved-word-source';
import { normalizeInstances } from '@/hooks/use-saved-words';
import { decomposeWordId, isSameEntryId, createSavedEntrySnapshot, resolveSavedEntrySnapshot } from '@langplayer/shared';
import { findSavedLlmPopupQuery, type SrsReviewStatus } from '@langplayer/utils';
import type { DictionaryEntry, SavedLexicalItemRecord, SavedWordContext } from '@langplayer/shared';
import { DictionaryEntryCard } from '@/components/dictionary-entry-card';

// ── Module-level entry cache (lives for the lifetime of the page session) ──
const entryFetchCache = new Map<string, DictionaryEntry | null>();

/** In-flight requests, keyed by word id — dedupes double mounts (StrictMode)
 *  and the same word rendered twice (hidden + visible sidebar copies). */
const entryFetchInflight = new Map<string, Promise<DictionaryEntry | null>>();
const recoveredFetchKeys = new Set<string>();
const fetchKey = (wordId: string, l1Code: string, l2Code: string) => `${l2Code}:${l1Code}:${wordId}`;

/**
 * Fetch the full dictionary entry for a saved word and cache it module-wide.
 * Uses the same decomposed dict + scoped id fetch as the entry detail page.
 * Falls back to a word lookup when the saved ID is unrecognized (legacy data).
 *
 * The returned entry is normalized so its `id` matches the saved word's id —
 * this keeps the card's bookmark state (and removal) tied to the saved record.
 *
 * Requests are funneled through the shared entry-fetch queue (max 6 in flight)
 * and deduped while in flight: a large saved-words list renders one card per
 * word, and firing them all at once exhausts browser network resources.
 */
export async function fetchSavedWordEntry(
  wordId: string,
  head: string,
  l1Code: string,
  l2Code: string,
  word?: SavedLexicalItemRecord,
): Promise<DictionaryEntry | null> {
  const key = fetchKey(wordId, l1Code, l2Code);
  if (entryFetchCache.has(key)) return entryFetchCache.get(key) ?? null;

  const inFlight = entryFetchInflight.get(key);
  if (inFlight) return inFlight;

  const stats = getEntryFetchQueueStats();
  if (stats.active >= stats.maxConcurrency && stats.queued === 0) {
    // One line per backlog burst (subsequent queued fetches stay silent).
    log('entry fetches queued behind the concurrency cap', { wordId, ...stats });
  }

  const promise = loadSavedWordEntry(wordId, head, l1Code, l2Code, word).finally(() => {
    entryFetchInflight.delete(key);
  });
  entryFetchInflight.set(key, promise);
  return promise;
}

async function loadSavedWordEntry(
  wordId: string,
  head: string,
  l1Code: string,
  l2Code: string,
  word?: SavedLexicalItemRecord,
): Promise<DictionaryEntry | null> {
  const decomposed = decomposeWordId(wordId, l2Code);
  let entry: DictionaryEntry | null = null;
  // True when we got a definitive answer (entry found, or server says missing).
  // Network failures leave this false so the card retries on a later mount.
  let resolved = false;

  if (decomposed) {
    const url = `${PYTHON_API_URL}/dictionary/entry?l2=${baseCode(l2Code)}&dict=${encodeURIComponent(decomposed.dict)}&id=${encodeURIComponent(decomposed.id)}&l1=${l1Code}`;
    try {
      const res = await withEntryFetchSlot(() => fetch(url));
      if (res.ok) {
        const data = await res.json();
        const candidate = (data.entry as DictionaryEntry | undefined) ?? null;
        entry = candidate && isSameEntryId(wordId, candidate.id, baseCode(l2Code)) ? candidate : null;
        resolved = true;
      } else if (res.status === 404) {
        resolved = true;
      }
    } catch {
      // Fall through to the lookup fallback below
    }
  }

  if (!entry) {
    const popup = findSavedLlmPopupQuery(wordId, l2Code, {
      head, forms: word?.forms, context: word?.context, instances: word?.instances,
    });
    if (popup) {
      try {
        const res = await withEntryFetchSlot(() => fetch(`${PYTHON_API_URL}/dictionary/lookup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...popup, l2: baseCode(l2Code), l1: l1Code }),
        }));
        if (res.ok) {
          const data = await res.json();
          entry = (data.results as DictionaryEntry[] | undefined)?.find(e =>
            e.dictionary?.id === 'llm' && isSameEntryId(wordId, e.id, baseCode(l2Code))) ?? null;
          if (entry) recoveredFetchKeys.add(fetchKey(wordId, l1Code, l2Code));
        }
      } catch { /* continue exact-only recovery */ }
    }
  }

  // Legacy/unrecognized IDs (e.g. old composite "cedict-0" or LLM entries
  // saved without a resolvable prefix) — find the entry by its head form.
  if (!entry && head) {
    try {
      const res = await withEntryFetchSlot(() => fetch(`${PYTHON_API_URL}/dictionary/lookup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: head, l2: baseCode(l2Code), l1: l1Code }),
      }));
      if (res.ok) {
        const data = await res.json();
        const results: DictionaryEntry[] = data.results ?? [];
        // Text lookup is only recovery for the exact saved ID.
        entry = results.find(e => isSameEntryId(wordId, e.id, baseCode(l2Code))) ?? null;
        resolved = true;
      }
    } catch {
      // Leave entry null
    }
  }

  if (entry) {
    const normalized = entry.id === wordId ? entry : { ...entry, id: wordId };
    entryFetchCache.set(fetchKey(wordId, l1Code, l2Code), normalized);
    return normalized;
  }
  // Only cache definitive misses — transient failures should be retried.
  if (resolved) entryFetchCache.set(fetchKey(wordId, l1Code, l2Code), null);
  return null;
}

interface SavedWordEntryCardProps {
  word: SavedLexicalItemRecord;
  l1Code: string;
  l2Code: string;
  /** Review status resolved once by the page's SRS store (see page.tsx) — passed
   *  down so each card does not mount its own useSrs() / GET /srs. */
  srsStatus?: SrsReviewStatus;
  onClick: () => void;
  /** Publish metadata from ordinary visible-card loading to the list filter. */
  onEntryResolved?: (id: string, entry: DictionaryEntry) => void;
}

/**
 * A single saved word on the saved-words page — the full DictionaryEntryCard
 * (compact variant) with lazy entry fetching: entries are only fetched when
 * the card nears the viewport, mirroring InlineDefinition.
 *
 * Legacy records that no longer resolve to a dictionary entry fall back to a
 * minimal removable row (same treatment as the dictionary popup).
 */
export function SavedWordEntryCard({
  word,
  l1Code,
  l2Code,
  srsStatus,
  onClick,
  onEntryResolved,
}: SavedWordEntryCardProps) {
  const t = useT();
  const { removeSavedWord, rememberEntrySnapshot } = useSavedWordsContext();

  const insts = normalizeInstances(word);
  const latest = insts[insts.length - 1];
  const head = word.forms?.[0] ?? latest?.context.form ?? word.context?.form ?? '?';

  const key = fetchKey(word.id, l1Code, l2Code);
  const snapshot = useMemo(() => resolveSavedEntrySnapshot(word.id, l2Code, word.entrySnapshot), [word.id, l2Code, word.entrySnapshot]);
  const [entry, setEntry] = useState<DictionaryEntry | null | undefined>(
    () => entryFetchCache.get(key),
  );
  const displayEntry = entry ?? snapshot?.entry;
  const fallbackLanguage = !entry && snapshot && snapshot.l1 !== l1Code ? snapshot.l1 : null;
  const sentinelRef = useRef<HTMLDivElement>(null);
  const requestedRef = useRef(entry !== undefined);

  useEffect(() => {
    // Already fetched by this page session (e.g. after filtering).
    if (entryFetchCache.has(key)) {
      setEntry(entryFetchCache.get(key) ?? null);
      return;
    }

    setEntry(undefined);
    requestedRef.current = false;
    let cancelled = false;
    const el = sentinelRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting && !requestedRef.current) {
          requestedRef.current = true;
          void fetchSavedWordEntry(word.id, head, l1Code, l2Code, word).then((result) => {
            if (!cancelled) setEntry(result);
          });
          observer.disconnect();
        }
      },
      { rootMargin: '300px' },
    );
    observer.observe(el);
    return () => { cancelled = true; observer.disconnect(); };
  }, [word.id, head, l1Code, l2Code, key]);

  useEffect(() => {
    const exact = createSavedEntrySnapshot(word.id, l2Code, l1Code, entry, recoveredFetchKeys.has(key));
    if (exact && !word.entrySnapshot) rememberEntrySnapshot(l2Code, word.id, exact);
  }, [entry, word.id, word.entrySnapshot, l1Code, l2Code, rememberEntrySnapshot]);

  useEffect(() => {
    if (displayEntry) onEntryResolved?.(word.id, displayEntry);
  }, [displayEntry, word.id, onEntryResolved]);

  const handleRemove = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    removeSavedWord(l2Code, word.id);
    removeCardFromStorage(l2Code, word.id);
  };

  // Still loading — fetch not yet triggered or in flight.
  if (!displayEntry && entry === undefined) {
    return (
      <div ref={sentinelRef} className="h-full min-w-0 rounded-lg border bg-card p-3 text-sm shadow-sm">
        <div className="flex items-center gap-2">
          <span className="text-lg font-bold text-muted-foreground/60">{head}</span>
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        </div>
      </div>
    );
  }

  // Unresolvable legacy record — show head + remove, mirroring the popup's
  // "unrecognized saved word" treatment.
  if (!displayEntry) {
    return (
      <div
        className="h-full min-w-0 cursor-pointer rounded-lg border bg-card p-3 text-sm shadow-sm transition-colors hover:bg-muted/30"
        onClick={onClick}
      >
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <span className="text-lg font-bold text-foreground">{head}</span>
            <p className="mt-0.5 text-xs text-muted-foreground/70">
              {t('msg.unrecognized_saved_word')}
            </p>
          </div>
          <button
            onClick={handleRemove}
            className="-me-3 flex size-11 shrink-0 items-center justify-center rounded-md text-foreground transition-colors hover:bg-muted hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"
            title={t('action.remove_from_saved')}
            aria-label={t('action.remove_from_saved')}
          >
            <SavedWordBookmark saved className="h-5 w-5" />
          </button>
        </div>
        {latest?.context.text&&<div className="mt-1.5 text-xs leading-4" onClick={e=>e.stopPropagation()}>
          <SavedWordSource context={latest.context} date={latest.timestamp} className="text-xs text-muted-foreground" compactSentence={latest.context.text} occurrenceForm={latest.form} storedForms={word.forms}/>
        </div>}
      </div>
    );
  }

  // Full entry — render the shared compact card.
  const ctx = latest?.context ?? word.context;
  const safeCtx: SavedWordContext = (ctx && (ctx.form || ctx.text))
    ? ctx
    : { form: head, text: head, textTitle: '' };

  return (
    <div ref={sentinelRef} className="flex min-w-0 flex-col">
      {fallbackLanguage && <p className="text-xs text-muted-foreground">{fallbackLanguage.toUpperCase()}</p>}
    <DictionaryEntryCard
      entry={displayEntry}
      variant="compact"
      savedGrid
      onClick={onClick}
      saveContext={safeCtx}
      l2Code={l2Code}
      l1Code={l1Code}
      srsStatus={srsStatus}
    />
    </div>
  );
}
