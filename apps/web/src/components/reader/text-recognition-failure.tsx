'use client';

import { RefreshCw, WifiOff } from 'lucide-react';
import { useT } from '@/hooks/use-t';

export type RecognitionFailure = 'offline' | 'timeout' | 'failed';

export function TextRecognitionFailure({ reader, reason, onRetry, onShowOriginal, compact = false }: {
  reader: 'pdf' | 'image';
  reason: RecognitionFailure;
  onRetry: () => void;
  onShowOriginal: () => void;
  compact?: boolean;
}) {
  const t = useT();
  const key = reason === 'offline' ? 'error.text_recognition_offline'
    : reason === 'timeout' ? 'error.text_recognition_timeout'
    : reader === 'pdf' ? 'error.pdf_text_recognition_failed' : 'msg.image_reader_ocr_error';
  return (
    <div className={compact
      ? 'flex flex-none flex-wrap items-center justify-center gap-2 border-b border-border px-4 py-2 text-center'
      : 'flex min-h-[40vh] flex-1 flex-col items-center justify-center gap-3 px-8 text-center'}>
      <div role="status" className={compact ? 'flex items-center gap-2' : 'flex flex-col items-center gap-2'}>
        {reason === 'offline' && <WifiOff aria-hidden="true" className="h-6 w-6 text-muted-foreground" />}
        <p className="text-sm text-muted-foreground">{t(key)}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" onClick={onRetry}
          className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted">
          <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
          {t('action.retry')}
        </button>
        {!compact && <button type="button" onClick={onShowOriginal}
          className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted">
          {t(reader === 'pdf' ? 'action.show_page' : 'action.show_image')}
        </button>}
      </div>
    </div>
  );
}
