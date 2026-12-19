import { useCallback, useEffect, useRef, useState } from 'react';
import { dashboardPreviewScope } from '@langplayer/shared';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useEffectiveOffline } from '@/contexts/SyncStatusContext';
import {
  dashboardPreviewGeneration,
  readDashboardPreview,
  writeDashboardPreview,
  type PreviewImage,
} from '@/lib/dashboard-preview-cache';

type Snapshot<T> = {
  key: string;
  items: T[] | undefined;
  images: Record<string, string>;
  failed: boolean;
  loading: boolean;
  saved: boolean;
};
const EMPTY: Record<string, string> = {};
const NO_ITEMS: never[] = [];

export function useDashboardPreview<T>({
  feed,
  enabled = true,
  refreshToken = 0,
  load,
  prepare,
}: {
  feed: string;
  enabled?: boolean;
  refreshToken?: number;
  load: (signal: AbortSignal) => Promise<T[]>;
  prepare: (items: T[]) => { items: T[]; previews: PreviewImage[] } | null;
}) {
  const { user, loading: authLoading } = useAuth();
  const { l1Lang, l2Lang } = useLanguage();
  const offline = useEffectiveOffline();
  const scope = dashboardPreviewScope(user?.id ?? null, l1Lang.code, l2Lang.code);
  const key = JSON.stringify([scope, feed]);
  const renderGeneration = dashboardPreviewGeneration();
  const [state, setState] = useState<Snapshot<T> | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const currentKey = useRef(key);
  currentKey.current = key;
  const prepareRef = useRef(prepare);
  prepareRef.current = prepare;
  const retry = useCallback(() => setRetryKey((prev) => prev + 1), []);
  const remember = useCallback((items: T[], previews: PreviewImage[]) => {
    if (authLoading || !enabled || offline || currentKey.current !== key || renderGeneration !== dashboardPreviewGeneration()) return;
    void writeDashboardPreview(scope, feed, items, previews, () => currentKey.current === key).catch(() => undefined);
  }, [authLoading, enabled, feed, key, offline, renderGeneration, scope]);

  useEffect(() => {
    if (!enabled || authLoading) return;
    const controller = new AbortController();
    const generation = dashboardPreviewGeneration();
    const valid = () => !controller.signal.aborted && currentKey.current === key &&
      generation === dashboardPreviewGeneration();
    const empty = { key, items: undefined, images: EMPTY, failed: false, loading: true, saved: false };
    setState((prev) => prev?.key === key ? { ...prev, failed: false, loading: true } : empty);

    let fresh = false;
    const restore = readDashboardPreview<T>(scope, feed).catch(() => undefined).then((cached) => {
      if (!valid() || !cached || fresh) return;
      setState((prev) => {
        const current = prev?.key === key ? prev : empty;
        if (offline || current.items === undefined) return { ...current, ...cached, saved: true };
        return { ...current, images: cached.images };
      });
    });
    if (offline) {
      void restore.then(() => {
        if (valid()) setState((prev) => ({ ...(prev?.key === key ? prev : empty), loading: false }));
      });
    } else void (async () => {
      try {
        const items = await load(controller.signal);
        if (!valid()) return;
        fresh = true;
        setState((prev) => ({
          key, items, images: prev?.key === key ? prev.images : EMPTY,
          loading: false, saved: false, failed: false,
        }));
        // Capture display inputs from this request before account/pair changes.
        const preview = prepareRef.current(items);
        if (preview) void writeDashboardPreview(scope, feed, preview.items, preview.previews, valid).catch(() => undefined);
      } catch {
        if (valid()) setState((prev) => ({ ...(prev?.key === key ? prev : empty), loading: false, failed: true }));
      }
    })();
    return () => controller.abort();
  }, [authLoading, enabled, feed, key, load, offline, refreshToken, retryKey, scope]);

  const current = enabled && !authLoading && state?.key === key ? state : null;
  return {
    items: current?.items ?? NO_ITEMS,
    fresh: current?.items !== undefined && !current.saved && !current.loading && !current.failed,
    offline,
    offlineEmpty: offline && current?.items === undefined,
    saved: !!current?.items?.length && (offline || current.saved || current.failed),
    loading: (!current || current.loading) && current?.items === undefined,
    error: !!current?.failed && current.items === undefined,
    images: current?.images ?? EMPTY,
    retry, remember,
  };
}
