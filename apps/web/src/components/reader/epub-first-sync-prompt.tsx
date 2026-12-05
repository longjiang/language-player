'use client';

/**
 * First-enable prompt for the reader shelf (SPEC-130, decided 2026-12-05).
 *
 * Shown once per account, per app, before anything uploads. The user chooses:
 *
 * - **Sync all** — uploads what fits: per language and kind, the items within
 *   the plan's limit, and only those within the size cap. Everything else is
 *   removed from this device's shelf (the spec's D9), which is why the review
 *   list is shown first and names the count.
 * - **Delete all** — removes every local book after a second confirmation.
 * - **Not now** — nothing happens; the prompt returns on the next launch.
 *
 * The answer is stored per account so a second device is not asked the same
 * question about a shelf it does not have.
 */

import { useCallback, useEffect, useState } from 'react';
import { useT } from '@/hooks/use-t';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { log } from '@/lib/logger';

export interface FirstSyncCounts {
  /** Local books this device holds, per language. */
  books: Record<string, number>;
  /** Local images this device holds, per language. */
  images: Record<string, number>;
  /** How many of each pool will upload, and how many will be removed. */
  willUpload: number;
  willRemove: number;
  overSize: number;
}

const DECISION_KEY = 'lp-shelf-first-sync';

type Decision = 'synced' | 'deleted' | 'declined';

export function firstSyncDecision(): Decision | null {
  if (typeof window === 'undefined') return null;
  try {
    return (window.localStorage.getItem(DECISION_KEY) as Decision | null) ?? null;
  } catch {
    return null;
  }
}

function rememberDecision(decision: Decision): void {
  try {
    window.localStorage.setItem(DECISION_KEY, decision);
  } catch {
    /* private mode — the prompt simply asks again */
  }
}

export function EpubFirstSyncPrompt({
  counts,
  onSyncAll,
  onDeleteAll,
}: {
  /** Local shelf totals; null while they are being counted. */
  counts: FirstSyncCounts | null;
  onSyncAll: () => Promise<void>;
  onDeleteAll: () => Promise<void>;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [review, setReview] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Only ask when there is something to ask about, and only once.
    if (firstSyncDecision() !== null) return;
    if (!counts || counts.willUpload + counts.willRemove === 0) return;
    setOpen(true);
  }, [counts]);

  const decide = useCallback((decision: Decision) => {
    rememberDecision(decision);
    setOpen(false);
    log('[LP Web] Shelf: first-sync decision', {
      decision,
      willUpload: counts?.willUpload ?? 0,
      willRemove: counts?.willRemove ?? 0,
    });
  }, [counts]);

  const handleSyncAll = useCallback(async () => {
    setBusy(true);
    try {
      await onSyncAll();
      decide('synced');
    } finally {
      setBusy(false);
    }
  }, [onSyncAll, decide]);

  const handleDeleteAll = useCallback(async () => {
    setBusy(true);
    try {
      await onDeleteAll();
      decide('deleted');
    } finally {
      setBusy(false);
    }
  }, [onDeleteAll, decide]);

  if (!counts) return null;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) decide('declined'); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('title.sync_your_shelf')}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            {t('msg.first_sync_prompt', {
              books: counts.books ? Object.values(counts.books).reduce((a, b) => a + b, 0) : 0,
              images: counts.images ? Object.values(counts.images).reduce((a, b) => a + b, 0) : 0,
            })}
          </p>

          {review && (
            <div className="space-y-2 rounded-md border border-border bg-muted/40 p-3 text-xs">
              <p className="text-foreground">
                {t('msg.first_sync_will_upload', { n: counts.willUpload })}
              </p>
              {counts.willRemove > 0 && (
                <p className="text-destructive">
                  {t('msg.first_sync_will_remove', { n: counts.willRemove })}
                </p>
              )}
              {counts.overSize > 0 && (
                <p className="text-muted-foreground">
                  {t('msg.first_sync_over_size', { n: counts.overSize })}
                </p>
              )}
              <p className="text-muted-foreground">{t('msg.first_sync_irreversible')}</p>
            </div>
          )}

          {confirmDelete ? (
            <div className="space-y-3">
              <p className="text-sm text-destructive">{t('msg.first_sync_confirm_delete')}</p>
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => setConfirmDelete(false)} disabled={busy}>
                  {t('action.cancel')}
                </Button>
                <Button variant="destructive" size="sm" onClick={() => void handleDeleteAll()} disabled={busy}>
                  {t('action.delete_all')}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => decide('declined')}
                disabled={busy}
              >
                {t('action.not_now')}
              </Button>
              <Button variant="outline" size="sm" onClick={() => setConfirmDelete(true)} disabled={busy}>
                {t('action.delete_all')}
              </Button>
              {!review ? (
                <Button size="sm" onClick={() => setReview(true)} disabled={busy}>
                  {t('action.review_list')}
                </Button>
              ) : (
                <Button size="sm" onClick={() => void handleSyncAll()} disabled={busy}>
                  {t('action.sync_all')}
                </Button>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
