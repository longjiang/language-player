'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, BookOpen, FilePenLine, Loader2, RotateCcw } from 'lucide-react';
import {
  feedbackSourceChars,
  type CorrectiveFeedback,
  type CorrectiveFeedbackSource,
  type GrammarIssue,
} from '@langplayer/utils';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/providers/language-provider';
import { languageName } from '@/lib/language-data';
import { logerr } from '@/lib/logger';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { WordList } from '@/components/dictionary/word-list';
import { MarkdownExplanation } from '@/components/markdown-explanation';
import { FeedbackWordCard } from '@/components/reader/feedback-word-card';
import { useGrammarItem } from '@/components/grammar/use-grammar-item';
import { GrammarPointDialog } from '@/components/grammar/grammar-point-dialog';
import {
  generateCorrectiveFeedback,
  type CorrectiveFeedbackResult,
  type FeedbackStage,
} from '@/lib/corrective-feedback';

/**
 * The notes reader's corrective-feedback report (SPEC-122).
 *
 * Opens on the toolbar button after Ask AI, analyses the whole loaded note, and
 * renders three sections: overall feedback, each ungrammatical span with the
 * rule and a Focus on Form chip (SPEC-121), and a grid of misused words styled
 * like the saved-words grid.
 *
 * The report is generated on open and not persisted. Closing aborts the
 * in-flight requests; a stage-2 failure still renders the analysis (the
 * transport degrades rather than throwing).
 */

/** Below this, there is nothing to write about and the model would pad. */
const MIN_FEEDBACK_CHARS = 20;

type Status = 'idle' | 'loading' | 'ready' | 'error' | 'short';

export function CorrectiveFeedbackDialog({
  open,
  onOpenChange,
  source,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * What to analyse: a piece of writing (notes reader, composition task) or a
   * role-play transcript (SPEC-122 § Tasks).
   */
  source: CorrectiveFeedbackSource;
}) {
  const t = useT();
  const { l1, l2 } = useLanguage();

  const [status, setStatus] = useState<Status>('idle');
  const [result, setResult] = useState<CorrectiveFeedbackResult | null>(null);
  const [stage, setStage] = useState<FeedbackStage>('analyzing');
  /** The chip whose detail dialog is open (row fetched on demand by SPEC-121). */
  const [selected, setSelected] = useState<{ id: string; quote: string } | null>(null);

  const runIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  /**
   * The latest source, read by `start` rather than captured in its closure.
   * `text`/`turns` arrays are often rebuilt on each render (the reader passes a
   * fresh object), and depending on the object would re-run the whole report on
   * every keystroke while the dialog is open.
   */
  const sourceRef = useRef(source);
  sourceRef.current = source;

  const start = useCallback(() => {
    const current = sourceRef.current;
    if (feedbackSourceChars(current) < MIN_FEEDBACK_CHARS) {
      setStatus('short');
      setResult(null);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const runId = ++runIdRef.current;

    setStage('analyzing');
    setStatus('loading');
    setResult(null);

    generateCorrectiveFeedback({
      source: current,
      l1Name: languageName(l1.code, l1.code),
      l2Name: languageName(l2.code, l1.code),
      signal: controller.signal,
      onStage: (next) => {
        if (runId === runIdRef.current) setStage(next);
      },
    })
      .then((next) => {
        if (runId !== runIdRef.current) return;
        setResult(next);
        setStatus('ready');
      })
      .catch((error: unknown) => {
        if (runId !== runIdRef.current) return;
        if (error instanceof DOMException && error.name === 'AbortError') return;
        logerr(
          `[LP Web] corrective feedback failed: ${
            error instanceof Error ? error.stack ?? error.message : String(error)
          }`,
        );
        setStatus('error');
        setResult(null);
      });
  }, [l1.code, l2.code]);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      return;
    }
    start();
    return () => abortRef.current?.abort();
  }, [open, start]);

  // A new note (or a regenerated report) invalidates the open detail dialog.
  useEffect(() => {
    if (!open) setSelected(null);
  }, [open]);

  const feedback: CorrectiveFeedback | null = result?.feedback ?? null;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FilePenLine className="h-4 w-4 shrink-0 text-primary" aria-hidden />
              {t('title.corrective_feedback')}
            </DialogTitle>
            <DialogDescription>{t('msg.feedback_description')}</DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {(status === 'idle' || status === 'loading') && <FeedbackLoading stage={stage} />}

            {status === 'short' && (
              <p className="py-8 text-center text-sm text-muted-foreground">
                {t('msg.feedback_too_short')}
              </p>
            )}

            {status === 'error' && (
              <div className="flex flex-col items-center gap-3 py-8 text-center">
                <p className="text-sm text-muted-foreground">{t('msg.feedback_failed')}</p>
                <Button variant="outline" size="sm" onClick={start}>
                  <RotateCcw className="mr-1 h-3.5 w-3.5" />
                  {t('action.regenerate')}
                </Button>
              </div>
            )}

            {status === 'ready' && feedback && (
              <div className="space-y-6">
                {result?.truncated && (
                  <p className="rounded-md bg-muted px-2.5 py-1.5 text-xs text-muted-foreground">
                    {t('msg.feedback_truncated')}
                  </p>
                )}

                {feedback.overall && (
                  <section>
                    <SectionHeading label={t('label.overall_feedback')} />
                    <div className="text-sm text-foreground">
                      <MarkdownExplanation text={feedback.overall} l2Code={l2.code} />
                    </div>
                  </section>
                )}

                <section>
                  <SectionHeading label={t('label.grammar_issues')} count={feedback.grammar.length} />
                  {feedback.grammar.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('msg.no_grammar_issues')}</p>
                  ) : (
                    <div className="space-y-3">
                      {feedback.grammar.map((issue, index) => (
                        <GrammarIssueRow
                          key={`${issue.quote}-${index}`}
                          issue={issue}
                          l2Code={l2.code}
                          onOpenPoint={(id, quote) => setSelected({ id, quote })}
                        />
                      ))}
                    </div>
                  )}
                </section>

                <section>
                  <SectionHeading label={t('label.word_choice')} count={feedback.vocabulary.length} />
                  {feedback.vocabulary.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('msg.no_word_issues')}</p>
                  ) : (
                    <div className="space-y-4">
                      <ul className="list-disc space-y-2 pl-5 text-sm marker:text-muted-foreground">
                        {feedback.vocabulary.map((item, index) => {
                          // A word-choice fix can leave the span identical (the model
                          // suggested a different headword but not a rewritten sentence);
                          // showing `quote -> quote` reads as a no-op, so fall back to the
                          // headword pair the card is about.
                          const showsSpan = item.correction !== item.quote;
                          return (
                            <li key={`${item.word}-${index}`}>
                              <span className="font-medium text-foreground">
                                {showsSpan ? item.quote : item.word}
                              </span>
                              <ArrowRight
                                className="mx-1 inline h-3.5 w-3.5 align-[-2px] text-muted-foreground"
                                aria-hidden
                              />
                              <span className="font-medium text-primary">
                                {showsSpan ? item.correction : item.suggestion}
                              </span>
                              {item.reason && (
                                <div className="mt-0.5 text-sm text-muted-foreground">
                                  <MarkdownExplanation text={item.reason} l2Code={l2.code} />
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>

                      <div>
                        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          {t('label.vocabulary')}
                        </p>
                        {/* The saved-words grid + the saved-words card: each entry
                            can be added to the vocabulary list here (SPEC-122). */}
                        <WordList layout="grid" columns="sm:grid-cols-2" className="gap-3">
                          {feedback.vocabulary.map((item, index) => (
                            <FeedbackWordCard
                              key={`${item.word}-${index}`}
                              item={item}
                              l1Code={l1.code}
                              l2Code={l2.code}
                            />
                          ))}
                        </WordList>
                      </div>
                    </div>
                  )}
                </section>

                <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
                  <p className="text-[11px] leading-snug text-muted-foreground">
                    {t('msg.feedback_disclaimer')}
                  </p>
                  <Button variant="outline" size="sm" className="shrink-0" onClick={start}>
                    <RotateCcw className="mr-1 h-3.5 w-3.5" />
                    {t('action.regenerate')}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {selected && (
        <GrammarChipDialog
          id={selected.id}
          quote={selected.quote}
          onClose={() => setSelected(null)}
        />
      )}
    </>
  );
}

// ── Sections ──────────────────────────────────────────────────────────────

function SectionHeading({ label, count }: { label: string; count?: number }) {
  return (
    <div className="mb-2 flex items-center gap-2">
      <h3 className="text-sm font-semibold text-foreground">{label}</h3>
      {count !== undefined && (
        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
          {count}
        </span>
      )}
    </div>
  );
}

function FeedbackLoading({ stage }: { stage: FeedbackStage }) {
  const t = useT();
  return (
    <div className="space-y-4 py-2">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        {stage === 'matching' ? t('msg.feedback_matching') : t('msg.feedback_analyzing')}
      </div>
      <div className="space-y-2" aria-hidden>
        <div className="h-3 w-3/4 animate-pulse rounded bg-muted" />
        <div className="h-3 w-full animate-pulse rounded bg-muted" />
        <div className="h-3 w-5/6 animate-pulse rounded bg-muted" />
        <div className="mt-4 h-20 w-full animate-pulse rounded-lg bg-muted" />
        <div className="h-20 w-full animate-pulse rounded-lg bg-muted" />
      </div>
    </div>
  );
}

/**
 * One ungrammatical span: what the student wrote, what it should be, why, and
 * the grammar point that teaches it.
 *
 * The chip is a compact inline adaptation of SPEC-121's card-wide chip — the
 * report lists several of them next to prose, so the full card would dominate
 * the row. It opens the same `GrammarPointDialog`, with the student's own
 * sentence as a custom example.
 */
function GrammarIssueRow({
  issue,
  l2Code,
  onOpenPoint,
}: {
  issue: GrammarIssue;
  l2Code: string;
  onOpenPoint: (id: string, quote: string) => void;
}) {
  const t = useT();

  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <span className="rounded bg-destructive/10 px-1.5 py-0.5 text-destructive">
          <span className="line-through decoration-destructive/50">{issue.quote}</span>
        </span>
        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="rounded bg-primary/10 px-1.5 py-0.5 font-medium text-primary">
          {issue.correction}
        </span>
      </div>

      {issue.explanation && (
        <div className="mt-2 text-sm text-muted-foreground">
          <MarkdownExplanation text={issue.explanation} l2Code={l2Code} />
        </div>
      )}

      <div className="mt-2.5">
        {issue.itemId ? (
          <button
            type="button"
            onClick={() => onOpenPoint(issue.itemId!, issue.quote)}
            className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 text-left text-xs transition-colors hover:border-primary/40 hover:bg-muted"
            title={t('title.focus_on_form')}
          >
            <BookOpen className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden />
            <span className="shrink-0 font-medium text-foreground">{issue.itemId}</span>
            {issue.itemTitle && (
              <span className="truncate text-muted-foreground">{issue.itemTitle}</span>
            )}
          </button>
        ) : (
          <span className="text-xs text-muted-foreground">{t('msg.no_grammar_matches')}</span>
        )}
      </div>
    </div>
  );
}

/**
 * Resolves the matched row and hands it to the SPEC-121 dialog.
 *
 * A separate component so the hook receives a real id (it is only mounted when
 * a chip was clicked). The dialog opens once the row arrives; rows are cached
 * per id for the session, so a second click is instant.
 */
function GrammarChipDialog({
  id,
  quote,
  onClose,
}: {
  id: string;
  quote: string;
  onClose: () => void;
}) {
  const row = useGrammarItem(id);
  return <GrammarPointDialog row={row} extraExamples={[quote]} onClose={onClose} />;
}
