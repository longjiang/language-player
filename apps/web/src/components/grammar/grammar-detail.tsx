'use client';
import { useStudySurface } from '@/lib/study-time';

import { useMemo } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/providers/language-provider';
import { GrammarPointPanel } from '@/components/grammar/grammar-point-panel';
import { log } from '@/lib/logger';
import {
  backHref,
  detailHref,
  filterRows,
  filtersFromParams,
  levelLabel,
  returnedQuery,
  rowCode,
  rowKey,
  rowLevel,
  rowsFor,
  QUERY,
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

/**
 * The grammar point's detail **page** (SPEC-119 § Detail page).
 *
 * This file owns what belongs to the page — the header (back link, title, prev/next through the
 * list the reader arrived from) and the error/empty states. The point itself, its examples, the
 * dictionary and the study-progress button are `GrammarPointPanel`, because the textbook's Focus
 * on Form chip opens the very same body in a dialog (SPEC-121).
 */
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
  useStudySurface('lesson',l2,!!row);
  const next = index >= 0 && index < ordered.length - 1 ? ordered[index + 1]! : null;

  const listHref = backHref(l1, l2, returnQuery);
  const hrefFor = (target: GrammarRow) =>
    detailHref(l1, l2, scale, rowKey(scale, target), returnQuery ?? '');

  // The matched 2010 point, as a link to that bank row's detail (2025 only).
  const matchedBank = useMemo<{ href: string; label: string } | null>(() => {
    if (!data || scale !== '2025' || !row || !('2010_code' in row) || !row['2010_code']) return null;
    const byCode = data.bank.filter((candidate) => candidate.code === row['2010_code']);
    const found =
      byCode.find((candidate) => candidate.structure === row['2010_structure']) ??
      byCode[0] ??
      null;
    if (!found) return null;
    return {
      href: detailHref(l1, l2, '2010', found.id, returnQuery ?? ''),
      label: `${found.code} ${found.structure}`,
    };
  }, [data, scale, row, l1, l2, returnQuery]);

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
    // A URL that no longer names a point is a normal 404-ish landing: the id can be stale
    // (the corpus is a committed artifact) or from the other syllabus.
    log('[LP Web] grammar detail: %s not found in %s', id, scale);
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

      <GrammarPointPanel
        row={row}
        scale={scale}
        matchedBank={matchedBank}
      />
    </div>
  );
}
