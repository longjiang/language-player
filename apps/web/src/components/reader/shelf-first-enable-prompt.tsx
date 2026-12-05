'use client';

/**
 * The first-enable dialog for the reader shelf (SPEC-130 § First enable,
 * revised 2026-12-05).
 *
 * Books and images are two separate dialogs and two separate processes, so this
 * component takes the plan and needs no knowledge of which kind it is showing.
 * The page owns the lists because only it knows what is on the local shelf and
 * what the server will accept.
 *
 * The dialog cannot be dismissed: there is no close control, Escape and an
 * outside click do nothing, and the only ways out are the two actions. That is
 * deliberate — an unanswered prompt used to leave the shelf half-unsynced with
 * no way to tell, and "not now" made a once-only decision the user could put off
 * indefinitely.
 *
 * Each action does exactly what its list says: `onUploadAll` uploads the items
 * in `upload`, `onRemoveAll` removes the items in `remove`. Nothing outside the
 * two lists is touched.
 */

import { useCallback, useEffect, useState } from 'react';
import { useT } from '@/hooks/use-t';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Loader2 } from 'lucide-react';
import { PRODUCT_VERSION } from '@langplayer/shared';

/** Answer per account, per kind: books and images are separate processes. */
export type FirstEnableKind = 'books' | 'images';

const DECISION_PREFIX = 'lp-shelf-first-enable';

function decisionKey(kind: FirstEnableKind): string {
  return `${DECISION_PREFIX}:${kind}`;
}

/** Whether this kind still needs its dialog. */
export function showFirstEnable(kind: FirstEnableKind): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(decisionKey(kind)) === null;
  } catch {
    // Private mode or blocked storage: do not trap the user behind a dialog
    // that can never record its answer.
    return false;
  }
}

export function rememberFirstEnable(kind: FirstEnableKind, decision = 'answered'): void {
  try {
    window.localStorage.setItem(decisionKey(kind), decision);
  } catch {
    /* private mode — the dialog asks again next time */
  }
}

/** Reactive form of `showFirstEnable`, so the dialog unmounts once answered. */
export function useFirstEnable(kind: FirstEnableKind): [boolean, () => void] {
  const [needed, setNeeded] = useState(() => showFirstEnable(kind));
  useEffect(() => {
    setNeeded(showFirstEnable(kind));
  }, [kind]);
  const answer = useCallback(() => {
    rememberFirstEnable(kind);
    setNeeded(false);
  }, [kind]);
  return [needed, answer];
}

export interface ShelfCandidate {
  /** Stable key for the row (the local id). */
  id: string;
  name: string;
  /** Bytes, as the local record reports them. */
  byteSize: number;
  /** Grouping label — the language this item counts against. */
  l2: string;
}

export interface ShelfRemoval extends ShelfCandidate {
  /** Which rule disqualified it: the per-language limit, or the byte cap. */
  reason: 'limit' | 'size';
}

/**
 * Which shelf this dialog is about. Books and images are separate processes
 * with separate pools, and they read differently ("your books" vs "your
 * images"), so the copy is chosen here rather than by the caller.
 */
export type FirstEnableSubject = 'books' | 'images';

/** The copy for one subject: title, intro, plan (Pro / free) and consequence. */
const COPY = {
  books: {
    titleKey: 'title.sync_your_shelf',
    introKey: 'msg.sync_shelf_intro',
    planProKey: 'msg.sync_shelf_plan_pro',
    planFreeKey: 'msg.sync_shelf_plan_free',
    consequenceKey: 'msg.sync_shelf_consequence',
  },
  images: {
    titleKey: 'title.sync_your_images',
    introKey: 'msg.sync_images_intro',
    planProKey: 'msg.sync_images_plan_pro',
    planFreeKey: 'msg.sync_images_plan_free',
    consequenceKey: 'msg.sync_images_consequence',
  },
} as const;

export interface FirstEnablePromptProps {
  /** Books or images — decides every noun in the copy. */
  subject: FirstEnableSubject;
  /** Whether these are books or images — only the vocabulary differs. */
  uploading: ShelfCandidate[];
  removing: ShelfRemoval[];
  /** Null while the lists are still being computed (images downscale first). */
  ready: boolean;
  /** Plan facts for the copied sentence. */
  isPro: boolean;
  limit: number;
  proLimit: number;
  /** The byte cap in whole MB, as the copy states it. */
  maxMb: number;
  onUploadAll: () => Promise<void>;
  onRemoveAll: () => Promise<void>;
  /** Called after either action succeeds, so the caller can stop rendering it. */
  onAnswered?: () => void;
}

/** "12.3 MB" — the row sizes, in the unit the sentence uses. */
export function formatSize(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(mb >= 10 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function groupByLanguage<T extends { l2: string }>(items: T[]): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const list = groups.get(item.l2) ?? [];
    list.push(item);
    groups.set(item.l2, list);
  }
  return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

export function FirstEnablePrompt({
  subject,
  uploading,
  removing,
  ready,
  isPro,
  limit,
  proLimit,
  maxMb,
  onUploadAll,
  onRemoveAll,
  onAnswered,
}: FirstEnablePromptProps) {
  const t = useT();
  const copy = COPY[subject];
  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  /**
   * Nothing to decide: no item qualifies for upload and nothing is being
   * removed. There is no question to ask, so the dialog does not appear — and
   * the answer is recorded, which stops the caller re-computing the lists on
   * every launch (for images that means re-downscaling the whole gallery).
   */
  const nothingToDo = ready && uploading.length === 0 && removing.length === 0;
  useEffect(() => {
    if (nothingToDo) onAnswered?.();
  }, [nothingToDo, onAnswered]);

  const handleUpload = useCallback(async () => {
    setBusy('upload');
    try {
      await onUploadAll();
      onAnswered?.();
    } finally {
      setBusy(null);
    }
  }, [onUploadAll, onAnswered]);

  const handleRemove = useCallback(async () => {
    setBusy('remove');
    try {
      await onRemoveAll();
      onAnswered?.();
    } finally {
      setBusy(null);
    }
  }, [onRemoveAll, onAnswered]);

  if (nothingToDo) return null;

  return (
    <Dialog open>
      <DialogContent
        className="max-h-[92vh] min-w-0 overflow-hidden sm:max-w-lg"
        // Blocking by construction: no close button, and Escape/outside click
        // are refused while the user has not chosen.
        showCloseButton={false}
        onEscapeKeyDown={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{t(copy.titleKey)}</DialogTitle>
        </DialogHeader>

        <div className="max-h-[85vh] min-w-0 space-y-3 overflow-y-auto overflow-x-hidden">
          <p className="break-words text-sm text-foreground">
            {t(copy.introKey, { version: PRODUCT_VERSION })}
          </p>
          <p className="break-words text-sm text-muted-foreground">
            {isPro
              ? t(copy.planProKey, { n: proLimit, size: maxMb })
              : t(copy.planFreeKey, { n: limit, size: maxMb, pro: proLimit })}
          </p>
          {removing.length > 0 && (
            <p className="break-words text-sm text-destructive">
              {t(copy.consequenceKey)}
            </p>
          )}

          {!ready ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t('msg.loading')}
            </div>
          ) : (
            <>
              {uploading.length > 0 && (
                <section className="min-w-0 space-y-1">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {t('msg.sync_shelf_will_upload')}
                  </h3>
                  <div className="max-h-40 min-w-0 overflow-y-auto overflow-x-hidden rounded-md border border-border bg-muted/30 p-2">
                    {groupByLanguage(uploading).map(([l2, items]) => (
                      <div key={l2} className="mb-2 min-w-0 last:mb-0">
                        <p className="text-xs font-medium text-foreground">{l2}</p>
                        <ul className="space-y-0.5">
                          {items.map((item) => (
                            <li
                              key={item.id}
                              className="flex items-baseline justify-between gap-2 text-xs text-muted-foreground"
                            >
                              <span className="min-w-0 truncate" title={item.name}>
                                {item.name}
                              </span>
                              <span className="shrink-0 tabular-nums">
                                {formatSize(item.byteSize)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {removing.length > 0 && (
                <section className="min-w-0 space-y-1">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-destructive">
                    {t('msg.sync_shelf_will_remove')}
                  </h3>
                  <div className="max-h-40 min-w-0 overflow-y-auto overflow-x-hidden rounded-md border border-destructive/30 bg-destructive/5 p-2">
                    {groupByLanguage(removing).map(([l2, items]) => (
                      <div key={l2} className="mb-2 min-w-0 last:mb-0">
                        <p className="text-xs font-medium text-foreground">{l2}</p>
                        <ul className="space-y-0.5">
                          {items.map((item) => (
                            <li key={item.id} className="text-xs">
                              <span className="flex items-baseline justify-between gap-2 text-muted-foreground">
                                <span className="min-w-0 truncate" title={item.name}>
                                {item.name}
                              </span>
                                <span className="shrink-0 tabular-nums">
                                  {formatSize(item.byteSize)}
                                </span>
                              </span>
                              <span className="text-destructive">
                                {item.reason === 'limit'
                                  ? t('msg.sync_shelf_reason_limit')
                                  : t('msg.sync_shelf_reason_size', { size: maxMb })}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </section>
              )}

            </>
          )}

          {confirmRemove ? (
            <div className="space-y-2 rounded-md border border-destructive/40 bg-destructive/10 p-3">
              <p className="text-xs text-destructive">{t('msg.first_sync_confirm_delete')}</p>
              <div className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmRemove(false)}
                  disabled={busy !== null}
                >
                  {t('action.cancel')}
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => void handleRemove()}
                  disabled={busy !== null}
                >
                  {busy === 'remove' && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                  {t('action.remove_all')}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setConfirmRemove(true)}
                disabled={busy !== null}
              >
                {t('action.remove_all')}
              </Button>
              <Button
                size="sm"
                onClick={() => void handleUpload()}
                disabled={busy !== null || !ready || uploading.length === 0}
              >
                {busy === 'upload' && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                {t('action.upload_all')}
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
