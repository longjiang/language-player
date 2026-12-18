import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, Pressable, ScrollView, type NativeSyntheticEvent, type NativeScrollEvent,
} from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import { ICON_MUTED, ICON_PRIMARY } from '@/lib/theme-colors';

/**
 * Mobile port of the SPEC-146 widget carousel.
 *
 * A horizontally paged ScrollView composes pages from the items that fit the
 * fixed body at the current width. Paging is finite (no looping), does not
 * auto-advance and is touch-swipeable. The side controls stay visible on touch
 * devices whenever there is more than one page; the previous control is
 * disabled on the first page and the next on the last. RTL mirrors both the
 * arrow icons and the swipe direction (labels always mean Previous/Next).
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
  /** When true the controls are hidden (e.g. a widget showing one page). */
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
  const t = useT();
  const { l1Lang } = useLanguage();
  const rtl = l1Lang.direction === 'rtl';
  const scrollRef = useRef<ScrollView>(null);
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

  const goTo = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(next, totalPages - 1));
      setPageIndex(clamped);
    },
    [totalPages],
  );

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
  const pendingOffset = useRef<number | null>(null);
  const pages = useMemo(() => {
    const out: T[][] = [];
    for (let index = 0; index < items.length; index += perPage) {
      out.push(items.slice(index, index + perPage));
    }
    return out.length > 0 ? out : [[]];
  }, [items, perPage]);

  useEffect(() => {
    if (width <= 0) return;
    const target = pendingOffset.current ?? safePage * width;
    pendingOffset.current = null;
    if (target >= 0) {
      // RTL ScrollView keeps the same logical page order; `scrollTo` accepts
      // negative x in RTL on iOS, but the index*width offset is symmetric.
      scrollRef.current?.scrollTo({ x: target, animated: false });
    }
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
      accessibilityRole="adjustable"
      accessibilityLabel={ariaLabel}
      style={{ minHeight: 0 }}
    >
      <ScrollView
        ref={scrollRef}
        horizontal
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
              style={{ width: width > 0 ? width : undefined, flex: width > 0 ? undefined : 1 }}
            >
              {near ? renderPage(pageItems, index) : null}
            </View>
          );
        })}
      </ScrollView>

      {renderControls && totalPages > 1 && (
        <>
          <Pressable
            onPress={() => step(-1)}
            disabled={safePage === 0}
            accessibilityRole="button"
            accessibilityLabel={t('dashboard.carousel_previous', { title: ariaLabel })}
            accessibilityState={{ disabled: safePage === 0 }}
            // 44px hit target with a visually 22px circle (SPEC-146 follow-up).
            className="absolute top-1/2 z-20 -mt-[22px] h-11 w-11 items-center justify-center"
            style={{ left: 0 }}
            testID={`dashboard-prev-${stateKey}`}
          >
            <View
              className={`h-[22px] w-[22px] items-center justify-center rounded-full border border-border bg-background/90 ${safePage === 0 ? 'opacity-30' : ''}`}
            >
              <ChevronLeft
                size={10}
                color={safePage === 0 ? ICON_MUTED : ICON_PRIMARY}
                style={rtl ? { transform: [{ rotate: '180deg' }] } : undefined}
              />
            </View>
          </Pressable>
          <Pressable
            onPress={() => step(1)}
            disabled={safePage === totalPages - 1}
            accessibilityRole="button"
            accessibilityLabel={t('dashboard.carousel_next', { title: ariaLabel })}
            accessibilityState={{ disabled: safePage === totalPages - 1 }}
            className="absolute top-1/2 z-20 -mt-[22px] h-11 w-11 items-center justify-center"
            style={{ right: 0 }}
            testID={`dashboard-next-${stateKey}`}
          >
            <View
              className={`h-[22px] w-[22px] items-center justify-center rounded-full border border-border bg-background/90 ${safePage === totalPages - 1 ? 'opacity-30' : ''}`}
            >
              <ChevronRight
                size={10}
                color={safePage === totalPages - 1 ? ICON_MUTED : ICON_PRIMARY}
                style={rtl ? { transform: [{ rotate: '180deg' }] } : undefined}
              />
            </View>
          </Pressable>
          <View
            accessibilityLiveRegion="polite"
            accessibilityLabel={t('dashboard.carousel_status', {
              current: safePage + 1,
              total: totalPages,
            })}
          >
            <Text className="sr-only" style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}>
              {t('dashboard.carousel_status', { current: safePage + 1, total: totalPages })}
            </Text>
          </View>
        </>
      )}
    </View>
  );
}

/** External page control (for grid reading order/tab focus): clamp helper. */
export function clampPage(page: number, totalPages: number): number {
  return Math.max(0, Math.min(page, Math.max(0, totalPages - 1)));
}
