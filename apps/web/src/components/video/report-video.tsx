'use client';

import { useState } from 'react';
import { Flag, Plus, Send } from 'lucide-react';
import { toast } from 'sonner';
import { reportVideo, suggestVideo, videoReportReasons, type VideoReportReason } from '@langplayer/api-client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useT } from '@/hooks/use-t';
import { PYTHON_API_URL } from '@/lib/api-url';

export function ReportVideo({ id, language, suggestion }: { id: string; language: string; suggestion?: { title: string; channel_id?: string } }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<VideoReportReason | ''>('');
  const [details, setDetails] = useState('');
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const label = t(suggestion ? 'video.suggest' : 'video.report');
  const Icon = suggestion ? Plus : Flag;
  const other = reason === 'option.other';
  const disabled = pending || (!suggestion && (!reason || (other && !details.trim())));

  function close() {
    setOpen(false);
    setReason('');
    setDetails('');
    setFailed(false);
  }

  async function send() {
    if (disabled) return;
    setPending(true);
    setFailed(false);
    try {
      if (suggestion) await suggestVideo(PYTHON_API_URL, id, language, suggestion.title, suggestion.channel_id);
      else if (reason) await reportVideo(PYTHON_API_URL, id, language, reason, details);
      close();
      toast.success(t(suggestion ? 'video.suggestion_received' : 'video.report_sent'));
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={value => { if (!value && !pending) close(); }}>
      <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground"
        title={label} aria-label={label} onClick={() => setOpen(true)}>
        <Icon className="size-4" />
      </Button>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{label}</DialogTitle></DialogHeader>
        {suggestion ? <p>{suggestion.title}</p> : <>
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
        </>}
        {failed && <p role="alert" className="text-destructive">{t('error.something_went_wrong')}</p>}
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={close}>{t('action.cancel')}</Button>
          <Button disabled={disabled} aria-busy={pending} onClick={send}>{t('action.send')} <Send className="size-4" /></Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
