'use client';

import type { RenderPdfZoomRaster } from '@/lib/pdf-zoom-raster';
import { type PdfOverlayOffsets } from '@langplayer/shared';
import type { PdfGlossLabel } from '@/lib/pdf-page-words';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReaderPagePreview } from '@langplayer/shared';
import { AlignLeft, ChevronLeft, ChevronRight, File, ImageIcon, List } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useT } from '@/hooks/use-t';
import type { PdfWordBounds } from '@/lib/pdf-page-words';
import { ZoomableImage, type BeginImageSelection, type ResolveImageTap, type ZoomableImageHandle } from './zoomable-image';

export function ViewSwitch({ original, pdf, toggle, chromeInset, chromeVisible, overlayShown, revealOverlay }: {
  original: boolean; pdf?: boolean; toggle: () => void; chromeInset: number; chromeVisible: boolean; overlayShown: boolean; revealOverlay: () => void;
}) {
  const t = useT();
  const label = t(original ? 'action.show_text' : pdf ? 'action.show_page' : 'action.show_image');
  const Icon = original ? AlignLeft : pdf ? File : ImageIcon;
  return (
    <Button variant="outline" size="sm" onClick={toggle} onFocus={revealOverlay} aria-label={label}
      className={`absolute top-[10.5px] z-40 transition-[transform,opacity] duration-300 motion-reduce:transition-none ${original ? 'border-input/30 bg-background/30 text-foreground hover:bg-accent/30 hover:text-foreground' : ''} ${overlayShown ? 'opacity-100' : 'pointer-events-none opacity-0 focus-visible:pointer-events-auto focus-visible:opacity-100'}`} style={{ left: chromeInset, transform: chromeVisible ? 'translateY(57px)' : undefined, maxWidth: "calc(100% - " + (chromeInset * 2 + 96) + "px)" }}>
      <Icon className="h-3.5 w-3.5" />
      <span className="min-w-0 whitespace-normal text-start leading-tight">{label}</span>
    </Button>
  );
}

interface OriginalProps {
  onRasterLoad?: (failed: boolean) => void;
  src: string | null;
  alt: string;
  page: number;
  total: number;
  select: (page: number) => void;
  chrome: boolean;
  overlayShown: boolean;
  failed?: boolean;
  carousel?: React.ReactNode;
  contents?: () => void;
  keyboardPaging?: boolean;
  pagePreview?: ReaderPagePreview;
  resolveImageTap?: ResolveImageTap;
  selectedWord?: PdfWordBounds;
  selectedRange?: readonly PdfWordBounds[];
  savedWordBounds?: readonly PdfWordBounds[];
  pdfOverlayOffsets?: PdfOverlayOffsets;
  renderZoomRaster?: RenderPdfZoomRaster;
  savedGlosses?: readonly PdfGlossLabel[];
  beginImageSelection?: BeginImageSelection;
  clearImageSelection?: () => void;
}

export function OriginalView({
  onRasterLoad, src, alt, page, total, select, chrome, overlayShown, failed, carousel, contents,
  keyboardPaging = false, pagePreview, resolveImageTap, selectedWord, selectedRange, savedWordBounds, savedGlosses, renderZoomRaster, pdfOverlayOffsets, beginImageSelection, clearImageSelection,
}: OriginalProps) {
  const t = useT();
  const zoomable = useRef<ZoomableImageHandle>(null);
  const bottomBar = useRef<HTMLDivElement>(null);
  const [bottomBarHeight, setBottomBarHeight] = useState(0);
  useLayoutEffect(() => {
    const bar = bottomBar.current;
    if (!chrome || !bar) return;
    const measure = () => setBottomBarHeight(bar.offsetHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [chrome]);
  const go = useCallback((next: number, animate = false) => {
    if (!Number.isInteger(next) || next < 1 || next > total || next === page) return false;
    const step = next - page;
    if (animate && (step === -1 || step === 1) && zoomable.current?.turn(step)) return true;
    select(next);
    return true;
  }, [page, total, select]);

  // PDF Page View opts in; the image reader and PDF Text View stay unchanged.
  useEffect(() => {
    if (!keyboardPaging) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (
        target.isContentEditable || target.closest(
          'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"], [role="combobox"], [role="slider"], [role="tablist"]',
        )
      )) return;
      if (go(page + (event.key === 'ArrowLeft' ? -1 : 1), true)) event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, keyboardPaging, page]);

  const swipe = (step: number) => go(page + step);
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1">
        {failed ? <p className="text-center text-destructive">{t('error.something_went_wrong')}</p>
          : src ? <ZoomableImage onRasterLoad={onRasterLoad} ref={zoomable} key={pagePreview || renderZoomRaster ? page : src} src={src} alt={alt} onSwipe={swipe} pagePreview={pagePreview} resolveImageTap={resolveImageTap} selectedWord={selectedWord}
              selectedRange={selectedRange} renderZoomRaster={renderZoomRaster} savedWordBounds={savedWordBounds} savedGlosses={savedGlosses} pdfOverlayOffsets={pdfOverlayOffsets} beginImageSelection={beginImageSelection} clearImageSelection={clearImageSelection}
              fitFrame counterShown={overlayShown || chrome} counter={`${page} / ${total}`}
              counterBottomInset={chrome ? bottomBarHeight : 0} />
            : <div role="status" className="grid h-full place-items-center px-4 text-center text-sm text-muted-foreground">
                {t('msg.loading')}
              </div>}
      </div>
      {chrome ? (
        <div ref={bottomBar} className="absolute inset-x-0 bottom-0 z-20 bg-background/95">
          {carousel}
          <div className="flex items-center justify-center gap-2 border-t border-border py-2 text-xs text-muted-foreground md:gap-4">
            <button className="p-1 disabled:opacity-30" aria-label={t('action.previous')} disabled={page <= 1} onClick={() => go(page - 1, true)}>
              <ChevronLeft size={16} />
            </button>
            <form key={page} onSubmit={event => {
              event.preventDefault();
              const field = event.currentTarget.elements.namedItem('page') as HTMLInputElement;
              go(Number(field.value));
              field.value = String(page);
              field.blur();
            }}>
              <input name="page" inputMode="numeric" aria-label={t('action.go_to_page')}
                className="w-10 bg-transparent text-right" defaultValue={page}
                onFocus={event => event.target.select()} onBlur={event => { event.target.value = String(page); }} />
              {' / '}{total}
            </form>
            <button className="p-1 disabled:opacity-30" aria-label={t('action.next')} disabled={page >= total} onClick={() => go(page + 1, true)}>
              <ChevronRight size={16} />
            </button>
            {contents && <button className="flex items-center gap-1 p-1" aria-label={t('action.contents')} onClick={contents}>
              <List size={16} /><span className="hidden md:inline">{t('action.contents')}</span>
            </button>}
          </div>
        </div>
      ) : null}
    </div>
  );
}
