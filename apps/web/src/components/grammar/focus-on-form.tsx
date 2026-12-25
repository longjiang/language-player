'use client';

import { useMemo, useState } from 'react';
import { BookOpen, Play } from 'lucide-react';
import { TBLT_HSK4_FOCUS_ON_FORM_INSTRUCTION, type FocusOnFormPoint } from '@langplayer/textbooks';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/providers/language-provider';
import { useSettingsContext } from '@/providers/settings-provider';
import { useInstructionTranslation } from '@/components/textbook/use-instruction-translation';
import { snippetContext } from '@/lib/saved-source-navigation';
import { TokenizedText } from '@/components/tokenized-text';
import { useGrammarTranslation } from '@/components/grammar/use-grammar-translation';
import { useGrammarItem, type GrammarItemRow } from '@/components/grammar/use-grammar-item';
import { GrammarPointDialog } from '@/components/grammar/grammar-point-dialog';
import {
  highlightForms,
  rowExamples,
  rowLectureUrl,
  rowTitle,
} from '@/lib/grammar';

/**
 * The **Focus on Form** section at the foot of a task (SPEC-121).
 *
 * One chip per grammar point the task declares. The chip is a reference the task hands the
 * student — the pattern it turns on, translated into their L1, with the one sentence that shows
 * it in this task's context — and the full detail view (SPEC-119) opens behind it, reusing
 * `GrammarPointPanel` rather than restating it.
 *
 * The heading carries an instruction in L2 — "while completing the task, did you notice these
 * structures?" — because the section appears *after* the exercise and has to say what it is for.
 * It is instructional prose, so it follows the instructions' rule: tokenized, with a machine
 * translation underneath when `display.translation` is on.
 *
 * Renders nothing when the task declares no points, which is how the section stays absent from
 * the other 23 tasks in the unit.
 */
export function FocusOnFormSection({ points }: { points: FocusOnFormPoint[] }) {
  const t = useT();
  const { l1, l2 } = useLanguage();
  const { getL2 } = useSettingsContext();
  const [open, setOpen] = useState<GrammarItemRow | null>(null);
  const [openExamples, setOpenExamples] = useState<string[]>([]);

  // Same switch as the task instructions above: the L2 line is the content, the L1 line is
  // support, and the learner decides whether it is shown.
  const showTranslation = getL2(l2.code).display.translation;
  const instructionTranslation = useInstructionTranslation(
    TBLT_HSK4_FOCUS_ON_FORM_INSTRUCTION,
    l1.code,
    l2.code,
    showTranslation,
  );

  if (points.length === 0) return null;

  const onOpen = (row: GrammarItemRow, examples: string[]) => {
    setOpenExamples(examples);
    setOpen(row);
  };

  return (
    <section className="border-t border-border pt-5" aria-labelledby="focus-on-form-heading">
      {/* A major section, not a caption: the heading is body-size-plus so it reads as the
          page's last stop rather than as another line of the task's prose. */}
      <h2 id="focus-on-form-heading" className="text-2xl font-semibold tracking-tight text-foreground">
        {t('title.focus_on_form')}
      </h2>
      <div className="mt-4 text-sm text-foreground">
        <TokenizedText context={snippetContext('grammar','Grammar')} text={TBLT_HSK4_FOCUS_ON_FORM_INSTRUCTION} l2Code={l2.code} />
      </div>
      {instructionTranslation && (
        <p className="mt-1 text-xs text-muted-foreground">{instructionTranslation}</p>
      )}
      {/* One column: a chip carries a full sentence and its translation, so a two-up grid
          squeezed both and broke lines mid-sentence on narrow laptops. */}
      <div className="mt-4 flex flex-col gap-3">
        {points.map((point) => (
          <GrammarChip key={point.grammarPointId} point={point} onOpen={onOpen} />
        ))}
      </div>
      <GrammarPointDialog
        row={open}
        extraExamples={openExamples}
        onClose={() => {
          setOpen(null);
          setOpenExamples([]);
        }}
      />
    </section>
  );
}

/**
 * One grammar point as a card-wide button.
 *
 * The lecture is a **sibling** link, not a nested one: a button inside a button is invalid and
 * unreachable by keyboard, and the two targets mean different things (open the detail view vs
 * leave for a video). When there is no lecture the icon moves inside the button, so the whole
 * card still opens the dialog.
 *
 * A chip whose row has not loaded — or whose id the corpus no longer has — renders nothing. A
 * gap beats a card with the wrong point on it, and the task itself is unaffected.
 */
function GrammarChip({
  point,
  onOpen,
}: {
  point: FocusOnFormPoint;
  onOpen: (row: GrammarItemRow, examples: string[]) => void;
}) {
  const t = useT();
  const { l2 } = useLanguage();
  const row = useGrammarItem(point.grammarPointId);

  const title = row ? rowTitle('2025', row) : '';
  const highlight = useMemo(() => (row ? highlightForms('2025', row) : []), [row]);

  // The first custom sentence wins; otherwise the first of the syllabus examples. Only one
  // sentence is shown: the chip points at the point, the dialog is where the list lives.
  const example = useMemo(() => {
    if (!row) return '';
    const custom = (point.examples ?? []).map((s) => s.trim()).filter(Boolean);
    return custom[0] ?? rowExamples('2025', row)[0] ?? '';
  }, [point.examples, row]);

  // A failed translation falls back to the source text, which must not be printed twice
  // under the line it is translating (the same rule the detail view's examples follow).
  const titleTranslation = useGrammarTranslation(title);
  const exampleTranslation = useGrammarTranslation(example);
  const showTitleTranslation = titleTranslation !== '' && titleTranslation !== title;
  const showExampleTranslation = exampleTranslation !== '' && exampleTranslation !== example;

  if (!row) return null;

  const lecture = rowLectureUrl('2025', row);
  const content = (
    <>
      <span className="flex items-start gap-2">
        {!lecture && (
          <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
        )}
        <span className="min-w-0 text-sm font-medium text-foreground">
          <TokenizedText context={snippetContext('grammar','Grammar')} text={title} l2Code={l2.code} highlightForms={highlight} />
        </span>
      </span>
      {showTitleTranslation && (
        <span className="mt-0.5 block text-xs text-muted-foreground">{titleTranslation}</span>
      )}
      {example && (
        // Bulleted, and with a little air above it: the example is a different kind of line
        // from the pattern's name, and on a full-width chip the two otherwise read as one
        // paragraph. The translation sits inside the bullet's column so it lines up under the
        // sentence rather than under the dot.
        <span className="mt-4 flex items-start gap-1.5 text-sm text-foreground">
          <span aria-hidden className="shrink-0 text-muted-foreground">
            •
          </span>
          <span className="min-w-0 flex-1">
            <TokenizedText context={snippetContext('grammar','Grammar')} text={example} l2Code={l2.code} highlightForms={highlight} />
            {showExampleTranslation && (
              <span className="mt-0.5 block text-xs italic text-muted-foreground">
                {exampleTranslation}
              </span>
            )}
          </span>
        </span>
      )}
    </>
  );

  return (
    <div className="flex items-start gap-3 rounded-lg border border-border bg-card p-3 transition-colors hover:border-primary/40">
      {lecture && (
        <a
          href={lecture}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t('action.watch_video_lecture')}
          className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border text-primary transition-colors hover:bg-muted"
        >
          <Play className="h-4 w-4" />
        </a>
      )}
      <button
        type="button"
        onClick={() => onOpen(row, (point.examples ?? []).map((s) => s.trim()).filter(Boolean))}
        className="min-w-0 flex-1 text-left"
      >
        {content}
      </button>
    </div>
  );
}
