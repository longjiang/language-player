'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { shelfFileUrl } from '@/lib/shelf-sync';
import { log } from '@/lib/logger';

/**
 * The picture of an online-only shelf image, shown without downloading it into
 * the library (SPEC-090 § Online-only images).
 *
 * It asks the server for a short-lived signed URL and lets the browser load it
 * as a plain `<img>`; nothing is stored, so the item stays online-only and its
 * "make available offline" state is unaffected. The URL is requested only once
 * the thumbnail scrolls into view, so a shelf of fifty images does not fetch
 * fifty pictures at once.
 *
 * `overlay` is drawn only while the picture is showing (the corner marker).
 * `fallback(failed)` is drawn when there is no picture: `failed` is false while
 * it is still loading and true when it cannot be loaded (offline, expired URL),
 * which is when the card has to say what it is in words.
 */
export function ShelfImageThumb({
  sha256,
  alt,
  overlay,
  fallback,
  fill = false,
  contain = false,
  onAspectRatio,
  online = true,
  renderPreview,
}: {
  sha256: string;
  alt: string;
  overlay?: ReactNode;
  fill?: boolean;
  contain?: boolean;
  onAspectRatio?: (ratio: number) => void;
  online?: boolean;
  /** Dashboard-only opt-in: delegate saved image rendering without changing the library. */
  renderPreview?: (src: string | null, fallback: ReactNode, onMissing: () => void) => ReactNode;
  fallback: (failed: boolean) => ReactNode;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: '200px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || !online) return;
    setFailed(false);
    let cancelled = false;
    shelfFileUrl(sha256, 'image').then(
      (url) => { if (!cancelled) setSrc(url); },
      (err) => {
        log('[LP Web] Shelf: thumbnail url failed', { sha256: sha256.slice(0, 12), err: String(err) });
        if (!cancelled) setFailed(true);
      },
    );
    return () => { cancelled = true; };
  }, [visible, sha256, online]);

  return (
    <div ref={hostRef} className={fill ? 'h-full w-full' : undefined}>
      {renderPreview ? renderPreview(online && !failed ? src : null, fallback(failed), () => setFailed(true)) : src && !failed ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={alt}
            className={fill ? `block h-full w-full ${contain ? 'object-contain' : 'object-cover'}` : 'block h-auto w-full'}
            onLoad={(event) => {
              const { naturalWidth, naturalHeight } = event.currentTarget;
              if (naturalWidth > 0 && naturalHeight > 0) onAspectRatio?.(naturalWidth / naturalHeight);
            }}
            onError={() => {
              log('[LP Web] Shelf: thumbnail failed to load', { sha256: sha256.slice(0, 12) });
              setFailed(true);
            }}
          />
          {overlay}
        </>
      ) : fallback(failed)}
    </div>
  );
}
