'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AdminShell } from '@/components/layout/admin-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ConfirmDialog } from '@/components/content/confirm-dialog';
import { useAuthReady } from '@/hooks/use-auth-ready';
import { useT } from '@/hooks/use-t';
import {
  listSupportReports, listSupportIssues, createSupportReport, updateSupportReport,
  deleteSupportReport, saveSupportIssue, listSupportAttachments, getSupportAttachment, REPORT_SOURCES, REPORT_STATES, FOLLOW_UP_STATES,
  ISSUE_STATES, ISSUE_PRIORITIES, type SupportReport, type SupportIssue,
  type ReportDraft, type ReportUpdate, type IssueDraft,
} from '@/lib/support-feedback-api';
import {
  canSubmitSupportFeedback, makeSupportRequestId, SUPPORT_SUMMARY_LIMIT, SUPPORT_DESCRIPTION_LIMIT,
} from '@langplayer/shared';

const PAGE_SIZE = 25;
const KINDS = ['bug', 'feature'] as const;
const kindKey = (kind: string) => kind === 'bug' ? 'action.report_bug' : 'action.request_feature';
const stateKey = (state: string) => `support.${state}`;
const newReport = (): ReportDraft => ({
  requestId: makeSupportRequestId(), source: 'email', kind: 'bug', summary: '', description: '', sourceReference: '',
});
const newIssue = (): IssueDraft => ({
  kind: 'bug', title: '', description: '', priority: 'normal', status: 'triage', commitSha: '', releaseVersion: '',
});
const issueDraft = (issue: SupportIssue): IssueDraft => ({
  kind: issue.kind, title: issue.title, description: issue.description, priority: issue.priority,
  status: issue.status, commitSha: issue.commit_sha ?? '', releaseVersion: issue.release_version ?? '',
});

function SelectField({ label, value, values, onChange, all = false, disabled = false, keyOf = stateKey }: {
  label: string; value: string; values: readonly string[]; onChange: (value: string) => void;
  all?: boolean; disabled?: boolean; keyOf?: (value: string) => string;
}) {
  const t = useT();
  return <label className="flex flex-col gap-1 text-sm">
    <span className="font-medium">{label}</span>
    <select value={value} onChange={e => onChange(e.target.value)} disabled={disabled}
      className="min-w-0 rounded-md border border-input bg-background px-2 py-2 text-sm">
      {all && <option value="">{t('label.all')}</option>}
      {values.map(item => <option key={item} value={item}>{t(keyOf(item))}</option>)}
    </select>
  </label>;
}

function CaptureReport({ onSaved, onCancel }: { onSaved: () => void; onCancel: () => void }) {
  const t = useT();
  const [draft, setDraft] = useState(newReport);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (lock.current || !canSubmitSupportFeedback(draft)) return;
    lock.current = true; setBusy(true); setFailed(false);
    try { await createSupportReport(draft); onSaved(); }
    catch { setFailed(true); }
    finally { lock.current = false; setBusy(false); }
  }
  return <form className="my-4 space-y-3 rounded-xl border border-border bg-card p-4" onSubmit={save}>
    <h2 className="font-semibold">{t('support.capture_report')}</h2>
    <div className="grid gap-3 sm:grid-cols-2">
      <SelectField label={t('support.source')} value={draft.source} values={REPORT_SOURCES.filter(s => s !== 'app')}
        disabled={busy} onChange={source => setDraft(p => ({ ...p, source: source as ReportDraft['source'] }))} />
      <SelectField label={t('label.type')} value={draft.kind} values={KINDS} keyOf={kindKey}
        disabled={busy} onChange={kind => setDraft(p => ({ ...p, kind: kind as ReportDraft['kind'] }))} />
    </div>
    <label className="block text-sm">{t('label.summary')}
      <Input value={draft.summary} disabled={busy} maxLength={SUPPORT_SUMMARY_LIMIT} required onChange={e => setDraft(p => ({ ...p, summary:e.target.value }))} />
    </label>
    <label className="block text-sm">{t('label.description')}
      <Textarea value={draft.description} disabled={busy} maxLength={SUPPORT_DESCRIPTION_LIMIT} required onChange={e => setDraft(p => ({ ...p, description:e.target.value }))} />
    </label>
    <label className="block text-sm">{t('support.source_reference')}
      <Input value={draft.sourceReference} disabled={busy} maxLength={300} onChange={e => setDraft(p => ({ ...p, sourceReference:e.target.value }))} />
    </label>
    <p className="text-xs text-muted-foreground">{t('msg.support_feedback_privacy')}</p>
    {failed && <p role="alert" className="text-destructive text-sm">{t('error.general')}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={busy || !canSubmitSupportFeedback(draft)}>{t('action.save')}</Button>
      <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{t('action.cancel')}</Button>
    </div>
  </form>;
}

function IssueEditor({ initial, existingId, onSaved, onCancel }: {
  initial: IssueDraft; existingId?: string; onSaved: (issue: SupportIssue) => void; onCancel: () => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState(initial);
  const [requestId] = useState(makeSupportRequestId);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);
  const valid = canSubmitSupportFeedback({ kind: draft.kind, summary: draft.title, description: draft.description }) &&
    (!draft.commitSha.trim() || /^[a-fA-F0-9]{7,64}$/.test(draft.commitSha.trim())) &&
    (!draft.releaseVersion.trim() || /^[0-9][A-Za-z0-9.+-]{0,39}$/.test(draft.releaseVersion.trim()));
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (lock.current || !valid) return;
    lock.current = true; setBusy(true); setFailed(false);
    try { onSaved(await saveSupportIssue(draft, existingId, requestId)); }
    catch { setFailed(true); }
    finally { lock.current = false; setBusy(false); }
  }
  return <form className="my-4 space-y-3 rounded-xl border border-border bg-card p-4" onSubmit={save}>
    <h2 className="font-semibold">{t(existingId ? 'action.edit' : 'support.new_issue')}</h2>
    <label className="block text-sm">{t('label.summary')}
      <Input value={draft.title} disabled={busy} maxLength={SUPPORT_SUMMARY_LIMIT} required onChange={e => setDraft(p => ({ ...p, title:e.target.value }))} />
    </label>
    <label className="block text-sm">{t('label.description')}
      <Textarea value={draft.description} disabled={busy} maxLength={SUPPORT_DESCRIPTION_LIMIT} required onChange={e => setDraft(p => ({ ...p, description:e.target.value }))} />
    </label>
    <div className="grid gap-3 sm:grid-cols-3">
      <SelectField label={t('label.type')} value={draft.kind} keyOf={kindKey} values={KINDS} disabled={busy}
        onChange={kind => setDraft(p => ({ ...p, kind: kind as IssueDraft['kind'] }))} />
      <SelectField label={t('label.status')} value={draft.status} values={ISSUE_STATES} disabled={busy}
        onChange={status => setDraft(p => ({ ...p, status: status as IssueDraft['status'] }))} />
      <SelectField label={t('support.priority')} value={draft.priority} values={ISSUE_PRIORITIES} disabled={busy}
        onChange={priority => setDraft(p => ({ ...p, priority: priority as IssueDraft['priority'] }))} />
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-sm">{t('support.fix_commit')}
        <Input value={draft.commitSha} disabled={busy} maxLength={64} onChange={e => setDraft(p => ({ ...p, commitSha:e.target.value }))} />
      </label>
      <label className="block text-sm">{t('support.release_version')}
        <Input value={draft.releaseVersion} disabled={busy} maxLength={40} onChange={e => setDraft(p => ({ ...p, releaseVersion:e.target.value }))} />
      </label>
    </div>
    {failed && <p role="alert" className="text-sm text-destructive">{t('error.general')}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={busy || !valid}>{t('action.save')}</Button>
      <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{t('action.cancel')}</Button>
    </div>
  </form>;
}

function ReportAttachments({ reportId }: { reportId: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const urls: string[] = [];
    setBusy(true); setFailed(false); setImages([]);
    void (async () => {
      try {
        const { items } = await listSupportAttachments(reportId, controller.signal);
        for (const { position } of items.slice(0, 3)) {
          const blob = await getSupportAttachment(reportId, position, controller.signal);
          if (controller.signal.aborted) return;
          urls.push(URL.createObjectURL(blob));
        }
        if (!controller.signal.aborted) setImages([...urls]);
      } catch { if (!controller.signal.aborted) setFailed(true); }
      finally { if (!controller.signal.aborted) setBusy(false); }
    })();
    return () => { controller.abort(); urls.forEach(url => URL.revokeObjectURL(url)); };
  }, [open, reportId, revision]);
  return <div className="space-y-2">
    <Button variant="outline" size="sm" aria-expanded={open} onClick={() => { setOpen(!open); setImages([]); }}>
      {t('label.support_screenshots')}
    </Button>
    {open && <>
      {busy && <p role="status">{t('msg.loading')}</p>}
      {failed && <p role="alert" className="text-destructive">{t('error.general')} <Button variant="outline" size="sm" onClick={() => setRevision(x => x + 1)}>{t('action.retry')}</Button></p>}
      {!busy && !failed && !images.length && <p className="text-sm text-muted-foreground">{t('label.none')}</p>}
      <div className="grid gap-3">
        {images.map((url, index) => (
          // eslint-disable-next-line @next/next/no-img-element -- privately fetched local blob, not a public URL
          <img key={url} src={url} className="max-h-[75vh] w-full rounded border object-contain" alt={`${t('label.support_screenshots')} ${index + 1}`} />
        ))}
      </div>
    </>}
  </div>;
}

function ReportReview({ report, onSaved, onCreateIssue }: {
  report: SupportReport; onSaved: () => void; onCreateIssue: (report: SupportReport) => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState<ReportUpdate>({ status: report.status, followUp: report.follow_up, issueId: report.issue_id });
  const [query, setQuery] = useState('');
  const [issues, setIssues] = useState<SupportIssue[]>([]);
  const [searchFailed, setSearchFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      listSupportIssues({ q: query.trim(), limit: 20 }, controller.signal)
        .then(page => { if (!controller.signal.aborted) { setIssues(page.items); setSearchFailed(false); } })
        .catch(() => { if (!controller.signal.aborted) setSearchFailed(true); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query]);
  async function save() {
    if (lock.current || (draft.status === 'linked' && !draft.issueId)) return;
    lock.current = true; setBusy(true); setFailed(false);
    try { await updateSupportReport(report.id, draft); onSaved(); }
    catch { setFailed(true); }
    finally { lock.current = false; setBusy(false); }
  }
  async function remove() {
    if (lock.current) return;
    lock.current = true; setBusy(true); setFailed(false);
    try { await deleteSupportReport(report.id); setConfirmDelete(false); onSaved(); }
    catch { setFailed(true); setConfirmDelete(false); }
    finally { lock.current = false; setBusy(false); }
  }
  const selectedIssue = issues.find(item => item.id === draft.issueId);
  return <article className="space-y-3 rounded-xl border border-border bg-card p-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <h2 className="font-semibold break-words">{report.summary}</h2>
        <p className="text-xs text-muted-foreground">{t(kindKey(report.kind))} · {t(stateKey(report.source))} · {new Date(report.created_at).toLocaleString()}</p>
      </div>
      <span className="font-mono text-xs text-muted-foreground break-all">{report.id}</span>
    </div>
    <p className="whitespace-pre-wrap break-words text-sm">{report.description}</p>
    <ReportAttachments key={report.id} reportId={report.id} />
    {Object.values(report.context).length > 0 && <p className="text-xs text-muted-foreground break-words">{t('label.support_context')}: {Object.values(report.context).join(' · ')}</p>}
    {report.auth_user_id ? <Link href={`/users/${encodeURIComponent(report.auth_user_id)}`} className="text-sm text-primary underline">{t('title.user_management')}</Link> : report.source_reference && <p className="text-sm break-all">{t('support.source_reference')}: {report.source_reference}</p>}
    <div className="grid gap-3 sm:grid-cols-2">
      <SelectField label={t('label.status')} value={draft.status} values={REPORT_STATES} disabled={busy}
        onChange={status => setDraft(p => ({ ...p, status: status as ReportUpdate['status'] }))} />
      <SelectField label={t('support.follow_up')} value={draft.followUp} values={FOLLOW_UP_STATES} disabled={busy}
        onChange={followUp => setDraft(p => ({ ...p, followUp: followUp as ReportUpdate['followUp'] }))} />
    </div>
    <div className="space-y-2 rounded-lg border border-border p-3">
      <label className="block text-sm">{t('support.search_issues')}
        <Input value={query} maxLength={160} onChange={e => setQuery(e.target.value)} placeholder={t('action.search')} disabled={busy} />
      </label>
      <select aria-label={t('title.support_issues')} className="w-full rounded-md border border-input bg-background px-2 py-2 text-sm"
        disabled={busy || searchFailed} value={draft.issueId ?? ''} onChange={e => setDraft(p => ({
          ...p, issueId: e.target.value || null, status: e.target.value ? 'linked' : p.status === 'linked' ? 'pending' : p.status,
        }))}>
        <option value="">{t('label.none')}</option>
        {!!draft.issueId && !selectedIssue && <option value={draft.issueId}>{draft.issueId}</option>}
        {issues.map(item => <option key={item.id} value={item.id}>{item.title} · {t(stateKey(item.status))}</option>)}
      </select>
      {searchFailed && <p role="alert" className="text-sm text-destructive">{t('error.general')}</p>}
      <Button variant="outline" size="sm" disabled={busy} onClick={() => onCreateIssue(report)}>
        {t('support.new_issue')}
      </Button>
    </div>
    {failed && <p role="alert" className="text-sm text-destructive">{t('error.general')}</p>}
    <div className="flex justify-between gap-3">
      <Button disabled={busy || (draft.status === 'linked' && !draft.issueId)} onClick={() => void save()}>{t('action.save')}</Button>
      <Button variant="destructive" disabled={busy} onClick={() => setConfirmDelete(true)}>{t('action.delete')}</Button>
    </div>
    <ConfirmDialog open={confirmDelete} onOpenChange={setConfirmDelete} busy={busy}
      title={t('action.delete')} description={t('support.confirm_delete_report')} onConfirm={() => void remove()} />
  </article>;
}

type Editor = { initial: IssueDraft; existingId?: string; report?: SupportReport };
export default function SupportFeedbackPage() {
  const t = useT();
  const ready = useAuthReady();
  const [view, setView] = useState<'reports' | 'issues'>('reports');
  const [reports, setReports] = useState<SupportReport[]>([]);
  const [issues, setIssues] = useState<SupportIssue[]>([]);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('');
  const [source, setSource] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [priority, setPriority] = useState('');
  const [linked, setLinked] = useState<string | undefined>();
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const [capture, setCapture] = useState(false);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [linkFailed, setLinkFailed] = useState(false);
  const refresh = () => setRevision(p => p + 1);
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setBusy(true); setFailed(false);
      const common = { q: query.trim(), kind, status, limit: PAGE_SIZE, offset: page * PAGE_SIZE };
      const promise = view === 'reports'
        ? listSupportReports({ ...common, source, follow_up: followUp, issueId: linked }, controller.signal)
          .then(data => { if (!controller.signal.aborted) { setReports(data.items); setHasMore(data.hasMore); } })
        : listSupportIssues({ ...common, priority }, controller.signal)
          .then(data => { if (!controller.signal.aborted) { setIssues(data.items); setHasMore(data.hasMore); } });
      promise.catch(() => { if (!controller.signal.aborted) setFailed(true); })
        .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [ready, view, query, kind, status, source, followUp, priority, page, revision, linked]);

  function changeView(next: 'reports' | 'issues', issueId?: string) {
    setBusy(true); setView(next); setStatus(''); setKind(''); setQuery(''); setSource('');
    setFollowUp(''); setPriority(''); setPage(0); setLinked(issueId); setCapture(false); setReviewId(null); setEditor(null); setLinkFailed(false);
  }
  async function afterIssueSaved(issue: SupportIssue) {
    const from = editor?.report;
    setEditor(null); setLinkFailed(false);
    if (from) {
      try { await updateSupportReport(from.id, { status: 'linked', followUp: from.follow_up, issueId: issue.id }); }
      catch { setLinkFailed(true); }
    }
    refresh();
  }
  if (!ready) return <AdminShell><p role="status">{t('msg.loading')}</p></AdminShell>;
  return <AdminShell>
    <h1 className="text-2xl font-bold">{t('title.support_feedback')}</h1>
    <p className="mt-2 text-sm text-muted-foreground">{t('msg.support_feedback_privacy')}</p>
    <aside className="mt-3 rounded-lg border border-border bg-muted p-3 text-sm text-foreground">
      {t('support.classic_maintenance_policy')}
    </aside>
    <div className="my-4 flex flex-wrap items-center gap-2">
      <Button variant={view === 'reports' ? 'default' : 'outline'} onClick={() => changeView('reports')}>{t('support.reports')}</Button>
      <Button variant={view === 'issues' ? 'default' : 'outline'} onClick={() => changeView('issues')}>{t('title.support_issues')}</Button>
      <Button variant="outline" onClick={refresh}>{t('action.refresh')}</Button>
      {view === 'reports' ? <Button variant="outline" onClick={() => setCapture(true)}>{t('support.capture_report')}</Button>
        : <Button variant="outline" onClick={() => setEditor({ initial: newIssue() })}>{t('support.new_issue')}</Button>}
    </div>
    {capture && <CaptureReport onCancel={() => setCapture(false)} onSaved={() => { setCapture(false); refresh(); }} />}
    {editor && <IssueEditor key={editor.existingId ?? editor.report?.id ?? 'new'} initial={editor.initial} existingId={editor.existingId}
      onCancel={() => setEditor(null)} onSaved={issue => void afterIssueSaved(issue)} />}
    {linkFailed && <p role="alert" className="text-sm text-destructive">{t('support.issue_link_failed')}</p>}
    <div className="my-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <label className="flex flex-col gap-1 text-sm">{t('action.search')}
        <Input value={query} maxLength={160} onChange={e => { setQuery(e.target.value); setPage(0); }} />
      </label>
      <SelectField all label={t('label.type')} value={kind} values={KINDS} keyOf={kindKey} onChange={value => { setKind(value); setPage(0); }} />
      <SelectField all label={t('label.status')} value={status} values={view === 'reports' ? REPORT_STATES : ISSUE_STATES} onChange={value => { setStatus(value); setPage(0); }} />
      {view === 'reports' ? <>
        <SelectField all label={t('support.source')} value={source} values={REPORT_SOURCES} onChange={value => { setSource(value); setPage(0); }} />
        <SelectField all label={t('support.follow_up')} value={followUp} values={FOLLOW_UP_STATES} onChange={value => { setFollowUp(value); setPage(0); }} />
      </> : <SelectField all label={t('support.priority')} value={priority} values={ISSUE_PRIORITIES} onChange={value => { setPriority(value); setPage(0); }} />}
    </div>
    {linked && <Button variant="outline" onClick={() => { setLinked(undefined); setPage(0); }}>{t('action.clear')} · {linked}</Button>}
    {busy ? <p role="status">{t('msg.loading')}</p> : failed ? <p role="alert" className="text-destructive">{t('error.general')}</p> : <div className="space-y-3">
      {view === 'reports' ? <>
        {!reports.length && <p className="text-muted-foreground">{t('msg.no_results')}</p>}
        {reports.map(report => reviewId === report.id
          ? <ReportReview key={`${report.id}:${report.updated_at}`} report={report}
              onSaved={() => { setReviewId(null); refresh(); }}
              onCreateIssue={item => setEditor({ initial: { ...newIssue(), kind: item.kind }, report: item })} />
          : <article key={report.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
              <div className="min-w-0">
                <h2 className="break-words font-semibold">{report.summary}</h2>
                <p className="text-xs text-muted-foreground">{t(kindKey(report.kind))} · {t(stateKey(report.source))} · {t(stateKey(report.status))} · {new Date(report.created_at).toLocaleDateString()}</p>
              </div>
              <Button variant="outline" onClick={() => setReviewId(report.id)}>{t('action.edit')}</Button>
            </article>)}
      </> : <>
        {!issues.length && <p className="text-muted-foreground">{t('msg.no_results')}</p>}
        {issues.map(issue => <article key={issue.id} className="space-y-3 rounded-xl border border-border bg-card p-4">
          <h2 className="break-words font-semibold">{issue.title}</h2>
          <p className="text-xs text-muted-foreground">{t(kindKey(issue.kind))} · {t(stateKey(issue.priority))} · {t(stateKey(issue.status))}</p>
          <p className="whitespace-pre-wrap break-words text-sm">{issue.description}</p>
          <p className="text-xs text-muted-foreground break-all">{issue.commit_sha && `${t('support.fix_commit')}: ${issue.commit_sha}`}{issue.release_version && ` · ${t('support.release_version')}: ${issue.release_version}`}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => changeView('reports', issue.id)}>{t('support.reports')} ({issue.report_count ?? 0})</Button>
            <Button variant="outline" onClick={() => setEditor({ initial: issueDraft(issue), existingId: issue.id })}>{t('action.edit')}</Button>
          </div>
        </article>)}
      </>}
    </div>}
    <div className="mt-4 flex gap-2">
      <Button variant="outline" disabled={busy || page === 0} onClick={() => setPage(p => p - 1)}>{t('action.previous')}</Button>
      <Button variant="outline" disabled={busy || !hasMore} onClick={() => setPage(p => p + 1)}>{t('action.next')}</Button>
    </div>
  </AdminShell>;
}
