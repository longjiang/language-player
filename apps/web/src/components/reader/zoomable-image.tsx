'use client';

import { usePdfZoomRaster } from '@/hooks/use-pdf-zoom-raster';
import type { RenderPdfZoomRaster } from '@/lib/pdf-zoom-raster';
import { pdfGlossBaseline, pdfUnderlineTop, PDF_OVERLAY_DEFAULTS, type PdfOverlayOffsets } from '@langplayer/shared';
import type { PdfGlossLabel } from '@/lib/pdf-page-words';

import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { readerPageDrag, readerPageFlick, readerSwipe, type ReaderPagePreview } from '@langplayer/shared';

import { fittedPdfPageRect, type PdfWordBounds } from '@/lib/pdf-page-words';

type Point = { x: number; y: number };
export type ResolveImageTap = (point: Point, page: PdfWordBounds) => (() => void) | undefined;
export type BeginImageSelection = (point: Point, page: PdfWordBounds) => {
  move: (point: Point) => void;
  finish: (point: Point) => void;
  cancel: () => void;
} | undefined;
const center = { x: 0, y: 0 };
function distance([a, b]: Point[]) {
  if (!a || !b) return 0;
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export interface ZoomableImageHandle {
  turn: (step: -1 | 1) => boolean;
}

export function ZoomableImage({ onRasterLoad, src, alt, onSwipe, pagePreview, resolveImageTap, selectedWord, selectedRange, savedWordBounds, savedGlosses, renderZoomRaster, pdfOverlayOffsets = PDF_OVERLAY_DEFAULTS, beginImageSelection, clearImageSelection, fitFrame = false, counter, counterShown = true, counterBottomInset = 0, ref }: {
  onRasterLoad?: (failed: boolean) => void;
  src: string;
  alt: string;
  onSwipe?: (direction: number) => void;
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
  fitFrame?: boolean;
  counter?: string;
  counterShown?: boolean;
  counterBottomInset?: number;
  ref?: Ref<ZoomableImageHandle>;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const lane = useRef<HTMLDivElement>(null);
  const slide = useRef({ offset: 0, vx: 0, lastX: 0, lastTime: 0, animation: null as Animation | null, committing: false });
  const pointers = useRef(new Map<number, Point>());
  const drag = useRef<{ start: Point; offset: Point } | null>(null);
  const pinch = useRef(0);
  const selectionDrag = useRef<ReturnType<BeginImageSelection>>(undefined);
  const moved = useRef(false);
  const clearSelectionRef = useRef(clearImageSelection);
  clearSelectionRef.current = clearImageSelection;
  const pendingTap = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hoveredAt = useRef<Point | null>(null);
  const [overWord, setOverWord] = useState(false);
  const [aspect, setAspect] = useState(1);
  useEffect(() => () => clearTimeout(pendingTap.current), []);
  const [view, setView] = useState({ scale: 1, offset: center });
  // The non-passive wheel handler must decide whether to consume the event
  // synchronously; read the latest committed scale without re-binding it.
  const viewScale = useRef(view.scale);
  viewScale.current = view.scale;

  const sharpSrc = usePdfZoomRaster(view.scale, renderZoomRaster);
  const usesContain = !!pagePreview || fitFrame;
  const bounded = useCallback((scale: number, offset: Point) => {
    const box = frame.current;
    const image = img.current;
    if (!box || !image) return { scale, offset };
    // PDF images fill the element, but object-contain can letterbox the actual page.
    const ratio = usesContain && image.naturalWidth && image.naturalHeight
      ? Math.min(image.clientWidth / image.naturalWidth, image.clientHeight / image.naturalHeight)
      : null;
    const width = ratio === null ? image.clientWidth : image.naturalWidth * ratio;
    const height = ratio === null ? image.clientHeight : image.naturalHeight * ratio;
    const x = Math.max(0, (width * scale - box.clientWidth) / 2);
    const y = Math.max(0, (height * scale - box.clientHeight) / 2);
    return { scale, offset: {
      x: Math.max(-x, Math.min(x, offset.x)),
      y: Math.max(-y, Math.min(y, offset.y)),
    } };
  }, [usesContain]);

  useEffect(() => {
    const box = frame.current!;
    const wheel = (event: WheelEvent) => {
      // Browsers report trackpad pinch as Ctrl+wheel, and two-finger pan
      // as ordinary wheel deltas. Only claim ordinary wheel while zoomed.
      if (!event.ctrlKey && viewScale.current <= 1) return;
      event.preventDefault();
      event.stopPropagation();
      if (slide.current.committing) return;
      clearTimeout(pendingTap.current);
      selectionDrag.current?.cancel();
      selectionDrag.current = undefined;
      clearSelectionRef.current?.();
      slide.current.animation?.cancel();
      slide.current.animation = null;
      slide.current.offset = 0;
      if (lane.current) lane.current.style.transform = '';
      if (event.ctrlKey) {
        // Preserve the existing pinch zoom behavior.
        setView(v => bounded(Math.max(1, Math.min(4, v.scale - event.deltaY * 0.01)), v.offset));
      } else {
        // Wheel deltas express the scrolling direction, so the source moves
        // in the opposite direction. Trackpads normally report pixel deltas;
        // support line/page units too, and reuse the pointer-drag bounds.
        const xUnit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? box.clientWidth : 1;
        const yUnit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? box.clientHeight : 1;
        const dx = event.deltaX * xUnit;
        const dy = event.deltaY * yUnit;
        setView(v => bounded(v.scale, { x: v.offset.x - dx, y: v.offset.y - dy }));
      }
    };
    box.addEventListener('wheel', wheel, { passive: false });
    return () => {
      box.removeEventListener('wheel', wheel);
    };
  }, [bounded]);
  useEffect(() => () => slide.current.animation?.cancel(), []);

  const drawSlide = (offset: number) => {
    slide.current.offset = offset;
    if (lane.current) lane.current.style.transform = offset ? `translate3d(${offset}px, 0, 0)` : '';
  };

  const settleSlide = (step: number) => {
    const el = lane.current;
    if (!el) return;
    const state = slide.current;
    if (state.committing || (!step && state.offset === 0)) return;
    state.committing = step !== 0;
    const destination = step ? -step * el.clientWidth : 0;
    state.animation?.cancel();
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 175;
    const animation = el.animate([
      { transform: `translate3d(${state.offset}px, 0, 0)` },
      { transform: `translate3d(${destination}px, 0, 0)` },
    ], { duration, easing: 'ease-out' });
    state.animation = animation;
    animation.onfinish = () => {
      if (state.animation !== animation) return;
      state.animation = null;
      state.committing = false;
      drawSlide(destination);
      if (step) onSwipe?.(step);
    };
  };

  useImperativeHandle(ref, () => ({
    turn(step) {
      if (!pagePreview || !lane.current || view.scale > 1 || pointers.current.size ||
          window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
          !(step === 1 ? pagePreview.after : pagePreview.before)) return false;
      if (!slide.current.animation) settleSlide(step);
      return true;
    },
  }));

  const imageRect = useCallback(() => {
    const target = img.current;
    return target?.complete ? fittedPdfPageRect(target.getBoundingClientRect(), target.naturalWidth, target.naturalHeight) : null;
  }, []);
  const resolveAt = useCallback((point: Point) => {
    const page = imageRect();
    return page ? resolveImageTap?.(point, page) : undefined;
  }, [imageRect, resolveImageTap]);

  const refreshHover = useCallback(() => {
    const point = hoveredAt.current;
    const hit = !!point && !pointers.current.size && !slide.current.animation && !!resolveAt(point);
    setOverWord(before => before === hit ? before : hit);
  }, [resolveAt]);

  // Zoom, panning, and asynchronously loaded word positions can change the hit
  // under a stationary pointer. Re-evaluate once the new transform is in place.
  useEffect(refreshHover, [refreshHover, view]);

  const down = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const state = slide.current;
    if (state.committing) { moved.current = true; clearTimeout(pendingTap.current); return; }
    state.animation?.cancel();
    state.animation = null;
    drawSlide(0);
    state.vx = 0;
    state.lastX = event.clientX;
    state.lastTime = event.timeStamp;
    const point = { x: event.clientX, y: event.clientY };
    const active = pointers.current;
    active.set(event.pointerId, point);
    if (active.size === 1) {
      clearImageSelection?.();
      const rect = event.pointerType !== 'touch' && beginImageSelection ? imageRect() : null;
      selectionDrag.current = rect ? beginImageSelection?.(point, rect) : undefined;
    } else {
      selectionDrag.current?.cancel();
      selectionDrag.current = undefined;
    }
    refreshHover();
    event.currentTarget.setPointerCapture(event.pointerId);
    moved.current = active.size > 1;
    if (moved.current) clearTimeout(pendingTap.current);
    drag.current = active.size === 1 ? { start: point, offset: view.offset } : null;
    if (active.size === 2) pinch.current = distance([...active.values()]) / view.scale;
  };

  const move = (event: React.PointerEvent<HTMLDivElement>) => {
    const active = pointers.current;
    if (event.pointerType === 'mouse') {
      hoveredAt.current = { x: event.clientX, y: event.clientY };
    }
    if (!active.has(event.pointerId)) {
      if (resolveImageTap) refreshHover();
      return;
    }
    active.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const d = drag.current;
    if (active.size === 2 && pinch.current > 0) {
      const scale = distance([...active.values()]) / pinch.current;
      setView(bounded(Math.min(4, Math.max(1, scale)), view.offset));
    } else if (d) {
      const dx = event.clientX - d.start.x;
      const dy = event.clientY - d.start.y;
      if (Math.hypot(dx, dy) > 6) {
        moved.current = true;
        clearTimeout(pendingTap.current);
      }
      if (selectionDrag.current) {
        if (moved.current) selectionDrag.current.move({ x: event.clientX, y: event.clientY });
        return;
      }
      if (view.scale > 1) {
        setView(bounded(view.scale, { x: d.offset.x + dx, y: d.offset.y + dy }));
      } else if (pagePreview && lane.current) {
        const state = slide.current;
        state.vx = (event.clientX - state.lastX) * 1000 / Math.max(1, event.timeStamp - state.lastTime);
        state.lastX = event.clientX;
        state.lastTime = event.timeStamp;
        drawSlide(readerPageDrag(dx, dy, lane.current.clientWidth, pagePreview));
      }
    }
  };

  const up = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.delete(event.pointerId);
    const d = drag.current;
    drag.current = null;
    const selection = selectionDrag.current;
    selectionDrag.current = undefined;
    if (selection && d && moved.current && event.type !== 'pointercancel') {
      selection.finish({ x: event.clientX, y: event.clientY });
      return;
    }
    selection?.cancel();
    if (!d || event.type === 'pointercancel') {
      if (event.type === 'pointercancel') clearTimeout(pendingTap.current);
      if (pagePreview) settleSlide(0);
      return;
    }
    const dx = event.clientX - d.start.x;
    const dy = event.clientY - d.start.y;
    if (pagePreview && lane.current && view.scale <= 1) {
      const state = slide.current;
      const vx = event.timeStamp - state.lastTime <= 85 ? state.vx : 0;
      const step = readerPageFlick(dx, dy, vx, lane.current.clientWidth, pagePreview);
      if (step) moved.current = true;
      settleSlide(step);
      return;
    }
    const step = readerSwipe(dx, dy, view.scale);
    if (step && onSwipe) {
      moved.current = true;
      onSwipe(step);
    }
  };

  return (
    <div
      ref={frame}
      className="flex h-full w-full touch-none items-center justify-center overflow-hidden [container-type:size]"
      onPointerDown={down}
      onPointerMove={move}
      onPointerLeave={() => {
        hoveredAt.current = null;
        refreshHover();
      }}
      onPointerUp={up}
      onPointerCancel={up}
      onClick={event => {
        if (moved.current || slide.current.committing) { event.stopPropagation(); return; }
        if (onSwipe && event.detail < 2) {
          if (!event.detail) return;
          const tap = resolveAt({ x: event.clientX, y: event.clientY });
          if (tap) {
            event.stopPropagation();
            clearTimeout(pendingTap.current);
            // Allow a second click to remain the existing zoom gesture.
            pendingTap.current = setTimeout(tap, 300);
          }
          refreshHover();
          return;
        }
        clearTimeout(pendingTap.current);
        if (!onSwipe || resolveImageTap) event.stopPropagation();
        setView({ scale: view.scale > 1 ? 1 : 2, offset: center });
      }}
    >
      <div ref={lane} className="relative flex size-full items-center justify-center">
        {pagePreview && <>
          <PageNeighbor src={pagePreview.before} before />
          <PageNeighbor src={pagePreview.after} />
        </>}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          ref={img}
          src={src}
          alt={alt}
          draggable={false}
          onError={onRasterLoad ? () => onRasterLoad(true) : undefined}
          onLoad={event => {
            onRasterLoad?.(false);
            refreshHover();
            const image = event.currentTarget;
            if (image.naturalHeight > 0 && (fitFrame || selectedWord || resolveImageTap)) setAspect(image.naturalWidth / image.naturalHeight);
          }}
          className={`${usesContain ? 'size-full object-contain' : 'max-h-full max-w-full'} select-none ${overWord ? 'cursor-pointer' : view.scale > 1 ? 'cursor-move' : 'cursor-zoom-in'}`}
          style={{ transform: `translate(${view.offset.x}px, ${view.offset.y}px) scale(${view.scale})` }}
        />
        {sharpSrc && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={sharpSrc} alt="" aria-hidden="true" draggable={false} data-pdf-sharp-raster
            className="pointer-events-none absolute inset-0 size-full select-none object-contain"
            style={{ transform: `translate(${view.offset.x}px, ${view.offset.y}px) scale(${view.scale})` }} />
        )}
        {counter && (
          <span aria-hidden={!counterShown} className={`pointer-events-none absolute z-10 rounded-md bg-background/30 px-2 py-1 text-xs text-foreground tabular-nums transition-opacity duration-300 motion-reduce:transition-none ${counterShown ? 'opacity-100' : 'opacity-0'}`}
            style={{
              right: `max(8px, calc((100cqw - 100cqh * ${aspect}) / 2 + 8px))`,
              bottom: `max(8px, calc((100cqh - 100cqw / ${aspect}) / 2 + 8px), env(safe-area-inset-bottom), ${counterBottomInset + 8}px)`,
            }}>
            {counter}
          </span>
        )}
        {(selectedWord || selectedRange?.length) ? (
          <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full"
            viewBox={'0 0 ' + aspect + ' 1'} preserveAspectRatio="xMidYMid meet"
            style={{ transform: 'translate(' + view.offset.x + 'px, ' + view.offset.y + 'px) scale(' + view.scale + ')' }}>
            {(selectedRange ?? (selectedWord ? [selectedWord] : [])).map((b, i) => (
              <rect key={i} x={b.x * aspect} y={b.y} width={b.width * aspect} height={b.height} className="fill-primary/30" />
            ))}
          </svg>
        ) : null}
        {savedWordBounds?.length ? (
          <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full"
            viewBox={'0 0 ' + aspect + ' 1'} preserveAspectRatio="xMidYMid meet"
            style={{ transform: `translate(${view.offset.x}px, ${view.offset.y}px) scale(${view.scale})` }}>
            {savedGlosses?.map(({ bounds: b, text }, i) => {
              const size = b.height * 0.56;
              const inset = Math.min(aspect / 2, size * (text.length * 0.28 + 0.5));
              const x = Math.max(inset, Math.min(aspect - inset, (b.x + b.width / 2) * aspect));
              const baseline = pdfGlossBaseline(b.y, b.height, pdfOverlayOffsets.gloss);
              if (baseline <= size) return null;
              return <text key={'gloss-' + i} data-pdf-quick-gloss="" x={x} y={baseline}
                fontSize={size} fontWeight={700} textAnchor="middle" fillOpacity={0.45} className="fill-primary">{text}</text>;
            })}
            {savedWordBounds.map((b, i) => {
              const height = b.height * 0.15;
              return <rect key={'saved-' + i} data-pdf-saved-mark=""
                x={(b.x + b.width * 0.04) * aspect} width={b.width * 0.92 * aspect}
                y={pdfUnderlineTop(b.y, b.height, pdfOverlayOffsets.underline)} height={height}
                rx={height / 2} fillOpacity={0.45} className="fill-primary" />;
            })}
          </svg>
        ) : null}
      </div>
    </div>
  );
}

function PageNeighbor({ src, before = false }: { src?: string; before?: boolean }) {
  if (!src) return null;
  return (
    <div aria-hidden="true" className={`pointer-events-none absolute inset-y-0 flex w-full items-center justify-center ${before ? 'right-full' : 'left-full'}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" draggable={false} className="size-full select-none object-contain" />
    </div>
  );
}
