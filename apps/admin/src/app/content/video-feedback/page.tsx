'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, ExternalLink, Loader2, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { SITE_ORIGIN } from '@langplayer/shared';
import { AdminShell } from '@/components/layout/admin-shell';
import { ConfirmDialog } from '@/components/content/confirm-dialog';
import { VideoDialog } from '@/components/content/video-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAuthReady } from '@/hooks/use-auth-ready';
import { useT } from '@/hooks/use-t';
import { getAdminVideo, listVideoFeedback, reviewVideoFeedback, type VideoFeedback } from '@/lib/content-api';
import type { AdminVideo } from '@/types/content';

const importMessages = new Map([
  ['no_transcript', 'label.no_transcript'],
  ['not_embeddable', 'label.not_embeddable'],
  ['region_restricted', 'label.region_restricted'],
  ['unavailable', 'label.unavailable'],
  ['exists', 'label.in_db'],
]);

const keyOf = (row: VideoFeedback) => [row.kind, row.l2, row.youtube_id].join(':');

export default function VideoFeedbackPage() {
  const t = useT();
  const ready = useAuthReady();
  const [rows, setRows] = useState<VideoFeedback[]>([]);
  const [kind, setKind] = useState<VideoFeedback['kind']>('suggestion');
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [progress, setProgress] = useState('');
  const [failures, setFailures] = useState<Record<string, string>>({});
  const [deleting, setDeleting] = useState<VideoFeedback[]>([]);
  const [editing, setEditing] = useState<AdminVideo | null>(null);
  const [draft, setDraft] = useState<VideoFeedback | null>(null);
  const busy = loading || !!progress;
  const suggestions = kind === 'suggestion';
  const visible = rows.filter(row => row.kind === kind);
  const eligible = visible.filter(row => suggestions ? row.video_id == null : row.video_id != null);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    listVideoFeedback().then(data => {
      if (!cancelled) setRows(data);
    }).catch(() => {
      if (!cancelled) setLoadFailed(true);
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [ready, revision]);

  function refresh() {
    setLoading(true);
    setLoadFailed(false);
    setRevision(n => n + 1);
  }

  function fail(row: VideoFeedback, error: unknown) {
    const message = error instanceof Error ? error.message : t('error.general');
    const key = importMessages.get(message);
    setFailures(prev => ({ ...prev, [keyOf(row)]: key ? t(key) : message }));
  }

  async function edit(row: VideoFeedback) {
    if (row.video_id == null) {
      setDraft(row);
      return;
    }
    setProgress(t('msg.loading'));
    try {
      setEditing(await getAdminVideo(row.video_id));
    } catch (error) {
      fail(row, error);
    } finally {
      setProgress('');
    }
  }

  // Process a snapshot sequentially. Each import can fetch and score a full
  // transcript. A failed item must not discard the rest of the selection.
  async function review(
    batch: VideoFeedback[],
    action: 'add' | 'delete' | 'complete',
    edits?: { title?: string; channel_id?: string },
  ) {
    if (busy || !batch.length) return;
    setDeleting([]);
    for (const [index, row] of batch.entries()) {
      setProgress(`${index + 1} / ${batch.length}`);
      try {
        await reviewVideoFeedback(row, action, edits);
        if (edits) setDraft(null);
        setRows(prev => prev.filter(item => keyOf(item) !== keyOf(row)));
        setFailures(prev => ({ ...prev, [keyOf(row)]: '' }));
      } catch (error) {
        fail(row, error);
      }
    }
    setProgress('');
    refresh();
  }

  return (
    <AdminShell>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t('title.video_feedback')}</h1>
        <Button variant="outline" disabled={busy} onClick={refresh}>
          <RefreshCw className="size-4" />{t('action.refresh')}
        </Button>
      </header>
      <div className="my-5 flex flex-wrap items-center gap-2">
        {(['suggestion', 'report'] as const).map(tab => (
          <Button key={tab} variant={kind === tab ? 'secondary' : 'ghost'} aria-pressed={kind === tab}
            disabled={busy} onClick={() => setKind(tab)}>
            {t(tab === 'suggestion' ? 'label.suggested_videos' : 'label.reported_videos')}
            <span className="tabular-nums text-muted-foreground">{rows.filter(r => r.kind === tab).length}</span>
          </Button>
        ))}
        <Button className="ms-auto" variant={suggestions ? 'default' : 'destructive'}
          disabled={busy || loadFailed || !eligible.length}
          onClick={() => suggestions ? void review(eligible, 'add') : setDeleting(eligible)}>
          {suggestions ? <Plus className="size-4" /> : <Trash2 className="size-4" />}
          {t(suggestions ? 'action.add_all' : 'action.delete_all')} ({eligible.length})
        </Button>
      </div>
      {busy && <p role="status" className="flex items-center gap-2 py-3">
        <Loader2 className="size-4 animate-spin" />{progress || t('msg.loading')}
      </p>}
      {loadFailed ? <p role="alert" className="text-destructive">{t('error.general')}</p> :
        !busy && !visible.length && <p className="py-12 text-center text-muted-foreground">{t('msg.no_results')}</p>}
      {!loadFailed && visible.map(row => {
        const watch = `${SITE_ORIGIN}/en/${encodeURIComponent(row.l2)}/watch/${row.youtube_id}`;
        const stored = row.video_id != null;
        return (
          <article key={keyOf(row)} className="mb-3 flex flex-wrap items-center gap-4 rounded-xl border border-border bg-card p-4">
            <a href={watch} target="_blank" rel="noopener noreferrer" className="shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`https://i.ytimg.com/vi/${row.youtube_id}/mqdefault.jpg`} alt={row.title}
                width={160} height={90} loading="lazy" className="aspect-video rounded-lg object-cover" />
            </a>
            <div className="min-w-0 flex-1 basis-60 break-words">
              <div className="mb-1 text-xs font-medium text-muted-foreground">
                {row.l2.toUpperCase()} · {row.youtube_id} × {row.count}
              </div>
              <a className="font-semibold hover:underline" href={watch} target="_blank" rel="noopener noreferrer">
                {row.title} <ExternalLink className="inline size-3" />
              </a>
              {row.channel_id && <div>
                <Link className="text-sm text-primary hover:underline"
                  href={`/content/channels/${encodeURIComponent(row.channel_id)}?l2=${encodeURIComponent(row.l2)}`}>
                  {row.channel_title || row.channel_id}
                </Link>
              </div>}
              {row.reports.map(({ reason, details }, i) => (
                <p key={i} className="mt-2 whitespace-pre-wrap text-sm">
                  <strong>{t(reason)}</strong>{details && ` — ${details}`}
                </p>
              ))}
              {failures[keyOf(row)] && <p role="alert" className="mt-2 text-sm text-destructive">{failures[keyOf(row)]}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void edit(row)}>
                <Pencil className="size-4" />{t(stored ? 'action.edit' : 'action.edit_and_add')}
              </Button>
              <Button size="sm" variant={stored ? 'destructive' : 'default'} disabled={busy}
                onClick={() => stored ? setDeleting([row]) : void review([row], 'add')}>
                {stored ? <Trash2 className="size-4" /> : <Plus className="size-4" />}
                {t(stored ? 'action.delete' : 'action.add')}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void review([row], 'complete')}>
                <Check className="size-4" />{t('action.mark_complete')}
              </Button>
            </div>
          </article>
        );
      })}
      <ConfirmDialog open={!!deleting.length} onOpenChange={open => !open && setDeleting([])}
        title={t('action.confirm_deletion')}
        description={t('msg.confirm_delete_videos', { count: deleting.length })}
        onConfirm={() => void review(deleting, 'delete')} busy={busy} />
      <VideoDialog open={!!editing} video={editing} defaultL2={null}
        onOpenChange={open => !open && setEditing(null)} onSaved={refresh} />
      <Dialog open={!!draft} onOpenChange={open => !busy && !open && setDraft(null)}>
        {draft && <DialogContent aria-describedby={undefined}>
          <DialogHeader><DialogTitle>{t('action.edit_and_add')} · {draft.l2}</DialogTitle></DialogHeader>
          <form className="grid gap-4" onSubmit={event => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const title = String(data.get('title')).trim();
            const channel = String(data.get('channel')).trim();
            if (title) void review([draft], 'add', {
              title, channel_id: channel || undefined,
            });
          }}>
            <label className="grid gap-1">{t('label.title')}
              <Input required pattern=".*\S.*" name="title" maxLength={500} defaultValue={draft.title} />
            </label>
            <label className="grid gap-1">{t('label.channel_id')}
              <Input name="channel" pattern="UC[A-Za-z0-9_\-]{22}" defaultValue={draft.channel_id ?? ''} />
            </label>
            {failures[keyOf(draft)] && <p role="alert" className="text-sm text-destructive">{failures[keyOf(draft)]}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setDraft(null)}>{t('action.cancel')}</Button>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 className="size-4 animate-spin" />}{t('action.add')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>}
      </Dialog>
    </AdminShell>
  );
}
