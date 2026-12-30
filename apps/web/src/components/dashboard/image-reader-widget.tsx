'use client';

import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CloudDownload, ImageIcon, Upload } from 'lucide-react';
import { useSession } from 'next-auth/react';
import { dashboardShelfImageId, firstDashboardShelfImage } from '@langplayer/shared';
import { ShelfImageThumb } from '@/components/reader/shelf-image-thumb';
import { listShelf } from '@/lib/shelf-sync';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import {
  loadImageGallery,
  saveImageGallery,
  stageImageFiles,
  type ImageReaderPersistedEntry,
  type StagedImageFile,
} from '@/lib/image-reader-store';
import { log, logwarn } from '@/lib/logger';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetSkeleton } from './widget-state';
import { DashboardOfflineEmpty, DashboardPreviewImage, DashboardRemoteLink,
  useDashboardRemoteFeed } from './offline-preview';
import type { DashboardWidgetProps } from './widget-types';

const IMAGE_ACCEPT =
  'image/png,image/jpeg,image/gif,image/webp,image/heic,image/heif,image/tiff,image/bmp';

function isSupportedImage(file: File): boolean {
  return /^image\/(png|jpe?g|gif|webp|heic|heif|tiff?|bmp)$/i.test(file.type);
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('read failed'));
    reader.readAsDataURL(file);
  });
}

interface GalleryState {
  l2: string;
  owner: string | null;
  status: 'loading' | 'ready' | 'error';
  entries: ImageReaderPersistedEntry[];
}

/**
 * Image Reader — a 1×1, title-less tile showing the most recent image, with
 * side arrows for the current L2's recent images (SPEC-146). Empty shows a
 * real drop/picker placeholder that hands the files to the full reader's
 * existing import/OCR/shelf pipeline.
 */
export function ImageReaderWidget({ size, refreshToken = 0 }: DashboardWidgetProps) {
  const { l1, l2 } = useLanguage();
  const { data: session, status: authStatus } = useSession();
  const authLoading = authStatus === 'loading';
  const userId = authStatus === 'authenticated' ? session?.user?.id ?? null : null;
  const t = useT();
  const router = useRouter();
  const l2Code = baseCode(l2.code);
  const [state, setState] = useState<GalleryState | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [dropError, setDropError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const readerHref = `/${l1.code}/${l2.code}/image-reader`;
  const wide = size?.cols === 2;
  const scopeReady = !authLoading;

  useEffect(() => {
    if (!scopeReady) return;
    let cancelled = false;
    setState((prev) =>
      prev?.l2 === l2Code && prev.owner === userId && prev.status === 'ready'
        ? prev
        : { l2: l2Code, owner: userId, status: 'loading', entries: [] },
    );
    loadImageGallery(l2Code)
      .then((gallery) => {
        if (cancelled) return;
        const entries = (gallery?.entries ?? [])
          .filter((entry) => !!entry.dataUrl)
          .sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0));
        setState({ l2: l2Code, owner: userId, status: 'ready', entries });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        log('[LP Web] dashboard image widget could not load local gallery', { l2: l2Code, err: String(err) });
        setState((prev) =>
          prev?.l2 === l2Code && prev.owner === userId && prev.status === 'ready' && prev.entries.length
            ? prev
            : { l2: l2Code, owner: userId, status: 'error', entries: [] },
        );
      });
    return () => {
      cancelled = true;
    };
  }, [l2Code, refreshToken, retryKey, scopeReady, userId]);

  const current = scopeReady && state?.l2 === l2Code && state.owner === userId ? state : null;
  const loadCloud = useCallback(async () => {
    const item = firstDashboardShelfImage((await listShelf('image')).items, l2Code);
    return item ? [{ sha256: item.sha256, title: item.title }] : [];
  }, [l2Code]);
  const cloudEnabled = !!userId && current?.status === 'ready' && current.entries.length === 0;
  const preview = useDashboardRemoteFeed({
    widget: 'image-reader', feed: 'cloud-preview', enabled: cloudEnabled,
    load: loadCloud, limit: 1, refreshToken,
  });
  const cloud = cloudEnabled ? preview.items[0] : undefined;

  const openImage = async (entry: ImageReaderPersistedEntry) => {
    try {
      const gallery = await loadImageGallery(l2Code);
      if (gallery) {
        await saveImageGallery(l2Code, { entries: gallery.entries, currentId: entry.id });
      } else {
        await saveImageGallery(l2Code, { entries: [entry], currentId: entry.id });
      }
    } catch (err) {
      logwarn('[LP Web] dashboard image widget could not remember the selected image', {
        err: String(err),
      });
    }
    // Deep-link the click: the reader's default landing is its shelf, so a
    // plain route push would show the gallery instead of the tapped image.
    router.push(`${readerHref}?image=${encodeURIComponent(entry.id)}`);
  };

  const handleFiles = async (files: File[]) => {
    const supported = files.filter(isSupportedImage);
    if (supported.length === 0) {
      setDropError(t('msg.no_image_in_clipboard'));
      return;
    }
    setDropError(null);
    try {
      const results = await Promise.allSettled(supported.map(readAsDataUrl));
      const staged: StagedImageFile[] = [];
      results.forEach((result, index) => {
        if (result.status === 'fulfilled' && result.value) {
          const file = supported[index]!;
          staged.push({
            name: file.name,
            type: file.type || 'image/jpeg',
            dataUrl: result.value,
            lastModified: file.lastModified,
          });
        }
      });
      if (staged.length === 0) {
        setDropError(t('msg.failed_to_load_images'));
        return;
      }
      await stageImageFiles(l2Code, staged);
      router.push(readerHref);
    } catch (err) {
      logwarn('[LP Web] dashboard image widget could not stage images', { err: String(err) });
      setDropError(t('msg.failed_to_load_images'));
    }
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOver(false);
    if (event.dataTransfer.files?.length) void handleFiles(Array.from(event.dataTransfer.files));
  };

  return (
    <DashboardWidgetShell
      id="image-reader"
      title={t('title.image_reader')}
      hideHeading
      bodyClassName="min-h-0"
    >
          <input
            ref={inputRef}
            type="file"
            accept={IMAGE_ACCEPT}
            multiple
            hidden
            onChange={(event) => {
              if (event.target.files?.length) void handleFiles(Array.from(event.target.files));
              event.target.value = '';
            }}
          />
      {current?.status === 'ready' && (current.entries.length > 0 || !!cloud) && (
        <button type="button" aria-label={t('action.upload')} onClick={() => inputRef.current?.click()}
          className="absolute end-2 top-2 z-10 grid h-8 w-8 place-items-center rounded-full bg-card/95 hover:text-highlight-foreground">
          <Upload size={16} />
        </button>
      )}
      {!current || current.status === 'loading' ? (
        <WidgetSkeleton variant="strip" columns={wide ? 2 : 1} />
      ) : current.status === 'error' ? (
        <WidgetErrorState compact onRetry={() => setRetryKey((key) => key + 1)} />
      ) : cloudEnabled && preview.loading ? (
        <WidgetSkeleton variant="strip" columns={wide ? 2 : 1} />
      ) : cloudEnabled && preview.offlineEmpty ? (
        <DashboardOfflineEmpty />
      ) : cloudEnabled && preview.error ? (
        <WidgetErrorState compact onRetry={preview.retry} />
      ) : cloud ? (
        <DashboardRemoteLink
          enabled={preview.online}
          href={`${readerHref}?image=${encodeURIComponent(dashboardShelfImageId(cloud.sha256))}`}
          label={`${cloud.title || t('title.image_reader')}, ${t('msg.online_only')}`}
          className="relative block h-full w-full overflow-hidden bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight-foreground"
        >
          <ShelfImageThumb
            key={cloud.sha256}
            sha256={cloud.sha256}
            alt={cloud.title}
            fill
            online={preview.online}
            renderPreview={(src, fallback, onMissing) => (
              <>
                <DashboardPreviewImage
                  id={`image-reader:${cloud.sha256}`}
                  src={src}
                  alt={cloud.title}
                  persist
                  preferSaved={preview.savedCue}
                  className="block h-full w-full object-cover"
                  fallback={fallback}
                  onMissing={onMissing}
                />
                <span className="absolute start-1 top-1 rounded-full bg-black/60 p-1 text-white">
                  <CloudDownload aria-hidden="true" className="h-3.5 w-3.5" />
                </span>
                {preview.savedCue && (
                  <span role="status" className="absolute inset-x-1 bottom-1 rounded bg-card/95 px-1 py-0.5 text-[10px] text-foreground">
                    {t('dashboard.saved_preview')}
                  </span>
                )}
              </>
            )}
            fallback={(failed) => (
              <span className="flex h-full flex-col items-center justify-center gap-1 px-2 text-center text-xs text-muted-foreground">
                <CloudDownload aria-hidden="true" className="h-5 w-5" />
                {(failed || !preview.online) && `${cloud.title || t('title.image_reader')} · ${t(preview.online ? 'msg.online_only' : 'dashboard.online_preview_requires_connection')}`}
              </span>
            )}
          />
        </DashboardRemoteLink>
      ) : current.entries.length === 0 ? (
        <div
          role="button"
          tabIndex={0}
          aria-label={t('msg.drop_images_here')}
          onDragOver={(event) => {
            event.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              inputRef.current?.click();
            }
          }}
          className={`flex h-full min-h-0 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed px-3 text-center motion-safe:transition-colors motion-safe:ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight-foreground ${
            dragOver ? 'border-primary bg-primary/5' : 'border-muted-foreground/30'
          }`}
        >

          <ImageIcon aria-hidden="true" className="h-7 w-7 text-muted-foreground/60" />
          <span className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
            {t('msg.drop_images_here')}
          </span>
          <span className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground">
            <Upload aria-hidden="true" className="h-3 w-3" />
            {t('action.upload')}
          </span>
          {dropError && (
            <span className="line-clamp-2 text-[10px] leading-snug text-destructive">{dropError}</span>
          )}
        </div>
      ) : (
        <WidgetCarousel
          items={current.entries}
          stateKey={`image-reader:${l2Code}`}
          ariaLabel={t('title.image_reader')}
          itemsPerPage={wide ? 2 : 1}
          className="bg-muted"
          renderPage={(pageItems) => {
            return (
              <div
                className={`grid h-full w-full gap-0.5 ${
                  pageItems.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {pageItems.map((entry) => {
                  const label = entry.title || entry.name || t('title.image_reader');
                  return (
                    <Link
                      key={entry.id}
                      href={`${readerHref}?image=${encodeURIComponent(entry.id)}`}
                      aria-label={label}
                      title={label}
                      onClick={(event) => {
                        event.preventDefault();
                        void openImage(entry);
                      }}
                      className="block h-full w-full overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight-foreground"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={entry.dataUrl}
                        alt={label}
                        className="h-full w-full object-cover"
                      />
                    </Link>
                  );
                })}
              </div>
            );
          }}
        />
      )}
    </DashboardWidgetShell>
  );
}
