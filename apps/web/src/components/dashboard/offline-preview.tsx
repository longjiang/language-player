'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
  useSyncExternalStore, type MouseEventHandler, type ReactNode } from 'react';
import Link from 'next/link';
import { Image as ImageIcon, WifiOff } from 'lucide-react';
import { dashboardPreviewScope } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { useNetworkOnline } from '@/hooks/use-network-online';
import {
  getDashboardPreviewLease, isDashboardPreviewLeaseActive, readDashboardCards, readDashboardImage,
  rememberDashboardImage, subscribeDashboardPreviewLease, writeDashboardCards,
  readDashboardMemoryPage, writeDashboardMemoryPage,
  type DashboardCacheLease,
} from '@/lib/dashboard-preview-cache';

const serverLease = () => null;
export const useDashboardOnline = useNetworkOnline;

interface PreviewCacheScope {
  lease: DashboardCacheLease;
  scope: string;
}
const PreviewContext = createContext<PreviewCacheScope | "pending" | null>(null);

export function DashboardPreviewProvider({ owner, l1, l2, children }: {
  owner: string | null | undefined; l1: string; l2: string; children: ReactNode;
}) {
  const lease = useSyncExternalStore(subscribeDashboardPreviewLease, getDashboardPreviewLease, serverLease);
  const context = useMemo(() => {
    if (owner === undefined || (lease && owner !== lease.owner)) return 'pending' as const;
    return lease ? { lease, scope: dashboardPreviewScope(owner, l1, l2) } : null;
  }, [lease, owner, l1, l2]);
  return <PreviewContext.Provider value={context}>{children}</PreviewContext.Provider>;
}

export function useDashboardStoredPage<T>(widget: string, feed: string, storage: 'disk' | 'memory' = 'disk') {
  const value = useContext(PreviewContext);
  const pending = value === 'pending';
  const context = value === 'pending' ? null : value;
  const key = JSON.stringify([pending, context?.lease.stamp, context?.scope, widget, feed, storage]);
  const [snapshot, setSnapshot] = useState<{ key: string; items: T[] | null }>();
  useEffect(() => {
    const read = storage === 'memory' ? readDashboardMemoryPage<T> : readDashboardCards<T>;
    const items = context ? read(context.lease, context.scope, widget, feed) : null;
    setSnapshot({ key, items });
  }, [widget, feed, context, key, storage]);
  const write = useCallback((items: T[]) => {
    if (!context || !isDashboardPreviewLeaseActive(context.lease)) return;
    const writePage = storage === 'memory' ? writeDashboardMemoryPage<T> : writeDashboardCards<T>;
    writePage(context.lease, context.scope, widget, feed, items);
    setSnapshot(prev => prev?.key === key && JSON.stringify(prev.items) === JSON.stringify(items)
      ? prev : { key, items });
  }, [widget, feed, context, key, storage]);
  return {
    key,
    scoped: context !== null,
    pending,
    items: snapshot?.key === key ? snapshot.items : null,
    lookingUp: context !== null && snapshot?.key !== key,
    write,
  };
}

type FeedState<T> = { key: string; items: T[] | null; loading: boolean; error: boolean };

export function useDashboardRemoteFeed<T>({
  widget, feed, load, limit, refreshToken, project, enabled = true, storage, onError,
}: {
  widget: string;
  feed: string;
  load: (signal: AbortSignal) => Promise<T[]>;
  limit: number;
  refreshToken: number;
  project?: (items: T[]) => T[];
  enabled?: boolean;
  storage?: 'disk' | 'memory';
  onError?: (error: unknown) => void;
}) {
  const online = useDashboardOnline();
  const { key, items: saved, lookingUp, pending, write } = useDashboardStoredPage<T>(widget, feed, storage);
  const [state, setState] = useState<FeedState<T>>();
  const [retryNo, setRetryNo] = useState(0);
  const projectRef = useRef(project);
  projectRef.current = project;
  const limitRef = useRef(limit);
  limitRef.current = limit;
  useEffect(() => {
    if (!online || !enabled || pending) return;
    const controller = new AbortController();
    setState(prev => ({
      key, items: prev?.key === key ? prev.items : null, loading: true, error: false,
    }));
    void (async () => {
      try {
        const items = await load(controller.signal);
        if (controller.signal.aborted) return;
        const keep = projectRef.current?.(items) ?? items;
        write(keep.slice(0, limitRef.current));
        setState({ key, items, loading: false, error: false });
      } catch (error) {
        if (controller.signal.aborted) return;
        onError?.(error);
        setState(prev => ({
          key, items: prev?.key === key ? prev.items : null, loading: false, error: true,
        }));
      }
    })();
    return () => controller.abort();
  }, [key, online, enabled, pending, load, refreshToken, retryNo, write, onError]);

  const live = state?.key === key ? state : undefined;
  const previous = live?.items ?? saved;
  const items = !online ? saved ?? live?.items?.slice(0, limit) ?? [] : previous ?? [];
  return {
    online,
    items,
    loading: pending || lookingUp || (enabled && online && !live?.error && !previous && (!live || live.loading)),
    error: !!live?.error && previous === null && online,
    refreshFailed: !!live?.error && online,
    savedCue: items.length > 0 && (!online || !live?.items || !!live.error),
    offlineEmpty: !online && saved === null && !live?.items,
    retry: () => setRetryNo(n => n + 1),
  };
}

/** Display and persist first-page cards from the existing user-library provider.
 * The provider owns network fetches; the widget neither fetches nor stores edits. */
export function useDashboardLibraryFeed<T>({
  widget, feed, items, limit, signedIn, loaded, failed, refreshToken, refresh,
}: {
  widget: string; feed: string; items: T[]; limit: number; signedIn: boolean;
  loaded: boolean; failed: boolean; refreshToken: number; refresh: () => void;
}) {
  const online = useDashboardOnline();
  const { items: saved, lookingUp, pending, write } = useDashboardStoredPage<T>(widget, feed);
  const handledRefresh = useRef(refreshToken);
  useEffect(() => {
    if (refreshToken === handledRefresh.current) return;
    handledRefresh.current = refreshToken;
    if (online && signedIn && !pending) refresh();
  }, [online, pending, refresh, refreshToken, signedIn]);

  const live = signedIn && !pending && loaded;
  const previous = live && (!failed || items.length > 0) ? items : null;
  const visible = !signedIn || pending ? [] : !online
    ? saved ?? previous?.slice(0, limit) ?? []
    : previous ?? saved ?? [];
  useEffect(() => {
    if (live && online && !failed) write(items.slice(0, limit));
  }, [live, online, failed, items, limit, write]);

  return {
    online,
    items: visible,
    loading: pending || lookingUp || (online && signedIn && !loaded && saved === null),
    error: online && signedIn && failed && previous === null && saved === null,
    offlineEmpty: !online && (!signedIn || (previous === null && saved === null)),
    savedCue: visible.length > 0 && (!online || failed || !live),
  };
}

export function DashboardSavedPreview({ show }: { show: boolean }) {
  const t = useT();
  return show ? (
    <span role="status" className="absolute end-2 top-1 z-10 flex items-center gap-1 rounded-md bg-card/95 px-1.5 py-0.5 text-[10px] text-muted-foreground">
      <WifiOff aria-hidden="true" className="size-3" />
      {t('dashboard.saved_preview')}
    </span>
  ) : null;
}

export function DashboardOfflineEmpty() {
  const t = useT();
  return (
    <div className="flex h-full min-h-0 flex-col items-center justify-center gap-1 p-2 text-center text-xs text-muted-foreground">
      <WifiOff aria-hidden="true" className="size-4" />
      {t('dashboard.offline_preview_unavailable')}
    </div>
  );
}

export function DashboardRemoteLink({ enabled, href, label, title, className, onClick, children }: {
  enabled: boolean;
  href: string;
  label?: string;
  title?: string;
  className?: string;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
  children: ReactNode;
}) {
  const t = useT();
  if (enabled) {
    return <Link href={href} aria-label={label} title={title} className={className} onClick={onClick}>{children}</Link>;
  }
  const note = t('dashboard.online_preview_requires_connection');
  return (
    <span role="link" aria-disabled="true" aria-label={label ? `${label} — ${note}` : note}
      title={note} className={className} tabIndex={0}>
      {children}
    </span>
  );
}

export function DashboardPreviewImage({
  id, src, alt = '', persist, preferSaved = false, playable = false, fallbackSrc, className, fallback, onMissing,
}: {
  id: string;
  src: string | null;
  alt?: string;
  persist: boolean;
  preferSaved?: boolean;
  /** Local book covers can still be displayed with no network. */
  playable?: boolean;
  fallbackSrc?: string | null;
  className?: string;
  fallback?: ReactNode;
  onMissing?: () => void;
}) {
  const value = useContext(PreviewContext);
  const context = value === 'pending' ? null : value;
  const online = useDashboardOnline();
  const loadCached = !!context && persist && (preferSaved || !online);
  const imageScope = JSON.stringify([context?.lease.stamp, context?.scope, id]);
  const [cached, setCached] = useState<{ scope: string; src: string } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [failedFallback, setFailedFallback] = useState<string | null>(null);
  const networkSrc = failed !== src ? src : failedFallback !== fallbackSrc ? fallbackSrc : null;
  const cachedSrc = loadCached && cached?.scope === imageScope ? cached.src : null;
  const effectiveSrc = cachedSrc ?? ((online || playable) ? networkSrc : null);
  const captureController = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!loadCached || !context || typeof URL.createObjectURL !== 'function') return;
    let cancelled = false;
    let url: string | null = null;
    void readDashboardImage(context.lease, context.scope, id).then(blob => {
      if (!blob || cancelled) return;
      url = URL.createObjectURL(blob);
      setCached({ scope: imageScope, src: url });
    });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
      setCached(prev => prev?.scope === imageScope ? null : prev);
    };
  }, [context, id, imageScope, loadCached]);

  useEffect(() => () => captureController.current?.abort(), [context, id, effectiveSrc, online]);

  if (!effectiveSrc) return fallback ?? <ImageIcon aria-hidden="true" className="size-6 text-muted-foreground/60" />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={effectiveSrc}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      className={className}
      onLoad={() => {
        if (!context || !persist || !online || cachedSrc) return;
        captureController.current?.abort();
        const controller = new AbortController();
        captureController.current = controller;
        void rememberDashboardImage(context.lease, context.scope, id, effectiveSrc, controller.signal);
      }}
      onError={() => {
        if (cachedSrc) { setCached(null); return; }
        if (failed !== src) setFailed(src);
        else if (fallbackSrc !== failedFallback) setFailedFallback(fallbackSrc ?? null);
        if (online && (!fallbackSrc || effectiveSrc === fallbackSrc || src === fallbackSrc)) onMissing?.();
      }}
    />
  );
}
