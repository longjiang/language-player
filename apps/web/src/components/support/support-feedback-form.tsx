'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useT } from '@/hooks/use-t';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { PYTHON_API_URL } from '@/lib/api-url';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  PRODUCT_VERSION, PRODUCT_BUILD_NUMBER, supportBrowser, supportBuild, supportVersion, supportLanguage,
  canSubmitSupportFeedback, makeSupportRequestId, submitSupportFeedback,
  SUPPORT_SUMMARY_LIMIT, SUPPORT_DESCRIPTION_LIMIT,
  type SupportFeedbackContext, type SupportFeedbackDraft, type SupportSubmitResult,
} from '@langplayer/shared';

export function SupportFeedbackForm({ l1, extension, extensionVersion }: {
  l1: string; extension: boolean; extensionVersion?: string;
}) {
  const t = useT();
  const { data, status } = useSession();
  const owner = status === 'authenticated' ? data?.user?.id : undefined;
  if (status === 'loading') return <p role="status" className="text-sm text-muted-foreground">{t('msg.loading')}</p>;
  if (!owner) return (
    <section className="mt-8 rounded-xl border border-border bg-card p-5">
      <h2 className="text-xl font-semibold">{t('title.support_feedback')}</h2>
      <p className="my-3 text-sm text-muted-foreground">{t('msg.support_feedback_sign_in')}</p>
      <Link href={`/login?callbackUrl=${encodeURIComponent(`/support?l1=${encodeURIComponent(l1)}${extension ? `&source=extension${extensionVersion ? `&extensionVersion=${encodeURIComponent(extensionVersion)}` : ''}` : ''}`)}`} className="font-medium text-primary underline underline-offset-2">{t('action.sign_in')}</Link>
    </section>
  );
  return <SignedInForm key={owner} owner={owner} l1={l1} extension={extension} extensionVersion={extensionVersion} />;
}

const emptyDraft: SupportFeedbackDraft = { kind: 'bug', summary: '', description: '' };

function SignedInForm({ owner, l1, extension, extensionVersion }: {
  owner: string; l1: string; extension: boolean; extensionVersion?: string;
}) {
  const t = useT();
  const [draft, setDraft] = useState<SupportFeedbackDraft>(emptyDraft);
  const [result, setResult] = useState<SupportSubmitResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [browser, setBrowser] = useState('Other');
  const flight = useRef<AbortController | null>(null);
  const id = useRef<string | null>(null);
  useEffect(() => {
    setBrowser(supportBrowser(navigator.userAgent));
    return () => { flight.current?.abort(); };
  }, []);

  const context: SupportFeedbackContext = {
    platform: extension ? 'extension' : 'web',
    version: extension ? extensionVersion : supportVersion(PRODUCT_VERSION),
    build: extension ? undefined : supportBuild(PRODUCT_BUILD_NUMBER),
    browser, l1: supportLanguage(l1),
  };
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (flight.current || !canSubmitSupportFeedback(draft) || (result && !result.ok && result.reason === 'conflict')) return;
    const controller = new AbortController();
    flight.current = controller;
    id.current ??= makeSupportRequestId();
    setBusy(true);
    setResult(null);
    const response = await submitSupportFeedback(
      (url, init) => authenticatedFetch(url, init, owner), PYTHON_API_URL, id.current, draft, context, controller.signal,
    );
    if (!controller.signal.aborted) {
      setBusy(false);
      setResult(response);
      if (response.ok) setDraft(emptyDraft);
    }
    flight.current = null;
  }
  function startNew() {
    id.current = null;
    setDraft(emptyDraft);
    setResult(null);
  }
  const conflict = result && !result.ok && result.reason === 'conflict';
  return <section className="mt-8 rounded-xl border border-border bg-card p-5">
    <h2 className="text-xl font-semibold">{t('title.support_feedback')}</h2>
    <p className="my-3 text-sm text-muted-foreground">{t('msg.support_feedback_privacy')}</p>
    {result?.ok ? <div className="space-y-3">
      <p role="status">{t('msg.support_feedback_received')}</p>
      <p className="break-all font-mono text-xs text-muted-foreground">{result.receiptId}</p>
      <Button type="button" variant="outline" onClick={startNew}>{t('action.new')}</Button>
    </div> : <form className="space-y-4" onSubmit={submit}>
      <fieldset disabled={busy || !!conflict} className="space-y-3">
        <legend className="mb-2 text-sm font-medium">{t('label.type')}</legend>
        <div className="flex flex-wrap gap-2">
          {(['bug', 'feature'] as const).map(kind => (
            <Button type="button" key={kind} variant={draft.kind === kind ? 'default' : 'outline'}
              aria-pressed={draft.kind === kind} onClick={() => setDraft(p => ({ ...p, kind }))}>
              {t(kind === 'bug' ? 'action.report_bug' : 'action.request_feature')}
            </Button>
          ))}
        </div>
        <label className="block text-sm font-medium" htmlFor="support-feedback-summary">{t('label.summary')}</label>
        <Input id="support-feedback-summary" value={draft.summary} maxLength={SUPPORT_SUMMARY_LIMIT}
          onChange={e => setDraft(p => ({ ...p, summary: e.target.value }))} required />
        <label className="block text-sm font-medium" htmlFor="support-feedback-description">{t('label.description')}</label>
        <p id="support-feedback-hint" className="text-xs text-muted-foreground">
          {t(draft.kind === 'bug' ? 'msg.support_feedback_bug_hint' : 'msg.support_feedback_feature_hint')}
        </p>
        <textarea id="support-feedback-description" aria-describedby="support-feedback-hint"
          className="min-h-28 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline focus-visible:outline-ring"
          value={draft.description} maxLength={SUPPORT_DESCRIPTION_LIMIT}
          onChange={e => setDraft(p => ({ ...p, description: e.target.value }))} required />
      </fieldset>
      <p className="text-xs text-muted-foreground">{t('label.support_context')}: {Object.values(context).filter(Boolean).join(' · ')}</p>
      {result && !result.ok && <p role="alert" className="text-sm text-destructive">
        {t(result.reason === 'conflict' ? 'msg.support_feedback_conflict' : result.reason === 'limit' ? 'msg.support_feedback_limit' : 'msg.support_feedback_retry')}
      </p>}
      {conflict ? <Button type="button" variant="outline" onClick={() => { id.current = null; setResult(null); }}>{t('action.new')}</Button>
        : <Button type="submit" disabled={busy || !canSubmitSupportFeedback(draft)}>
          {t(busy ? 'msg.loading' : 'action.send')}
        </Button>}
    </form>}
  </section>;
}
