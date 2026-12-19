import { useEffect, useRef, useState } from 'react';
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
import { resolveLibraryPreview, type LibraryPreviewResult } from '@/lib/dashboard-library-preview';

type Stored<T> = { key: string; items?: T[]; images: Record<string, string>; checked: boolean; fresh?: boolean };

const EMPTY_IMAGES: Record<string, string> = {};

/** The provider owns all library network reads; this hook only mirrors displays. */
export function useLibraryDashboardPreview<T>(
  widget: 'playlists' | 'liked-videos',
  result: LibraryPreviewResult<T>,
  perPage: number,
  imagePreviews: (cards: T[]) => PreviewImage[],
) {
  const { user, loading: authLoading } = useAuth();
  const { l1Lang, l2Lang } = useLanguage();
  const offline = useEffectiveOffline();
  const owner = user?.id;
  const feed = `${widget}:${perPage}`;
  const scope = dashboardPreviewScope(owner ?? null, l1Lang.code, l2Lang.code);
  const key = JSON.stringify([scope, feed]);
  const generation = dashboardPreviewGeneration();
  const activeKey = useRef(key);
  activeKey.current = key;
  const [stored, setStored] = useState<Stored<T> | null>(null);

  useEffect(() => {
    if (authLoading || !owner) return;
    let cancelled = false;
    void readDashboardPreview<T>(scope, feed).catch(() => undefined).then((disk) => {
      if (cancelled || activeKey.current !== key || generation !== dashboardPreviewGeneration()) return;
      setStored((previous) => {
        const memory = previous?.key === key ? previous : null;
        return {
          key,
          items: memory?.fresh ? memory.items : disk?.items ?? memory?.items,
          images: disk?.images ?? memory?.images ?? EMPTY_IMAGES,
          checked: true,
          fresh: memory?.fresh,
        };
      });
    });
    return () => { cancelled = true; };
  }, [authLoading, feed, generation, key, offline, owner, scope]);

  useEffect(() => {
    if (authLoading || !owner || offline || result.status !== 'ready' || generation !== dashboardPreviewGeneration()) return;
    const items = result.items.slice(0, perPage);
    setStored((previous) => ({
      key,
      items,
      images: previous?.key === key ? previous.images : EMPTY_IMAGES,
      checked: previous?.key === key && previous.checked,
      fresh: true,
    }));
    void writeDashboardPreview(scope, feed, items, imagePreviews(items),
      () => activeKey.current === key && generation === dashboardPreviewGeneration()).catch(() => undefined);
  }, [authLoading, feed, generation, imagePreviews, key, offline, owner, perPage, result, scope]);

  const current = stored?.key === key && !authLoading && !!owner ? stored : null;
  const view = resolveLibraryPreview(offline, result, current?.items);
  return {
    ...view,
    offline,
    images: current?.images ?? EMPTY_IMAGES,
    loading: view.loading || ((!current || !current.checked) && view.items === undefined),
  };
}
