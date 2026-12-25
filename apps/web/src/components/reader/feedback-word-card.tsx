'use client';
import { snippetContext } from '@/lib/saved-source-navigation';

import { useEffect, useState } from 'react';
import type { DictionaryEntry } from '@langplayer/shared';
import type { VocabularyIssue } from '@langplayer/utils';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log } from '@/lib/logger';
import { DictionaryEntryCard } from '@/components/dictionary-entry-card';

/**
 * One word-choice item as a real dictionary card (SPEC-122).
 *
 * The bullet list above the grid says what changed and why; this card is the
 * part the student acts on. It renders the **same `DictionaryEntryCard` the
 * saved-words page uses**, with a save context, so the suggestion can be added
 * to their vocabulary list without leaving the feedback dialog.
 *
 * The lookup is the suggestion first (that is the word worth learning) and the
 * student's own word second (so a card still appears when the suggestion is a
 * phrase the dictionary does not hold). Results are cached per session,
 * including "not found", so reopening the report does not re-query.
 */

const entryCache = new Map<string, Promise<DictionaryEntry | null>>();

async function lookupEntry(term: string, l2Code: string, l1Code: string): Promise<DictionaryEntry | null> {
  const trimmed = term.trim();
  if (!trimmed) return null;

  const key = `${baseCode(l2Code)}:${l1Code}:${trimmed}`;
  const cached = entryCache.get(key);
  if (cached) return cached;

  const pending = fetch(`${PYTHON_API_URL}/dictionary/lookup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: trimmed, l2: baseCode(l2Code), l1: l1Code }),
  })
    .then(async (response) => {
      if (!response.ok) return null;
      const payload: unknown = await response.json();
      const results = (payload as { results?: DictionaryEntry[] } | null)?.results;
      const first = Array.isArray(results) ? results[0] : undefined;
      log(`[LP Web] feedback word lookup "${trimmed}" -> ${first?.head ?? 'none'}`);
      return first ?? null;
    })
    .catch((error: unknown) => {
      // A failed lookup costs a card, not the report; do not cache it as "missing".
      entryCache.delete(key);
      log(`[LP Web] feedback word lookup failed for "${trimmed}": ${String(error)}`);
      return null;
    });

  entryCache.set(key, pending);
  return pending;
}

type LookupState = { status: 'loading' } | { status: 'ready'; entry: DictionaryEntry | null };

function useFeedbackEntry(
  primary: string,
  fallback: string,
  l2Code: string,
  l1Code: string,
): LookupState {
  const [state, setState] = useState<LookupState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });

    void (async () => {
      let entry = await lookupEntry(primary, l2Code, l1Code);
      if (!entry && fallback && fallback !== primary) {
        entry = await lookupEntry(fallback, l2Code, l1Code);
      }
      if (!cancelled) setState({ status: 'ready', entry });
    })();

    return () => {
      cancelled = true;
    };
  }, [primary, fallback, l2Code, l1Code]);

  return state;
}

export function FeedbackWordCard({
  item,
  l1Code,
  l2Code,
}: {
  item: VocabularyIssue;
  l1Code: string;
  l2Code: string;
}) {
  const t = useT();
  const state = useFeedbackEntry(item.suggestion, item.word, l2Code, l1Code);

  if (state.status === 'loading') {
    return (
      <div className="rounded-lg border border-border bg-card p-3 shadow-sm" aria-hidden>
        <div className="h-5 w-24 animate-pulse rounded bg-muted" />
        <div className="mt-2 h-3 w-full animate-pulse rounded bg-muted" />
        <div className="mt-1 h-3 w-2/3 animate-pulse rounded bg-muted" />
      </div>
    );
  }

  if (state.entry) {
    return (
      <DictionaryEntryCard
        entry={state.entry}
        variant="compact"
        l2Code={l2Code}
        l1Code={l1Code}
        // The correction is the word worth saving; the student's own form is the
        // context, like a subtitle line on a word saved from a video.
        saveContext={{
          form: state.entry.head,
          text: item.quote,
          ...snippetContext('generated', t('title.corrective_feedback')),
        }}
      />
    );
  }

  // No dictionary entry (usually a suggestion that is a phrase): keep the card
  // in the grid so the list is complete, but there is nothing to save.
  return (
    <div className="flex flex-col rounded-lg border border-border bg-card p-3 text-sm shadow-sm">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="text-lg font-bold text-foreground">{item.suggestion}</span>
        <span className="text-xs text-muted-foreground">{item.word}</span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{t('msg.no_results')}</p>
    </div>
  );
}
