'use client';

import { useState } from 'react';
import { Flag, Send } from 'lucide-react';
import { toast } from 'sonner';
import { reportVideo, videoReportReasons, type VideoReportReason } from '@langplayer/api-client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useT } from '@/hooks/use-t';
import { PYTHON_API_URL } from '@/lib/api-url';

export function ReportVideo({ id, language }: { id: string; language: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<VideoReportReason | ''>('');
  const [details, setDetails] = useState('');
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const other = reason === 'option.other';
  const disabled = pending || !reason || (other && !details.trim());

  function close() {
    setOpen(false);
    setReason('');
    setDetails('');
    setFailed(false);
  }

  async function send() {
    if (!reason || disabled) return;
    setPending(true);
    setFailed(false);
    try {
      await reportVideo(PYTHON_API_URL, id, language, reason, details);
      close();
      toast.success(t('video.report_sent'));
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={value => { if (!value && !pending) close(); }}>
      <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground"
        title={t('video.report')} aria-label={t('video.report')} onClick={() => setOpen(true)}>
        <Flag className="size-4" />
      </Button>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{t('video.report')}</DialogTitle></DialogHeader>
        <label className="grid gap-2 text-sm">
          {t('label.reason')}
          <select className="rounded-md border border-input bg-background p-2" value={reason}
            disabled={pending} onChange={e => setReason(e.target.value as VideoReportReason)}>
            <option value="" disabled>—</option>
            {videoReportReasons.map(key => <option key={key} value={key}>{t(key)}</option>)}
          </select>
        </label>
        {other && (
          <label className="grid gap-2 text-sm">
            {t('placeholder.please_specify')} *
            <textarea required disabled={pending} maxLength={2000} rows={4} value={details}
              className="rounded-md border border-input bg-background p-2" onChange={e => setDetails(e.target.value)} />
          </label>
        )}
        {failed && <p role="alert" className="text-destructive">{t('error.something_went_wrong')}</p>}
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={close}>{t('action.cancel')}</Button>
          <Button disabled={disabled} aria-busy={pending} onClick={send}>{t('action.send')} <Send className="size-4" /></Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
