import { useEffect, useRef, useState } from 'react';
import { apiClient } from '@langplayer/api-client';
import { hostedReviewHeaders } from './hosted-review-session';
import { authenticatedTranslationFetch } from '@/lib/authenticated-fetch';
import { PYTHON_API_URL } from '@/lib/api-url';

type Page = {
  history: unknown[];
  next?: { before: number; ratingId: string };
  translation?: string;
  explanation?: string;
};
type Detail = {
  id: string;
  data?: Page;
  status: 'loading' | 'ready' | 'unavailable';
  pending?: boolean;
};

export function useReviewDetail(path: string | null, scope: string) {
  const id = JSON.stringify([path, scope]);
  const [result, set] = useState<Detail>();
  const active = useRef<AbortController | null>(null);
  const current = result?.id === id ? result : null;
  const data = current?.data;
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    active.current = controller;
    set({ id, status: 'loading' });
    apiClient
      .get<Page>(path, { signal: controller.signal, headers: hostedReviewHeaders() })
      .then((page) => {
        if (!controller.signal.aborted) set({ id, data: page, status: 'ready' });
      })
      .catch(() => {
        if (!controller.signal.aborted) set({ id, status: 'unavailable' });
      });
    return () => {
      controller.abort();
      active.current = null;
    };
  }, [id, path]);
  function more() {
    const next = data?.next,
      signal = active.current?.signal;
    if (!path || !signal || !next || current?.status !== 'ready' || current.pending) return false;
    set({ ...current, status: 'loading' });
    apiClient
      .get<Page>(path, { params: next, signal, headers: hostedReviewHeaders() })
      .then((page) => {
        if (!signal.aborted) set({ id, status: 'ready', data: { ...data, ...page } });
      })
      .catch(() => {
        if (!signal.aborted) set({ ...current, status: 'unavailable' });
      });
    return true;
  }
  function sentence(owner: string, feature: 'translate' | 'explain', body: object) {
    const signal = active.current?.signal;
    if (!signal || !data || current?.status !== 'ready' || current.pending) return false;
    const key = feature === 'translate' ? 'translation' : 'explanation';
    if (data[key]) return false;
    set({ ...current, pending: true });
    const endpoint = feature === 'translate' ? '/translate' : '/chatgpt';
    authenticatedTranslationFetch(owner, PYTHON_API_URL + endpoint, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', 'X-LP-Review-Consent': 'explicit' },
      body: JSON.stringify(body),
    })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const json = await res.json();
        const text = feature === 'translate' ? json.translated_text : json.response;
        if (typeof text !== 'string' || !text.trim() || text.length > 12000) throw Error();
        if (!signal.aborted) set({ ...current, pending: false, data: { ...data, [key]: text } });
      })
      .catch(() => {
        if (!signal.aborted) set({ ...current, pending: false, status: 'unavailable' });
      });
    return true;
  }
  return {
    data,
    status: current?.status ?? 'unavailable',
    pending: !!current?.pending,
    more,
    sentence,
  };
}
