"use client";

import { useLayoutEffect, useRef } from 'react';
import { CloudDownload, Loader2 } from 'lucide-react';
import { ShelfImageThumb } from './shelf-image-thumb';

export const IMAGE_THUMBNAIL_BAND_HEIGHT = 112;

export interface ImageThumbnail {
  key: string;
  title: string;
  src?: string;
  sha256?: string;
  loading?: boolean;
}

export function ImageThumbnailBand({ images, selectedIndex, onSelect, label }: {
  images: ImageThumbnail[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  label: string;
}) {
  const railRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const rail = railRef.current;
    const tile = rail?.querySelector('[aria-current="page"]');
    if (!rail || !tile) return;
    const frame = rail.getBoundingClientRect();
    const item = tile.getBoundingClientRect();
    rail.scrollLeft += item.left + item.width / 2 - frame.left - frame.width / 2;
  }, [selectedIndex, images.length]);

  return (
    <div ref={railRef} role="group" aria-label={label} data-testid="image-thumbnail-band"
      className="flex shrink-0 items-center gap-2 overflow-x-auto border-t border-border bg-background px-4 py-2"
      style={{ height: IMAGE_THUMBNAIL_BAND_HEIGHT }} onClick={event => event.stopPropagation()}>
      {images.map((image, index) => {
        const active = selectedIndex === index;
        const fallback = (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground">
            <CloudDownload className="h-4 w-4" /><span className="text-xs">{index + 1}</span>
          </div>
        );
        return (
          <button key={image.key} type="button" onClick={() => onSelect(index)}
            aria-label={`${index + 1}. ${image.title}`} aria-current={active ? 'page' : undefined}
            className={`relative h-24 w-[72px] shrink-0 overflow-hidden rounded-lg border-2 bg-muted/20 transition-colors ${active ? 'border-primary' : 'border-border hover:border-muted-foreground/50'}`}>
            {image.src
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={image.src} alt="" loading="lazy" className="h-full w-full object-contain" />
              : image.sha256 ? <ShelfImageThumb sha256={image.sha256} alt="" fill contain fallback={() => fallback} /> : fallback}
            {active && <div className="pointer-events-none absolute inset-0 ring-2 ring-inset ring-primary" />}
            {image.loading && <div className="absolute inset-0 flex items-center justify-center bg-background/40"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>}
          </button>
        );
      })}
    </div>
  );
}
