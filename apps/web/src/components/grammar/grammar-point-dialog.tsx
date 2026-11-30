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
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        {/* The panel prints the point as its heading; this one names the dialog for
            screen readers without repeating it on screen. */}
        <DialogTitle className="sr-only">{t('title.focus_on_form')}</DialogTitle>
        {row && (
          <GrammarProgressProvider l2={l2.code}>
            <GrammarPointPanel
              row={row}
              scale="2025"
              extraExamples={extraExamples}
              matchedBank={matchedBank}
            />
          </GrammarProgressProvider>
        )}
      </DialogContent>
    </Dialog>
  );
}
