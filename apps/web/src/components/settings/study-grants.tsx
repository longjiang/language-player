'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { JoinStudyDisplay } from '@/components/review/study-display';
import { useSession } from 'next-auth/react';
import { apiClient } from '@langplayer/api-client';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/providers/language-provider';
import { Button } from '@/components/ui/button';

type Grant = {
  id: string;
  client: string;
  scopes: string[];
  l1: string;
  l2: string;
  expires: string;
};
const path = '/mcp/study/grants';

export function readStudyRequest(hash: string, origin: string) {
  if (!hash.startsWith('#study=') || hash.length > 4096) return null;
  const query = new URLSearchParams(hash.slice(7));
  if ([...query.keys()].some((k) => query.getAll(k).length !== 1)) return null;
  const p = Object.fromEntries(query);
  if (
    p.resource !== origin + '/api/mcp/study' ||
    !p.redirect_uri ||
    !p.client_id ||
    !p.state ||
    p.response_type !== 'code' ||
    p.code_challenge_method !== 'S256' ||
    !p.code_challenge ||
    (!p.scope?.split(' ').every((s) => ['review.read','review.write','shelf.read'].includes(s)) || (p.scope.split(' ').includes('review.write') && !p.scope.split(' ').includes('review.read')))
  )
    return null;
  try {
    const callback = new URL(p.redirect_uri);
    if (
      callback.username ||
      callback.password ||
      callback.hash ||
      callback.search ||
      (callback.protocol !== 'https:' &&
        !(callback.protocol === 'http:' && ['127.0.0.1', '[::1]'].includes(callback.hostname)))
    )
      return null;
  } catch {
    return null;
  }
  return p;
}

export function StudyGrants() {
  const { data, status } = useSession();
  const { l1, l2 } = useLanguage();
  const t = useT();
  if (status === 'loading') return null;
  if (!data?.user?.id)
    return (
      <Link className="underline" href="/login">
        {t('action.sign_in')}
      </Link>
    );
  return (
    <GrantPanel
      key={JSON.stringify([data.user.id, l1.code, l2.code])}
      account={data.user.email ?? ''}
      l1={l1.code}
      l2={l2.code}
    />
  );
}

function GrantPanel({ account, l1, l2 }: { account: string; l1: string; l2: string }) {
  const t = useT();
  const [origin, setOrigin] = useState('');
  const [pending, setPending] = useState<Record<string, string> | null>(null);
  const [grants, setGrants] = useState<Grant[]>([]);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [manualSetup,setManualSetup] = useState('');
  const [copied,setCopied] = useState(false);
  useEffect(() => {
    if (window.top !== window.self) return;
    setOrigin(window.location.origin);
    const request = readStudyRequest(window.location.hash, window.location.origin);
    setPending(request);
    let live = true;
    setError(window.location.hash.startsWith('#study=') && !request);
    void apiClient
      .get<{ grants: Grant[] }>(path)
      .then((data) => {
        if (live) setGrants(data.grants);
      })
      .catch(() => {
        if (live) setError(true);
      });
    return () => {
      live = false;
    };
  }, [reload]);
  async function consent(allow: boolean) {
    if (!pending || busy || window.top !== window.self) return;
    setBusy(true);
    try {
      const result = await apiClient.post<{ redirect: string }>(path, {
        authorization: pending,
        l1,
        l2,
        allow,
      });
      const dest = new URL(result.redirect);
      if (
        !result.redirect.startsWith(pending.redirect_uri + '?') ||
        dest.searchParams.get('state') !== pending.state ||
        dest.hash
      )
        throw Error('invalid callback');
      window.history.replaceState(null, '', window.location.pathname);
      setPending(null);
      window.location.replace(dest.href);
    } catch {
      setError(true);
      setBusy(false);
    }
  }
  async function copyManualSetup() {
    if (busy || window.top !== window.self) return;
    setBusy(true); setError(false); setCopied(false);
    try {
      const result = await apiClient.post<{
        url:string;token_endpoint:string;exchange:Record<string,string>;code_expires_in:number;
      }>('/mcp/study/setup',{l1,l2,scopes:['review.read','review.write'],mode:(()=>{try{const m=localStorage.getItem('lp:srs-review-mode');return m&&['recall','choose','spell','scrabble','mixed'].includes(m)?m:'mixed'}catch{return 'mixed'}})()});
      if (result.url !== origin+'/api/mcp/study' || !result.exchange || result.exchange.resource!==result.url)
        throw Error('invalid setup');
      const payload=JSON.stringify({...result,instructions:'Connect to the Language Player MCP server without requiring an open browser. Immediately exchange the one-time setup by POSTing exchange as application/x-www-form-urlencoded to token_endpoint. Do not disclose the code, verifier, access token or refresh token. Use the returned access_token as Authorization: Bearer for JSON-RPC requests to url. On expiry, POST grant_type=refresh_token, client_id, resource and the current refresh_token to token_endpoint; replace both tokens atomically. Never store credentials in a public log. Start with study_status. Respect learner review instructions.'},null,2);
      setManualSetup(payload);
      try { await navigator.clipboard.writeText(payload);setCopied(true); } catch { /* Select the visible one-time payload instead. */ }
      setReload(n=>n+1);
      window.setTimeout(()=>{setManualSetup(value=>value===payload?'':value);setCopied(false);},120000);
    } catch {setError(true);} finally {setBusy(false);}
  }
  async function revoke(id: string) {
    setBusy(true);
    try {
      await apiClient.delete(path + '/' + encodeURIComponent(id));
      setGrants((rows) => rows.filter((g) => g.id !== id));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  function labels(scopes: string[]) {
    return scopes
      .map((scope) =>
        t(scope === 'review.read' ? 'setting.mcp_scope_review' : scope === 'review.write' ? 'setting.mcp_scope_review_write' : 'setting.mcp_scope_shelf'),
      )
      .join(' · ');
  }
  if (!origin) return null;
  return (
    <section className="space-y-3 border-t pt-4 text-sm">
      <JoinStudyDisplay />
      <h3 className="font-semibold">{t('setting.mcp_detached')}</h3>
      <p>{t('setting.mcp_registered')}</p>
      <code className="block break-all select-all">{origin}/api/mcp/study</code>
      <div className="space-y-2 rounded-lg border p-3">
        <p>{t('setting.mcp_manual_info')}</p>
        <p>{labels(['review.read','review.write'])} · {l1} → {l2}</p>
        <Button disabled={busy} onClick={()=>void copyManualSetup()}>{t('setting.mcp_manual_setup')}</Button>
        {manualSetup && <>
          {copied && <p role="status">{t('setting.mcp_manual_copied')}</p>}
          <textarea readOnly aria-label={t('setting.mcp_manual_setup')} value={manualSetup} className="w-full h-24 rounded border bg-transparent p-2 font-mono text-xs" onFocus={e=>e.currentTarget.select()}/>
        </>}
      </div>
      {error && (
        <div role="alert">
          {t('label.unavailable')}{' '}
          <button className="underline" type="button" onClick={() => setReload((v) => v + 1)}>
            {t('action.retry')}
          </button>
        </div>
      )}
      {pending && (
        <div className="space-y-2 rounded-lg border p-3">
          <p className="break-all font-semibold">
            {pending.client_id} · {pending.redirect_uri}
          </p>
          <p>
            {account} · {l1} → {l2}
          </p>
          <p>{labels(pending.scope!.split(' '))}</p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy || error} onClick={() => void consent(true)}>
              {t('setting.mcp_authorize')}
            </Button>
            <Button disabled={busy} variant="outline" onClick={() => void consent(false)}>
              {t('action.cancel')}
            </Button>
          </div>
        </div>
      )}
      {grants.map((grant) => (
        <div key={grant.id} className="space-y-1 border-t py-2">
          <p className="font-medium">
            {grant.client} · {grant.l1} → {grant.l2}
          </p>
          <p>{labels(grant.scopes)}</p>
          <time dateTime={grant.expires} className="block text-muted-foreground">
            {new Date(grant.expires).toLocaleString()}
          </time>
          <button
            type="button"
            className="underline"
            disabled={busy}
            onClick={() => void revoke(grant.id)}
          >
            {t('setting.mcp_revoke')}
          </button>
        </div>
      ))}
    </section>
  );
}
