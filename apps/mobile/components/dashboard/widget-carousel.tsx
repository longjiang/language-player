import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '@/contexts/LanguageContext';
import {
  View, Text, ScrollView, type NativeSyntheticEvent, type NativeScrollEvent,
} from 'react-native';

/**
 * Mobile port of the SPEC-146 widget carousel.
 *
 * A horizontally paged ScrollView composes pages from the items that fit the
 * fixed body at the current width. Paging is finite (no looping), does not
 * auto-advance and is touch-swipeable. The footer supports accessible increment and decrement actions.
 *
 * In-memory page positions keyed by `${l2}:${widgetId}` survive unmounting the
 * dashboard to open an item and coming back, and are clamped when the returned
 * content is shorter. A language change starts at page one.
 */
const rememberedPages = new Map<string, number>();

/** Test helper: clear remembered carousel positions and page-size measurements. */
export function resetDashboardCarouselMemory(): void {
  rememberedPages.clear();
}

export interface DashboardCarouselHandle {
  /** Switch to a logical page (0-based, clamped). */
  setPage: (page: number) => void;
  triggerNext: () => void;
  triggerPrevious: () => void;
}

interface WidgetCarouselProps<T> {
  items: readonly T[];
  /** Stable key including the widget id and active L2. */
  stateKey: string;
  /** Widget title, used in control labels and the carousel's accessible name. */
  ariaLabel: string;
  /** Fixed items per page (web's itemsPerPage/fitted page size resolved for a fixed card). */
  itemsPerPage: number;
  /** Gap between items inside a page (not used by the page renderer directly). */
  renderPage: (items: readonly T[], pageIndex: number) => React.ReactNode;
  /** Optional measurement: the number of rows that fit (for Channels' 2×2). */
  testID?: string;
  /** Where the controls overlay the body vertically. */
  controlTopClassName?: string;
  /** Explicit arrow renderer for the page items. */
  onPageChange?: (page: number) => void;
  /** Disable the pagination indicator for custom controls. */
  renderControls?: boolean;
}

export function WidgetCarousel<T>({
  items,
  stateKey,
  ariaLabel,
  itemsPerPage,
  renderPage,
  testID,
  onPageChange,
  renderControls = true,
}: WidgetCarouselProps<T>) {
  const scrollRef = useRef<ScrollView>(null);
  const { l1Lang } = useLanguage();
  // Keep page zero at native offset zero, even when cached previews expand
  // into a much longer feed. Mirror the swipe axis and unmirror each page
  // so text and thumbnails stay readable and Yoga orders items by L1.
  const mirror = [{ scaleX: l1Lang.direction === 'rtl' ? -1 : 1 }];
  const perPage = Math.max(1, Math.floor(itemsPerPage));
  const totalPages = Math.max(1, Math.ceil(items.length / perPage));
  const [pageIndex, setPageIndex] = useState(() =>
    Math.min(rememberedPages.get(stateKey) ?? 0, Math.max(0, totalPages - 1)),
  );
  const pageIndexRef = useRef(pageIndex);
  pageIndexRef.current = pageIndex;

  const safePage = Math.max(0, Math.min(pageIndex, totalPages - 1));

  // Language changes start at page one; content shrinkage clamps the page.
  useEffect(() => {
    const next = Math.max(0, Math.min(rememberedPages.get(stateKey) ?? 0, totalPages - 1));
    setPageIndex(next);
  }, [stateKey, totalPages]);

  useEffect(() => {
    rememberedPages.set(stateKey, safePage);
    onPageChange?.(safePage);
  }, [stateKey, safePage]); // eslint-disable-line react-hooks/exhaustive-deps

  const step = useCallback(
    (delta: number) => {
      const next = Math.max(0, Math.min(pageIndexRef.current + delta, totalPages - 1));
      setPageIndex(next);
    },
    [totalPages],
  );

  // Keep the native scroll offset aligned when the page changes programmatically
  // (arrow buttons/page index clamp). A swipe updates `pageIndex` via onMomentum.
  const [width, setWidth] = useState(0);
  const pages = useMemo(() => {
    const out: T[][] = [];
    for (let index = 0; index < items.length; index += perPage) {
      out.push(items.slice(index, index + perPage));
    }
    return out.length > 0 ? out : [[]];
  }, [items, perPage]);

  useEffect(() => {
    if (width <= 0) return;
    scrollRef.current?.scrollTo({ x: safePage * width, animated: false });
  }, [safePage, width]);

  if (items.length === 0) return null;

  const onMomentum = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (width <= 0) return;
    const offset = event.nativeEvent.contentOffset.x;
    const next = Math.round(offset / width);
    if (next !== pageIndexRef.current && next >= 0 && next < totalPages) {
      pageIndexRef.current = next;
      setPageIndex(next);
    }
  };

  return (
    <View
      className="relative flex-1 flex-col"
      testID={testID}
      style={{ minHeight: 0 }}
    >
      <ScrollView
        ref={scrollRef}
        horizontal
        style={{ direction: 'ltr', transform: mirror }}
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onLayout={(event) => {
          const w = event.nativeEvent.layout.width;
          setWidth(w);
        }}
        onMomentumScrollEnd={onMomentum}
        scrollEnabled={totalPages > 1}
        className="flex-1"
        contentContainerStyle={{ flexGrow: 1 }}
      >
        {pages.map((pageItems, index) => {
          // Only the current page and its immediate neighbours are mounted.
          // Web's carousel renders just the current page; mounting every page
          // up front here (the Live TV/Channels lineups run to dozens of pages)
          // preloads hundreds of off-screen logos/thumbnails and inflates the
          // native view + accessibility tree. Page placeholders keep the
          // ScrollView's full paging width, so native swipe paging still works
          // and the neighbour is ready the moment a drag starts.
          const near = Math.abs(index - safePage) <= 1;
          return (
            <View
              key={index}
              style={{
                direction: l1Lang.direction,
                transform: mirror,
                width: width > 0 ? width : undefined,
                flex: width > 0 ? undefined : 1,
              }}
            >
              {near ? renderPage(pageItems, index) : null}
            </View>
          );
        })}
      </ScrollView>

      {renderControls && totalPages > 1 && (
        <View accessible accessibilityRole="adjustable"
          accessibilityLabel={ariaLabel}
          accessibilityValue={{ min: 1, max: totalPages, now: safePage + 1 }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={({ nativeEvent }) => step(nativeEvent.actionName === 'increment' ? 1 : -1)}
          className="h-4 flex-row items-center justify-center gap-1">
          {totalPages <= 5 ? pages.map((_, i) => (
            <View key={i} className={i === safePage ? 'h-1.5 w-3 rounded-full bg-primary' : 'h-1.5 w-1.5 rounded-full bg-muted-foreground/50'} />
          )) : (
            <Text className="text-[10px] tabular-nums text-muted-foreground">{safePage + 1} / {totalPages}</Text>
          )}
        </View>
      )}
    </View>
  );
}

/** External page control (for grid reading order/tab focus): clamp helper. */
export function clampPage(page: number, totalPages: number): number {
  return Math.max(0, Math.min(page, Math.max(0, totalPages - 1)));
}
