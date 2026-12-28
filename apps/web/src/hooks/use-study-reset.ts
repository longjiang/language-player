'use client';

import { useEffect, useRef, useState } from 'react';
import {
  makeSupportRequestId, parseStudyResetResponse, studyResetMetadata, studyResetRequest,
  type StudyResetKind, type StudyResetRequest, type StudySummary,
} from '@langplayer/shared';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { PYTHON_API_URL } from '@/lib/api-url';
import { acceptStudyResetMetadata } from '@/lib/study-time';

type Intent = { owner: string; l2: string; request: StudyResetRequest };
type Props = { owner: string | null; l2: string; summary: StudySummary | null; cached: boolean; offline: boolean; sync:{ready:boolean}; retry: () => void };

export function useStudyReset({ owner, l2, summary, cached, offline, sync, retry }: Props) {
  const scope = JSON.stringify([owner, l2]);
  const mountedScope = useRef(scope);
  mountedScope.current = scope;
  const running = useRef<Intent | null>(null);
  const [intent, setIntent] = useState<Intent | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<'failed' | 'conflict' | null>(null);
  useEffect(() => {
    mountedScope.current = scope;
    setIntent(null); setPending(false); setError(null); running.current = null;
    return () => { mountedScope.current = ''; };
  }, [scope]);

  const canReset = (kind: StudyResetKind) =>
    !!owner && sync.ready && !cached && !offline && kind==='measured' && summary?.resetCapabilities?.measured===true;

  function open(kind: StudyResetKind) {
    if (!owner || !canReset(kind) || running.current) return;
    const request = studyResetRequest(summary, l2, kind, makeSupportRequestId());
    if (!request) return;
    setError(null); setIntent({owner,l2,request});
  }
  function close() {
    if (running.current) return;
    setIntent(null); setError(null);
  }
  async function confirm() {
    if (!intent || running.current || offline || !owner || intent.owner!==owner || intent.l2!==l2 || error==='conflict') return;
    const current = intent;
    running.current = current; setPending(true); setError(null);
    const stillCurrent = () => mountedScope.current===scope && running.current===current;
    try {
      const response = await authenticatedFetch(PYTHON_API_URL+'/study-time/reset', {
        method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(current.request),
      },current.owner);
      if (!stillCurrent()) return;
      if (response.status===409) { setError('conflict'); retry(); return; }
      if (!response.ok) throw new Error('reset unavailable');
      const result=parseStudyResetResponse(await response.json(),current.request);
      if(!result||!stillCurrent())throw new Error('reset response invalid');
      await acceptStudyResetMetadata(current.owner,studyResetMetadata(result));
      if(!stillCurrent())return;
      retry();setIntent(null);
    } catch {
      if(stillCurrent())setError('failed');
    } finally {
      if(stillCurrent()){running.current=null;setPending(false);}
    }
  }
  // Account/language switch hides stale confirmation synchronously, before effects.
  return { intent: intent?.owner===owner&&intent.l2===l2 ? intent : null, pending, error, canReset, open, close, confirm };
}
