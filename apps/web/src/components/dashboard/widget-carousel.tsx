'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { cn } from '@/lib/utils';

/**
 * In-memory page positions keyed by `${l2}:${widgetId}`. A dashboard is
 * unmounted when an item is opened and remounted on return, so the widget's
 * own state alone would reset to page one. The map keeps the page the learner
 * left, while effects clamp it if the returned content is shorter.
 */
const rememberedPages = new Map<string, number>();

/** Test helper: clear remembered carousel positions. */
export function resetDashboardCarouselMemory(): void {
  rememberedPages.clear();
}

interface WidgetCarouselProps<T> {
  items: readonly T[];
  /** Stable key including the widget id and active L2. */
  stateKey: string;
  /** Widget title, used in control labels and the carousel's accessible name. */
  ariaLabel: string;
  /** Measure this minimum item width to compose pages from what fits. */
  minItemWidth?: number;
  /** Cap the fitted page size. */
  maxItemsPerPage?: number;
  /** Use an exact page size (e.g. Explore's four thumbnails, Books' three covers). */
  itemsPerPage?: number;
  /** Gap between items inside one page. */
  gap?: number;
  renderPage: (items: readonly T[], pageIndex: number) => ReactNode;
  className?: string;
  testId?: string;
}

const SWIPE_THRESHOLD = 44;
const WHEEL_THRESHOLD = 48;

function clampPage(page: number, totalPages: number): number {
  return Math.max(0, Math.min(page, Math.max(0, totalPages - 1)));
}

/**
 * SPEC-146 carousel: finite pages, no looping, hover/keyboard/touch controls,
 * RTL mirroring, clamped page state and no autoplay. Paging is immediate
 * (also satisfying reduced-motion preferences).
 */
export function WidgetCarousel<T>({
  items,
  stateKey,
  ariaLabel,
  minItemWidth,
  maxItemsPerPage,
  itemsPerPage,
  gap = 8,
  renderPage,
  className,
  testId,
}: WidgetCarouselProps<T>) {
  const t = useT();
  const { l1 } = useLanguage();
  const rtl = l1.direction === 'rtl';
  const viewportId = useId();
  const viewportRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [pageIndex, setPageIndex] = useState(() => rememberedPages.get(stateKey) ?? 0);
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickRef = useRef(false);
  const wheelAccum = useRef(0);
  const wheelReset = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => setWidth(el.getBoundingClientRect().width);
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(update);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  const perPage = useMemo(() => {
    if (itemsPerPage != null) return Math.max(1, itemsPerPage);
    if (minItemWidth && width > 0) {
      const fitted = Math.floor((width + gap) / (minItemWidth + gap));
      return Math.max(1, Math.min(maxItemsPerPage ?? items.length, fitted || 1));
    }
    return Math.max(1, maxItemsPerPage ?? 1);
  }, [gap, items.length, itemsPerPage, maxItemsPerPage, minItemWidth, width]);

  const totalPages = Math.max(1, Math.ceil(items.length / perPage));
  const safePage = clampPage(pageIndex, totalPages);
  const pages = useMemo(() => {
    const out: T[][] = [];
    for (let index = 0; index < items.length; index += perPage) {
      out.push(items.slice(index, index + perPage));
    }
    return out.length > 0 ? out : [[]];
  }, [items, perPage]);

  // Language changes start at page one; content shrinkage clamps the page.
  useEffect(() => {
    setPageIndex(clampPage(rememberedPages.get(stateKey) ?? 0, totalPages));
  }, [stateKey, totalPages]);

  useEffect(() => {
    rememberedPages.set(stateKey, safePage);
    if (wheelReset.current) {
      clearTimeout(wheelReset.current);
      wheelReset.current = null;
    }
    wheelAccum.current = 0;
  }, [stateKey, safePage]);

  useEffect(
    () => () => {
      if (wheelReset.current) clearTimeout(wheelReset.current);
    },
    [],
  );

  const goTo = useCallback(
    (next: number) => {
      setPageIndex(clampPage(next, totalPages));
    },
    [totalPages],
  );

  const step = useCallback(
    (delta: number) => {
      setPageIndex((current) => clampPage(current + delta, totalPages));
    },
    [totalPages],
  );

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    pointerRef.current = { x: event.clientX, y: event.clientY };
    suppressClickRef.current = false;
  }, []);

  const onPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const start = pointerRef.current;
      pointerRef.current = null;
      if (!start) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (
        Math.abs(dx) >= SWIPE_THRESHOLD &&
        Math.abs(dx) > Math.abs(dy) &&
        totalPages > 1
      ) {
        suppressClickRef.current = true;
        // In RTL the next page sits to the left; swiping right reveals it.
        const next = rtl ? dx > 0 : dx < 0;
        step(next ? 1 : -1);
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
    },
    [rtl, step, totalPages],
  );

  const onPointerCancel = useCallback(() => {
    pointerRef.current = null;
  }, []);

  const onClickCapture = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    if (!suppressClickRef.current) return;
    suppressClickRef.current = false;
    event.preventDefault();
    event.stopPropagation();
  }, []);

  const onWheel = useCallback(
    (event: ReactWheelEvent<HTMLDivElement>) => {
      if (totalPages <= 1) return;
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      wheelAccum.current += event.deltaX;
      if (wheelReset.current) clearTimeout(wheelReset.current);
      wheelReset.current = setTimeout(() => {
        wheelAccum.current = 0;
        wheelReset.current = null;
      }, 180);
      if (Math.abs(wheelAccum.current) < WHEEL_THRESHOLD) return;
      // Horizontal scroll right advances in LTR, left advances in RTL.
      const next = rtl ? wheelAccum.current < 0 : wheelAccum.current > 0;
      wheelAccum.current = 0;
      step(next ? 1 : -1);
    },
    [rtl, step, totalPages],
  );

  if (items.length === 0) return null;

  const controlBase =
    'absolute top-1/2 z-20 flex h-[22px] w-[22px] -translate-y-1/2 items-center justify-center rounded-full border border-border bg-background/90 text-foreground shadow-md backdrop-blur-sm motion-safe:transition-opacity motion-safe:duration-150 motion-safe:ease-out hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight-foreground disabled:cursor-not-allowed disabled:text-muted-foreground disabled:hover:bg-background/90 after:absolute after:-inset-3 after:content-[""]';
  const controlVisibility =
    'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:pointer-events-none [@media(hover:none)]:group-hover:opacity-0 [@media(hover:none)]:focus-visible:opacity-100';

  return (
    <div
      className={cn('relative flex min-h-0 flex-1 flex-col', className)}
      data-testid={testId}
      role="group"
      aria-roledescription="carousel"
      aria-label={ariaLabel}
    >
      <div
        id={viewportId}
        ref={viewportRef}
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
        style={{ touchAction: 'pan-y' }}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onClickCapture={onClickCapture}
        onWheel={onWheel}
      >
        {renderPage(pages[safePage] ?? [], safePage)}
      </div>

      {totalPages > 1 && (
        <>
          <button
            type="button"
            aria-label={t('dashboard.carousel_previous', { title: ariaLabel })}
            aria-controls={viewportId}
            disabled={safePage === 0}
            onClick={() => goTo(safePage - 1)}
            className={cn(controlBase, controlVisibility, 'start-1')}
          >
            <ChevronLeft aria-hidden="true" className="h-2.5 w-2.5 rtl:rotate-180" />
          </button>
          <button
            type="button"
            aria-label={t('dashboard.carousel_next', { title: ariaLabel })}
            aria-controls={viewportId}
            disabled={safePage === totalPages - 1}
            onClick={() => goTo(safePage + 1)}
            className={cn(controlBase, controlVisibility, 'end-1')}
          >
            <ChevronRight aria-hidden="true" className="h-2.5 w-2.5 rtl:rotate-180" />
          </button>
          <div aria-hidden="true" className="hidden h-4 items-center justify-center gap-1 text-[10px] tabular-nums text-muted-foreground [@media(hover:none)]:flex">
            {totalPages <= 5 ? pages.map((_, i) => (
              <span key={i} className={i === safePage ? 'h-1.5 w-3 rounded-full bg-primary' : 'h-1.5 w-1.5 rounded-full bg-muted-foreground/50'} />
            )) : <bdi>{safePage + 1} / {totalPages}</bdi>}
          </div>
          <p className="sr-only" role="status" aria-live="polite">
            {t('dashboard.carousel_status', {
              current: safePage + 1,
              total: totalPages,
            })}
          </p>
        </>
      )}
    </div>
  );
}
