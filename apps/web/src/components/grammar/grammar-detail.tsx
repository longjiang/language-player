'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Loader2, Play } from 'lucide-react';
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
  backHref,
  detailHref,
  filterRows,
  filtersFromParams,
  highlightForms,
  levelLabel,
  lookupTerm,
  returnedQuery,
  rowBreadcrumb,
  rowCode,
  rowExamples,
  rowGloss,
  rowKey,
  rowLectureUrl,
  rowLevel,
  rowTitle,
  rowsFor,
  QUERY,
  type GrammarBank2010,
  type GrammarData,
  type GrammarRow,
  type GrammarScale,
} from '@/lib/grammar';
import type { GrammarLoadResult } from '@/lib/grammar-data';

interface GrammarDetailProps {
  l1: string;
  l2: string;
  id: string;
  result: GrammarLoadResult;
}

export function GrammarDetail({ l1, l2, id, result }: GrammarDetailProps) {
  const t = useT();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { l2: l2Lang } = useLanguage();

  const scaleParam = searchParams.get(QUERY.scale);
  const scale: GrammarScale = scaleParam === '2010' ? '2010' : '2025';
  const returnQuery = returnedQuery(searchParams);

  const data: GrammarData | null = result.ok ? result.data : null;
  const rows = useMemo<GrammarRow[]>(
    () => (data ? rowsFor(scale, data) : []),
    [data, scale],
  );

  const row = useMemo(
    () => rows.find((candidate) => rowKey(scale, candidate) === id) ?? null,
    [rows, scale, id],
  );

  // Neighbours follow the list the reader came from; a direct visit walks the
  // scale's full order (SPEC-119 § Detail page).
  const ordered = useMemo(() => {
    if (!data) return [] as GrammarRow[];
    if (!returnQuery) return filterRows(scale, rows, filtersFromParams(new URLSearchParams(), scale).filters);
    const params = new URLSearchParams(returnQuery);
    return filterRows(scale, rows, filtersFromParams(params, scale).filters);
  }, [data, rows, scale, returnQuery]);

  const index = useMemo(
    () => ordered.findIndex((candidate) => rowKey(scale, candidate) === id),
    [ordered, scale, id],
  );

  const prev = index > 0 ? ordered[index - 1]! : null;
  const next = index >= 0 && index < ordered.length - 1 ? ordered[index + 1]! : null;

  const listHref = backHref(l1, l2, returnQuery);
  const hrefFor = (target: GrammarRow) =>
    detailHref(l1, l2, scale, rowKey(scale, target), returnQuery ?? '');

  const examples = row ? rowExamples(scale, row) : [];
  const term = row ? lookupTerm(scale, row) : null;
  const lecture = row ? rowLectureUrl(scale, row) : '';

  // The matched 2010 point, as a link to that bank row's detail (2025 only).
  const matchedBank = useMemo<GrammarBank2010 | null>(() => {
    if (!data || scale !== '2025' || !row || !('2010_code' in row) || !row['2010_code']) return null;
    const byCode = data.bank.filter((candidate) => candidate.code === row['2010_code']);
    return byCode.find((candidate) => candidate.structure === row['2010_structure']) ?? byCode[0] ?? null;
  }, [data, scale, row]);

  // Dictionary entry for the derived term (SPEC-119 § Which term the dictionary
  // looks up). A slot label yields no term, so the panel stays hidden.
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
      body: JSON.stringify({ text: term, l2: baseCode(l2), l1: l1 }),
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
  }, [term, l1, l2]);

  if (!result.ok) {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-10 text-center">
        <p className="text-sm text-muted-foreground">{result.error}</p>
        <button
          type="button"
          onClick={() => router.refresh()}
          className="mt-4 rounded-md border border-border px-3 py-1.5 text-sm text-foreground hover:bg-muted"
        >
          {t('action.retry')}
        </button>
      </div>
    );
  }

  if (!row) {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-10 text-center">
        <p className="text-sm text-muted-foreground">{t('msg.no_grammar_matches')}</p>
        <Link href={listHref} className="mt-4 inline-block text-sm text-primary hover:underline">
          {t('label.back_to_list')}
        </Link>
      </div>
    );
  }

  const code = rowCode(scale, row);
  const level = rowLevel(scale, row);
  const breadcrumb = rowBreadcrumb(row);

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6">
      {/* Header: back arrow, title (links back with the filters), prev/next. */}
      <div className="mb-4 flex items-center justify-between gap-2">
        <Link
          href={listHref}
          className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          aria-label={t('label.back_to_list')}
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>

        <Link href={listHref} className="min-w-0 flex-1 truncate text-center text-sm font-medium text-foreground hover:underline">
          HSK ({scale}) {t('title.grammar')} {code}
          {scale === '2025' && level ? ` (${t('label.level')} ${levelLabel(scale, level)})` : ''}
        </Link>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={!prev}
            onClick={() => prev && router.push(hrefFor(prev))}
            aria-label={prev ? `${t('action.previous')}: ${rowCode(scale, prev)}` : undefined}
            className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-30"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={!next}
            onClick={() => next && router.push(hrefFor(next))}
            aria-label={next ? `${t('action.next')}: ${rowCode(scale, next)}` : undefined}
            className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-30"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 1. The point. */}
      <div className="rounded-lg border border-border bg-card p-4">
        <div className="text-xl text-foreground">
          <TokenizedText
            text={rowTitle(scale, row)}
            l2Code={l2Lang.code}
            highlightForms={highlightForms(scale, row)}
            context={{ textTitle: t('title.grammar') }}
          />
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {rowGloss(scale, row) || '—'}
        </p>

        {breadcrumb.length > 0 && (
          <p className="mt-2 text-[11px] text-muted-foreground/80">{breadcrumb.join(' › ')}</p>
        )}

        {matchedBank && (
          <p className="mt-2 text-xs text-muted-foreground">
            {t('label.matched_point')}:{' '}
            <Link
              href={detailHref(l1, l2, '2010', matchedBank.id, returnQuery ?? '')}
              className="text-primary hover:underline"
            >
              {matchedBank.code} {matchedBank.structure}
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
                l2Code={l2Lang.code}
                highlight={highlightForms(scale, row)}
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
            l2Code={baseCode(l2)}
            l1Code={l1}
            showDefinitionTab
            contextText={examples.join('\n')}
            contextForm={term}
            saveContext={{ form: term, text: examples.join('\n'), textTitle: t('title.grammar') }}
          />
        </section>
      )}

      {/* 5. Study progress (SPEC-120). */}
      <div className="mt-6">
        <GrammarCompleteButton scale={scale} pointId={rowKey(scale, row)} />
      </div>
    </div>
  );
}

/**
 * Mark / unmark this point as studied.
 *
 * Deliberately not optimistic: the spinner is shown while the write is in
 * flight and the label flips only once it has landed, so a failed save cannot
 * look like a completed one. For a signed-out learner the device copy is the
 * save, and it flips immediately.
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
 * One example sentence: tokenized (so any word opens the dictionary), the
 * pattern's literal words ringed, and the learner's L1 translation beneath.
 *
 * The translation is the LLM's, never `2010_example_english` — that is the 2010
 * row's translation of a *different* sentence, and the learner's L1 may not be
 * English (SPEC-119 § Detail page). A failed translation renders no line at all.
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
