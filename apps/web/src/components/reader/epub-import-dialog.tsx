'use client';

import { useT } from '@/hooks/use-t';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { EpubFileError } from '@/components/reader/epub-upload';
import type { ShelfQuota } from '@/lib/shelf-sync';
import { PRO_SHELF_PER_LANGUAGE } from '@langplayer/shared';

interface EpubImportDialogProps {
  /** Files that could not be imported (empty hides the dialog). */
  failures: EpubFileError[];
  /** Names of skipped duplicate selections, not failures. */
  duplicates?: string[];
  quota?: ShelfQuota;
  onClose: () => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function EpubImportDialog({ failures, duplicates = [], quota, onClose }: EpubImportDialogProps) {
  const t = useT();
  const quotaFailures = failures.filter(f => f.reasonKey === 'msg.sync_shelf_reason_limit');
  const otherFailures = failures.filter(f => f.reasonKey !== 'msg.sync_shelf_reason_limit');
  const quotaMessage = quota ? (quota.count !== undefined && quota.isPro !== undefined
    ? t(quota.isPro || quota.limit >= PRO_SHELF_PER_LANGUAGE ? 'msg.epub_import_quota_pro' : 'msg.epub_import_quota_free', {
        count: quota.count, limit: quota.limit, proLimit: PRO_SHELF_PER_LANGUAGE,
      })
    : t('msg.epub_import_quota_limit', { limit: quota.limit })) : t('msg.sync_shelf_reason_limit');
  const failureList = (items: EpubFileError[]) => (
    <ul className="space-y-2">
      {items.map((f, i) => (
        <li key={`${f.fileName}-${i}`} className="rounded-md border border-border bg-muted/40 px-3 py-2">
          <p className="break-all font-medium text-foreground">{f.fileName}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {formatFileSize(f.fileSize)} · {t(f.reasonKey, f.reasonValues)}
          </p>
        </li>
      ))}
    </ul>
  );

  return (
    <Dialog open={failures.length > 0 || duplicates.length > 0} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t(failures.length ? 'title.import_issues' : 'title.duplicate_books')}</DialogTitle>
          <DialogDescription>{quotaFailures.length && !otherFailures.length ? quotaMessage : t(failures.length ? 'msg.epub_import_failures' : 'msg.epub_import_duplicates')}</DialogDescription>
        </DialogHeader>
        <div className="max-h-72 space-y-3 overflow-auto pr-1">
        {quotaFailures.length > 0 && <section aria-label={quotaMessage}>
          {otherFailures.length > 0 && <p className="mb-2 text-sm text-muted-foreground">{quotaMessage}</p>}
          {failureList(quotaFailures)}
        </section>}
        {otherFailures.length > 0 && failureList(otherFailures)}
        {duplicates.length > 0 && <section aria-label={t('title.duplicate_books')}>
          {failures.length > 0 && <p className="mb-2 text-sm text-muted-foreground">{t('msg.epub_import_duplicates')}</p>}
          <ul className="space-y-2">
            {duplicates.map((name, i) => (
              <li key={`${name}-${i}`} className="rounded-md border border-border bg-muted/40 px-3 py-2 break-all font-medium text-foreground">{name}</li>
            ))}
          </ul>
        </section>}
        </div>
        <DialogFooter showCloseButton closeLabel={t('action.close')} />
      </DialogContent>
    </Dialog>
  );
}
