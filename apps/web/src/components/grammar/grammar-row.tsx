'use client';
import { snippetContext } from '@/lib/saved-source-navigation';

import { Play } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import { TokenizedText } from '@/components/tokenized-text';
import { useGrammarProgress } from '@/providers/grammar-progress-provider';
import {
  highlightForms,
  levelLabel,
  rowBreadcrumb,
  rowCode,
  rowGloss,
  rowKey,
  rowLectureUrl,
  rowLevel,
  rowTitle,
  type GrammarRow,
  type GrammarScale,
} from '@/lib/grammar';
import { log } from '@/lib/logger';

interface GrammarRowProps {
  scale: GrammarScale;
  row: GrammarRow;
  l2Code: string;
  onOpen: () => void;
}

/**
 * One point in the browser (SPEC-119 § Table).
 *
 * Layout: a flex row that keeps working as a stacked card below `sm` — no
 * duplicated DOM and no `<table>` so the tabs/overflow behave on mobile.
 *
 * Tapping anywhere except a nested control opens the detail view. The id and
 * play controls are real `<button>`s, so they also carry keyboard access, and
 * the click handler ignores events originating inside them. Token taps never
 * reach this handler at all: `TokenSpan` stops propagation, so a word lookup
 * cannot navigate away from the list.
 */
export function GrammarRow({ scale, row, l2Code, onOpen }: GrammarRowProps) {
  const t = useT();
  const code = rowCode(scale, row);
  const title = rowTitle(scale, row);
  const gloss = rowGloss(scale, row);
  const lecture = rowLectureUrl(scale, row);
  const breadcrumb = rowBreadcrumb(row);
  const level = rowLevel(scale, row);

  // Study progress (SPEC-120). The key is the row's routing id: the 2025 item
  // id, or the 2010 bank row id — not the 2010 `code`, which is shared by
  // several rows.
  const pointId = rowKey(scale, row);
  const { isComplete, isPending, setComplete } = useGrammarProgress();
  const complete = isComplete(scale, pointId);
  const pending = isPending(scale, pointId);

  const openLecture = (event: React.MouseEvent) => {
    event.stopPropagation();
    log('[LP Web] grammar lecture opened for %s', code);
    window.open(lecture, '_blank', 'noopener,noreferrer');
  };

  const handleRowClick = (event: React.MouseEvent<HTMLLIElement>) => {
    // The id/play controls handle their own clicks; a token already stopped
    // propagation before this point.
    if ((event.target as HTMLElement).closest('button, a, input, label')) return;
    onOpen();
  };

  return (
    <li
      onClick={handleRowClick}
      className="cursor-pointer border-b border-border transition-colors last:border-b-0 hover:bg-muted/50"
    >
      <div className="flex flex-wrap items-start gap-3 px-3 py-2.5 sm:flex-nowrap sm:items-center sm:gap-4">
        {/* Study progress: marking a point complete never navigates. */}
        <input
          type="checkbox"
          checked={complete}
          disabled={pending}
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => {
            event.stopPropagation();
            void setComplete(scale, pointId, event.target.checked);
          }}
          aria-label={complete ? t('action.unmark_complete') : t('action.mark_complete')}
          className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-border accent-primary sm:mt-0"
        />

        {/* Col 1 + 2: id/code button, then the lecture play control. */}
        <div className="flex w-[4.5rem] shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onOpen();
            }}
            className="rounded font-mono text-xs text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`${t('action.open')}: ${code}`}
          >
            {code}
          </button>
          {lecture ? (
            <button
              type="button"
              onClick={openLecture}
              className="rounded p-1 text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`${t('action.watch_video_lecture')}: ${code}`}
            >
              <Play className="h-3.5 w-3.5" />
            </button>
          ) : (
            <span className="w-[21px]" aria-hidden="true" />
          )}
        </div>

        {/* Col 3 + 4 (+ the 2025 category breadcrumb). */}
        <div className="min-w-0 flex-1">
          <div className="text-sm text-foreground">
            <TokenizedText
              text={title}
              l2Code={l2Code}
              inline
              inheritSize
              highlightForms={highlightForms(scale, row)}
              context={{ ...snippetContext('grammar',t('title.grammar')) }}
            />
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {gloss || '—'}
          </p>
          {breadcrumb.length > 0 && (
            <p className="hidden truncate text-[11px] text-muted-foreground/70 sm:block">
              {breadcrumb.join(' › ')}
            </p>
          )}
        </div>

        {/* Col 5: level badge. */}
        <span className="w-[4.5rem] shrink-0 self-start text-right sm:self-auto">
          <span className="inline-block whitespace-nowrap rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
            HSK {levelLabel(scale, level)}
          </span>
        </span>
      </div>
    </li>
  );
}

/** Desktop column header; mirrors GrammarRow's layout. */
export function GrammarTableHeader() {
  const t = useT();
  return (
    <div className="hidden items-center gap-4 border-b border-border bg-muted/40 px-3 py-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground sm:flex">
      <span className="w-4 shrink-0" aria-hidden="true" />
      <span className="w-[4.5rem] shrink-0">{t('label.id')}</span>
      <span className="min-w-0 flex-1">{t('action.grammar_points')}</span>
      <span className="w-[4.5rem] shrink-0 text-right">{t('label.level')}</span>
    </div>
  );
}
