'use client';

import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/providers/language-provider';
import { GrammarProgressProvider } from '@/providers/grammar-progress-provider';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { GrammarPointPanel } from '@/components/grammar/grammar-point-panel';
import type { GrammarItemRow } from '@/components/grammar/use-grammar-item';
import { detailHref } from '@/lib/grammar';

/**
 * A grammar point's detail view in a modal (SPEC-121).
 *
 * The body is `GrammarPointPanel` — the same component the SPEC-119 detail page renders — so the
 * dialog is not a second, thinner implementation of the detail view. Two things differ from the
 * page on purpose: there is no list navigation (a modal opened from a task has no filtered list
 * to walk) and the progress provider is mounted here, because a task page is not inside the
 * grammar layout that supplies it.
 *
 * The matched 2010 point links to the grammar browser: it is a real page, and following it is
 * the reader asking to leave the task.
 */
export function GrammarPointDialog({
  row,
  extraExamples,
  onClose,
}: {
  /** The row to show, or null when the dialog is closed. */
  row: GrammarItemRow | null;
  /** Task-specific sentences, printed above the row's own (SPEC-121). */
  extraExamples: string[];
  onClose: () => void;
}) {
  const t = useT();
  const { l1, l2 } = useLanguage();

  const matchedBank =
    row && row.matched_bank_id
      ? {
          href: detailHref(l1.code, l2.code, '2010', row.matched_bank_id, ''),
          label: `${row['2010_code']} ${row['2010_structure']}`,
        }
      : null;

  return (
    <Dialog open={row !== null} onOpenChange={(open) => !open && onClose()}>
      {/* `grid-cols-1` is load-bearing. `DialogContent` is a grid, and a grid's implicit
          column is sized to *max-content*: the examples are long CJK lines, so the column grew
          to fit one unbroken line (680 px inside a 672 px dialog) and the text was clipped
          instead of wrapping. `grid-cols-1` pins the track to `minmax(0, 1fr)`, i.e. the
          dialog's width, and `min-w-0` lets the panel shrink below its min-content width.
          The extra width (`max-w-3xl` rather than `2xl`) is what keeps the dictionary's five
          tab labels from collapsing to icons once the content is contained. */}
      <DialogContent className="max-h-[85vh] grid-cols-1 overflow-y-auto sm:max-w-3xl">
        {/* The panel prints the point as its heading; this one names the dialog for
            screen readers without repeating it on screen. */}
        <DialogTitle className="sr-only">{t('title.focus_on_form')}</DialogTitle>
        {row && (
          <div className="min-w-0">
            <GrammarProgressProvider l2={l2.code}>
              <GrammarPointPanel
                row={row}
                scale="2025"
                extraExamples={extraExamples}
                matchedBank={matchedBank}
              />
            </GrammarProgressProvider>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
