'use client';

import { useEffect, useRef, useState, type DragEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ImageIcon, Upload } from 'lucide-react';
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
import { logwarn } from '@/lib/logger';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetSkeleton } from './widget-state';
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

  useEffect(() => {
    let cancelled = false;
    setState((prev) =>
      prev?.l2 === l2Code && prev.status === 'ready'
        ? prev
        : { l2: l2Code, status: 'loading', entries: [] },
    );
    loadImageGallery(l2Code)
      .then((gallery) => {
        if (cancelled) return;
        const entries = (gallery?.entries ?? [])
          .filter((entry) => !!entry.dataUrl)
          .sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0));
        setState({ l2: l2Code, status: 'ready', entries });
      })
      .catch(() => {
        if (!cancelled) setState({ l2: l2Code, status: 'error', entries: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [l2Code, refreshToken, retryKey]);

  const current = state?.l2 === l2Code ? state : null;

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
      {current?.status === 'ready' && current.entries.length > 0 && (
        <button type="button" aria-label={t('action.upload')} onClick={() => inputRef.current?.click()}
          className="absolute end-2 top-2 z-10 grid h-8 w-8 place-items-center rounded-full bg-card/95 hover:text-primary">
          <Upload size={16} />
        </button>
      )}
      {!current || current.status === 'loading' ? (
        <WidgetSkeleton variant="strip" columns={wide ? 2 : 1} />
      ) : current.status === 'error' ? (
        <WidgetErrorState compact onRetry={() => setRetryKey((key) => key + 1)} />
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
          className={`flex h-full min-h-0 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed px-3 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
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
                      className="block h-full w-full overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
