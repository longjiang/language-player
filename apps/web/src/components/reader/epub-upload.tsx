'use client';

import { useState, useRef, useCallback, useId } from 'react';
import { EBOOK_SYNC_MAX_BYTES } from '@langplayer/shared';
import { BOOK_IMPORT_FORMATS } from '@langplayer/utils';
import { useT } from '@/hooks/use-t';
import { logwarn } from '@/lib/logger';
import { Button } from '@/components/ui/button';
import {
  Upload, FileText,
} from 'lucide-react';
import {
  folderFilesFromDrop,
  unwrapEpubZip,
  zipEpubFolder,
  type EpubFolderDrop,
} from '@/lib/epub-folder';

/**
 * True when any item in a drag-drop `DataTransfer` is a directory (an
 * extracted EPUB folder). A drop of one or more plain files — including a
 * multi-file selection of `.epub` files — never contains a directory entry,
 * so it must go through the normal file handler, not the folder-EPUB import.
 */
function dropHasDirectory(items: DataTransferItemList | DataTransferItem[]): boolean {
  const list = Array.from(items);
  for (const item of list) {
    const getEntry = (item as unknown as { webkitGetAsEntry?: () => FileSystemEntry | null }).webkitGetAsEntry;
    const entry = getEntry?.call(item);
    if (entry?.isDirectory) return true;
  }
  return false;
}

/** A successfully read .epub file, ready to be stored. */
export interface EpubFileInput {
  data: ArrayBuffer;
  fileName: string;
  fileSize: number;
}

/** A file that could not be imported, with the reason as a translation key. */
export interface EpubFileError {
  fileName: string;
  fileSize: number;
  reasonKey: string;
  /** Values for the key's placeholders (e.g. `{ format: 'PDF' }`). */
  reasonValues?: Record<string, string>;
}

export interface EpubUploadResult {
  files: Array<{ fileName: string; fileSize: number; read: () => Promise<EpubFileInput | null> }>;
  failures: EpubFileError[];
}

interface EpubUploadProps {
  /** Defer byte reads until all the provisional cards have been published. */
  onFilesProcessed: (result: EpubUploadResult) => void;
  /** Global error message to display (e.g. parse failure from parent). */
  error?: string | null;
  /** Compact variant for embedding above the bookshelf. */
  compact?: boolean;
  /** Book-card-sized dashed tile rendered inline in the bookshelf grid. */
  slot?: boolean;
  /** Override the picker button label (the dashboard says "Upload"). */
  buttonLabelKey?: string;
  /** Centered compact drop zone for a fixed-footprint dashboard widget. */
  dense?: boolean;
}

export function EpubUpload({
  onFilesProcessed,
  error,
  compact = false,
  slot = false,
  buttonLabelKey = 'action.browse',
  dense = false,
}: EpubUploadProps) {
  const t = useT();
  const formatsId = useId();
  const limitsId = useId();
  const helpIds = formatsId + ' ' + limitsId;
  const maxMb = EBOOK_SYNC_MAX_BYTES / (1024 * 1024);
  const uploadLimit = t('msg.book_upload_limit', { size: maxMb });
  const formats = BOOK_IMPORT_FORMATS;
  const formatLabels = (
    <div id={formatsId} dir="ltr" className="mx-auto flex max-w-40 flex-wrap justify-center gap-1.5">
      {formats.map(format => (
        <span key={format} className="rounded-md border border-border bg-muted/60 px-1.5 py-0.5 text-[11px] font-medium tracking-wide text-foreground">
          {format}
        </span>
      ))}
    </div>
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  const handleFiles = useCallback(async (files: FileList | File[]) => {
    const list = Array.from(files);
    const failures: EpubFileError[] = [];
    const selected: EpubUploadResult['files'] = [];
    for (const file of list) {
      const fileName = file.name;
      const fileSize = file.size;
      if (!/\.(epub|pdf|fb2|mobi|azw3|zip)$/i.test(fileName)) {
        failures.push({ fileName, fileSize, reasonKey: 'msg.epub_not_supported' });
        continue;
      }
      if (fileSize > EBOOK_SYNC_MAX_BYTES) {
        failures.push({ fileName, fileSize, reasonKey: 'msg.sync_shelf_reason_size', reasonValues: { size: String(maxMb) } });
        continue;
      }
      selected.push({
        fileName, fileSize,
        async read() {
          if (/\.zip$/i.test(fileName)) {
            const book = await unwrapEpubZip(file);
            return book ? { ...book, fileSize: book.data.byteLength } : null;
          }
          return { data: await file.arrayBuffer(), fileName, fileSize };
        },
      });
    }
    onFilesProcessed({ files: selected, failures });
  }, [maxMb, onFilesProcessed]);

  const importFolderFiles = useCallback(async (dropped: EpubFolderDrop) => {
    const { files: folderFiles, folderName } = dropped;
    const looksLikeEpub = folderFiles.some(
      (f) => f.path === 'mimetype' || /(^|\/)content\.opf$/i.test(f.path),
    );
    if (!looksLikeEpub) {
      onFilesProcessed({
        files: [],
        failures: [{ fileName: folderName, fileSize: 0, reasonKey: 'msg.epub_not_supported' }],
      });
      return;
    }
    const fileName = /\.epub$/i.test(folderName) ? folderName : folderName + '.epub';
    onFilesProcessed({
      files: [{
        fileName, fileSize: 0,
        async read() {
          const data = await zipEpubFolder(folderFiles);
          return { data, fileName, fileSize: data.byteLength };
        },
      }],
      failures: [],
    });
  }, [onFilesProcessed]);

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    // A drop is a folder-EPUB import only when it actually contains a
    // directory entry. A single `.epub`/`.zip` file — and, crucially, a
    // multi-file selection of `.epub` files — never does, so it must go
    // through the normal file handler. (Previously a multi-file `.epub` drop
    // was misrouted here and rejected as "not an epub".)
    if (dropHasDirectory(e.dataTransfer.items)) {
      // Reading a dropped directory can reject (a file was moved/deleted while
      // the drop was in flight, a permission error): report it in the import
      // dialog instead of leaving an unhandled rejection in the drop handler.
      try {
        const dropped = await folderFilesFromDrop(e.dataTransfer.items);
        if (dropped) await importFolderFiles(dropped);
      } catch (err) {
        logwarn(`EPUB drop: the dropped folder could not be read — ${(err as Error)?.message ?? err}`);
        onFilesProcessed({
          files: [],
          failures: [{ fileName: 'folder', fileSize: 0, reasonKey: 'msg.epub_file_unreadable' }],
        });
      }
      return;
    }
    if (e.dataTransfer.files.length > 0) handleFiles(e.dataTransfer.files);
  }, [handleFiles, importFolderFiles, onFilesProcessed]);

  const input = (
    <input
      ref={fileInputRef}
      type="file"
      accept=".epub,.pdf,.fb2,.mobi,.azw3,.epub.zip,.zip"
      multiple
      aria-describedby={helpIds}
      hidden
      onChange={(e) => {
        if (e.target.files && e.target.files.length > 0) handleFiles(e.target.files);
        e.target.value = '';
      }}
    />
  );

  if (dense) {
    return (
      <div className="flex min-h-0 w-full flex-1 flex-col items-center justify-center gap-1">
        <div
          role="button"
          tabIndex={0}
          aria-label={t('msg.drop_epub_here')}
          aria-describedby={helpIds}
          onDrop={handleDrop}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => {
            // The nested native button already handles its own keyboard click.
            // Only activate the dashed drop target itself on Enter or Space.
            if (e.target !== e.currentTarget) return;
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          className={`
            flex h-full min-h-0 w-full flex-1 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed px-2 py-1.5 text-center transition-all hover:border-primary/60 hover:bg-primary/5
            focus:outline-none focus-visible:ring-2 focus-visible:ring-primary
            ${dragOver ? 'border-primary bg-primary/5' : 'border-muted-foreground/30'}
          `}
        >
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={(e) => {
              e.stopPropagation();
              fileInputRef.current?.click();
            }}
          >
            <Upload aria-hidden="true" className="h-4 w-4" />
            {t(buttonLabelKey)}
          </Button>
          <div id={formatsId} dir="ltr" className="flex max-w-full flex-wrap justify-center gap-x-2 gap-y-0.5 text-xs font-medium leading-tight text-muted-foreground">
            {formats.map(format => <span key={format} className="whitespace-nowrap">{format}</span>)}
          </div>
          <p id={limitsId} className="max-w-full text-center text-[11px] leading-snug text-muted-foreground">{uploadLimit}</p>
          {input}
        </div>
        {error && (
          <p className="line-clamp-2 w-full text-start text-[10px] leading-snug text-destructive">{error}</p>
        )}
      </div>
    );
  }

  if (slot) {
    return (
      <div className="flex h-full flex-col items-start gap-2 p-2">
        <div
          role="button"
          tabIndex={0}
          aria-label={t('action.browse')}
          aria-describedby={helpIds}
          onDrop={handleDrop}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          className={`
            flex aspect-[2/3] w-full cursor-pointer hover:border-primary/60 hover:bg-primary/5 flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed p-3 text-center transition-all
            focus:outline-none focus-visible:ring-2 focus-visible:ring-primary
            ${dragOver ? 'border-primary bg-primary/5' : 'border-muted-foreground/30'}
          `}
        >
          <Upload aria-hidden="true" className="h-6 w-6 text-primary" />
          <p className="text-sm font-semibold">
            {t('msg.drop_epub_here')}
          </p>
          <div className="mt-1">{formatLabels}</div>
          <p id={limitsId} className="mb-1 text-xs font-medium text-muted-foreground">{uploadLimit}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              fileInputRef.current?.click();
            }}
          >
            <FileText className="mr-1.5 h-4 w-4" />
            {t(buttonLabelKey)}
          </Button>
          {input}
          {error && (
            <p className="text-xs text-destructive">{error}</p>
          )}
        </div>
        <span className="w-full truncate text-sm font-medium text-muted-foreground">
          {t('msg.add_book')}
        </span>
      </div>
    );
  }

  return (
    <div className={`flex flex-col items-center justify-center ${compact ? '' : 'min-h-[40vh]'}`}>
      <div
        onDrop={handleDrop}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        className={`
          w-full max-w-lg rounded-xl border-2 border-dashed text-center transition-all
          ${compact ? 'p-6' : 'p-10'}
          ${dragOver ? 'border-primary bg-primary/5' : 'border-muted-foreground/30'}
        `}
      >
        <Upload className={`mx-auto mb-3 text-muted-foreground/40 ${compact ? 'h-8 w-8' : 'h-12 w-12'}`} />
        <p className="mb-2 text-sm text-muted-foreground">
          {t('msg.drop_epub_here')}
        </p>
        <div className="mb-2">{formatLabels}</div>
        <p id={limitsId} className="mb-4 text-sm font-medium text-muted-foreground">{uploadLimit}</p>
        <Button
          aria-describedby={helpIds}
          variant="outline"
          size="sm"
          onClick={() => fileInputRef.current?.click()}
        >
          <FileText className="mr-1.5 h-4 w-4" />
          {t(buttonLabelKey)}
        </Button>
        {input}
        {error && (
          <p className="mt-4 text-sm text-destructive">{error}</p>
        )}
      </div>
    </div>
  );
}
