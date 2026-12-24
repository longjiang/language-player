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

interface EpubImportDialogProps {
  /** Files that could not be imported (empty hides the dialog). */
  failures: EpubFileError[];
  /** Names of skipped duplicate selections, not failures. */
  duplicates?: string[];
  onClose: () => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function EpubImportDialog({ failures, duplicates = [], onClose }: EpubImportDialogProps) {
  const t = useT();

  return (
    <Dialog open={failures.length > 0 || duplicates.length > 0} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t(failures.length ? 'title.import_issues' : 'title.duplicate_books')}</DialogTitle>
          <DialogDescription>{t(failures.length ? 'msg.epub_import_failures' : 'msg.epub_import_duplicates')}</DialogDescription>
        </DialogHeader>
        <div className="max-h-72 space-y-3 overflow-auto pr-1">
        {failures.length > 0 && <ul className="space-y-2">
          {failures.map((f, i) => (
            <li key={`${f.fileName}-${i}`} className="rounded-md border border-border bg-muted/40 px-3 py-2">
              <p className="break-all font-medium text-foreground">{f.fileName}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {formatFileSize(f.fileSize)} · {t(f.reasonKey, f.reasonValues)}
              </p>
            </li>
          ))}
        </ul>}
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
