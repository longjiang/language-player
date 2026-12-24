'use client';

import { useState } from 'react';
import { useT } from '@/hooks/use-t';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { EpubUploadResult } from './epub-upload';
import type { BookImportCapacity } from '@/lib/book-import-capacity';

interface Props {
  selection: EpubUploadResult;
  capacity: BookImportCapacity;
  onCancel: () => void;
  onConfirm: (selection: EpubUploadResult) => void;
}

/** No file read happens here: this dialog owns only the selected indices. */
export function EpubImportCapacityDialog({ selection, capacity, onCancel, onConfirm }: Props) {
  const t = useT();
  const [selected, setSelected] = useState(() => new Set(selection.files.slice(0, capacity.remaining).map((_, i) => i)));
  const toggle = (index: number) => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(index)) next.delete(index);
    else if (next.size < capacity.remaining) next.add(index);
    return next;
  });
  const confirm = () => {
    if (!selected.size || selected.size > capacity.remaining) return;
    onConfirm({ files: selection.files.filter((_, index) => selected.has(index)), failures: selection.failures });
  };
  return (
    <Dialog open onOpenChange={open => { if (!open) onCancel(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('title.book_import_capacity')}</DialogTitle>
          <DialogDescription>{t('msg.epub_import_capacity', {
            count: capacity.count, limit: capacity.limit, remaining: capacity.remaining, selected: selection.files.length,
          })}</DialogDescription>
        </DialogHeader>
        {capacity.pending > 0 && <p className="text-sm text-muted-foreground">{t('msg.epub_import_capacity_pending', { pending: capacity.pending })}</p>}
        <p className="text-sm text-muted-foreground">{t('msg.epub_import_capacity_hint', { remaining: capacity.remaining })}</p>
        <div className="max-h-64 space-y-1 overflow-auto rounded-md border border-border p-2">
          {selection.files.map((file, index) => {
            const checked = selected.has(index);
            const disabled = !checked && selected.size >= capacity.remaining;
            return (
              <label key={index} className={`flex items-start gap-3 rounded px-2 py-2 ${disabled ? 'opacity-60' : 'cursor-pointer hover:bg-muted'}`}>
                <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-primary" checked={checked} disabled={disabled} onChange={() => toggle(index)} />
                <span className="min-w-0 break-all text-sm text-foreground">{file.fileName}</span>
              </label>
            );
          })}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>{t('action.cancel')}</Button>
          <Button disabled={!selected.size || selected.size > capacity.remaining} onClick={confirm}>{t('action.import')} ({selected.size})</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
