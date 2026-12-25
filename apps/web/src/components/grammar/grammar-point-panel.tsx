'use client';
import { snippetContext } from '@/lib/saved-source-navigation';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Check, Loader2, Play } from 'lucide-react';
import type { DictionaryEntry } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/providers/language-provider';
import { TokenizedText } from '@/components/tokenized-text';
import { DictionaryEntryTabs } from '@/components/dictionary-entry-tabs';
import { useGrammarTranslation } from '@/components/grammar/use-grammar-translation';
import { useGrammarProgress } from '@/providers/grammar-progress-provider';
import { baseCode } from '@/lib/language-data';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log } from '@/lib/logger';
import {
  highlightForms,
  lookupTerm,
  rowBreadcrumb,
  rowExamples,
  rowGloss,
  rowKey,
  rowLectureUrl,
  rowTitle,
  type GrammarRow,
  type GrammarScale,
} from '@/lib/grammar';

/**
 * The body of a grammar point's detail view (SPEC-119 § Detail page).
 *
 * Extracted so the **same component** renders on the detail page and in the dialog a textbook
 * task's Focus on Form chip opens (SPEC-121). The page keeps its header, prev/next and its
 * error/empty states; everything from the point card down lives here, which is what stops the
 * two surfaces drifting apart — the dictionary lookup, the example translations and the study
 * progress are all decided once.
 *
 * The caller supplies the progress provider: the detail page gets it from the grammar layout,
 * the task dialog wraps itself (a task page is not inside that layout).
 */
export interface GrammarPointPanelProps {
  row: GrammarRow;
  scale: GrammarScale;
  /**
   * Sentences printed **above** the row's own examples (SPEC-121's custom context).
   *
   * Additive, never a replacement: the syllabus examples say what the point is, these say what
   * this task does with it. A sentence already in the row is dropped rather than printed twice.
   */
  extraExamples?: string[];
  /** The matched 2010 point as a link, when the caller resolved one. */
  matchedBank?: { href: string; label: string } | null;
  /** Show the SPEC-120 Mark complete control (default on). */
  showProgress?: boolean;
}

export function GrammarPointPanel({
  row,
  scale,
  extraExamples = [],
  matchedBank = null,
  showProgress = true,
}: GrammarPointPanelProps) {
  const t = useT();
  const { l1, l2 } = useLanguage();

  const ownExamples = useMemo(() => rowExamples(scale, row), [scale, row]);
  // Custom sentences first (SPEC-121), de-duplicated by text so a task that quotes the
  // syllabus sentence verbatim does not print it twice.
  const examples = useMemo(() => {
    const seen = new Set(ownExamples);
    const custom = extraExamples.map((s) => s.trim()).filter((s) => s && !seen.has(s));
    return [...custom, ...ownExamples];
  }, [extraExamples, ownExamples]);

  const term = lookupTerm(scale, row);
  const lecture = rowLectureUrl(scale, row);
  const breadcrumb = rowBreadcrumb(row);
  const highlight = useMemo(() => highlightForms(scale, row), [scale, row]);

  // Dictionary entry for the derived term (SPEC-119 § Which term the dictionary looks up).
  // A slot label yields no term, so the panel stays hidden.
  const [entry, setEntry] = useState<DictionaryEntry | null>(null);
  useEffect(() => {
    if (!term) {
      setEntry(null);
      return;
    }
    let cancelled = false;
    setEntry(null);
    fetch(`${PYTHON_API_URL}/dictionary/lookup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: term, l2: baseCode(l2.code), l1: l1.code }),
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (cancelled) return;
        const found = (payload?.results ?? []) as DictionaryEntry[];
        setEntry(found[0] ?? null);
        log('[LP Web] grammar lookup %s -> %d entr(ies)', term, found.length);
      })
      .catch(() => {
        if (!cancelled) setEntry(null);
      });
    return () => {
      cancelled = true;
    };
  }, [term, l1.code, l2.code]);

  return (
    <>
      {/* 1. The point. */}
      <div className="rounded-lg border border-border bg-card p-4">
        <div className="text-xl text-foreground">
          <TokenizedText
            text={rowTitle(scale, row)}
            l2Code={l2.code}
            highlightForms={highlight}
            context={{ ...snippetContext('grammar',t('title.grammar')) }}
          />
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{rowGloss(scale, row) || '—'}</p>

        {breadcrumb.length > 0 && (
          <p className="mt-2 text-[11px] text-muted-foreground/80">{breadcrumb.join(' › ')}</p>
        )}

        {matchedBank && (
          <p className="mt-2 text-xs text-muted-foreground">
            {t('label.matched_point')}:{' '}
            <Link href={matchedBank.href} className="text-primary hover:underline">
              {matchedBank.label}
            </Link>
          </p>
        )}

        {lecture && (
          <a
            href={lecture}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-flex items-center gap-2 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground transition-opacity hover:opacity-90"
          >
            <Play className="h-3.5 w-3.5" />
            {t('action.watch_video_lecture')}
          </a>
        )}
      </div>

      {/* 2. Examples, tokenized, with an LLM translation per sentence. */}
      {examples.length > 0 && (
        <section className="mt-4 rounded-lg border border-border bg-card p-4">
          <h2 className="mb-2 text-sm font-medium text-foreground">{t('title.examples')}</h2>
          <ul className="flex flex-col gap-3">
            {examples.map((sentence) => (
              <GrammarExample
                key={sentence}
                sentence={sentence}
                l2Code={l2.code}
                highlight={highlight}
              />
            ))}
          </ul>
        </section>
      )}

      {/* 4. Dictionary. */}
      {term && entry && (
        <section className="mt-4">
          <DictionaryEntryTabs
            entry={entry}
            l2Code={baseCode(l2.code)}
            l1Code={l1.code}
            showDefinitionTab
            contextText={examples.join('\n')}
            contextForm={term}
            saveContext={{ form: term, text: examples.join('\n'), ...snippetContext('grammar',t('title.grammar')) }}
          />
        </section>
      )}

      {/* 5. Study progress (SPEC-120). */}
      {showProgress && (
        <div className="mt-6">
          <GrammarCompleteButton scale={scale} pointId={rowKey(scale, row)} />
        </div>
      )}
    </>
  );
}

/**
 * Mark / unmark this point as studied.
 *
 * Deliberately not optimistic: the spinner is shown while the write is in flight and the label
 * flips only once it has landed, so a failed save cannot look like a completed one. For a
 * signed-out learner the device copy is the save, and it flips immediately.
 */
function GrammarCompleteButton({ scale, pointId }: { scale: GrammarScale; pointId: string }) {
  const t = useT();
  const { isComplete, isPending, setComplete } = useGrammarProgress();
  const [busy, setBusy] = useState(false);

  const complete = isComplete(scale, pointId);
  const working = busy || isPending(scale, pointId);

  const onClick = async () => {
    if (working) return;
    setBusy(true);
    await setComplete(scale, pointId, !complete, { optimistic: false });
    setBusy(false);
  };

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={working}
      aria-busy={working}
      className={
        complete
          ? 'inline-flex items-center gap-2 rounded-md border border-border px-4 py-2 text-sm text-foreground transition-colors hover:bg-muted disabled:opacity-60'
          : 'inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60'
      }
    >
      {working ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : complete ? (
        <Check className="h-4 w-4" />
      ) : null}
      {complete ? t('action.unmark_complete') : t('action.mark_complete')}
    </button>
  );
}

/**
 * One example sentence: tokenized (so any word opens the dictionary), the pattern's literal
 * words ringed, and the learner's L1 translation beneath.
 *
 * The translation is the LLM's, never `2010_example_english` — that is the 2010 row's
 * translation of a *different* sentence, and the learner's L1 may not be English (SPEC-119
 * § Detail page). A failed translation renders no line at all.
 */
function GrammarExample({
  sentence,
  l2Code,
  highlight,
}: {
  sentence: string;
  l2Code: string;
  highlight: string[];
}) {
  const translation = useGrammarTranslation(sentence);
  const showTranslation = translation && translation !== sentence;

  return (
    <li>
      <div className="text-sm text-foreground">
        <TokenizedText text={sentence} l2Code={l2Code} highlightForms={highlight} />
      </div>
      {showTranslation && (
        <p className="mt-0.5 text-xs italic text-muted-foreground">{translation}</p>
      )}
    </li>
  );
}
