import { createElement, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  View,
  type LayoutChangeEvent,
  type LayoutRectangle,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import type { CellRendererProps } from '@react-native/virtualized-lists';
import {
  Easing,
  scrollTo,
  useAnimatedRef,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { decideAutoScroll, SCROLL } from '@langplayer/shared';
import { transcriptPosition } from '@/lib/transcript-position';

export function useTranscriptAutoScroll<T>(
  activeIndex: number,
  itemCount: number,
  smooth: boolean,
  videoId?: string,
) {
  const ref = useAnimatedRef<FlatList<T>>();
  const index = Math.min(activeIndex, itemCount - 1);
  const cells = useRef(new Map<number, LayoutRectangle>());
  const active = useRef(index);
  const [viewport, setViewport] = useState(0);
  const [revision, remeasure] = useState(0);
  const offset = useRef(0);
  const previous = useRef(-1);
  const destination = useRef<number | null>(null);
  const lastTime = useRef(0);
  const cooldown = useRef(0);
  const dragging = useRef(false);
  const motion = useSharedValue(-1);

  useDerivedValue(() => {
    if (motion.value >= 0) scrollTo(ref, 0, motion.value, false);
  });

  useLayoutEffect(() => {
    active.current = index;
  }, [index]);

  // The cell wrapper is positioned in list coordinates. A renderItem child
  // would instead report y=0 relative to that wrapper.
  const CellRendererComponent = useMemo(
    () =>
      function TranscriptCell({
        children,
        index: i,
        onLayout,
        style,
        onFocusCapture,
      }: CellRendererProps<T>) {
        useLayoutEffect(
          () => () => {
            cells.current.delete(i);
          },
          [i],
        );
        const props = {
          style,
          onFocusCapture,
          onLayout(event: LayoutChangeEvent) {
            const frame = event.nativeEvent.layout;
            cells.current.set(i, frame);
            onLayout?.(event);
            if (i === active.current) remeasure((n) => n + 1);
          },
        };
        return createElement(View, props, children);
      },
    [],
  );

  useEffect(() => {
    previous.current = -1;
    destination.current = null;
    lastTime.current = cooldown.current = 0;
    motion.value = -1;
  }, [videoId, motion]);

  useEffect(() => {
    if (index < 0 || !viewport || dragging.current || !ref.current) return;
    const now = Date.now();
    const initial = previous.current < 0;
    const cell = cells.current.get(index);
    if (!cell) {
      // A distant seek must mount the target before we can center it.
      if (now >= cooldown.current) {
        motion.value = -1;
        destination.current = null;
        ref.current.scrollToIndex({ index, animated: !initial, viewPosition: 0.5 });
      }
      return;
    }
    const { target, isNearEdge, isFullyOut } = transcriptPosition(cell, offset.current, viewport);
    const decision = decideAutoScroll({
      activeIndex: index,
      prevScrolledIndex: previous.current,
      isNearEdge,
      isFullyOut,
      now,
      lastAutoScrollTime: lastTime.current,
      userScrolledUntil: cooldown.current,
      smoothScrollEnabled: smooth,
      isInitialLoad: initial,
    });
    // A comfortable first row still completes initial positioning.
    if (initial) previous.current = index;
    if (!decision.shouldScroll) return;
    // Layout events can repeat while a critical row is moving into view.
    if (
      previous.current === index &&
      destination.current === target &&
      now - lastTime.current < SCROLL.ANIMATION_DURATION_MS
    )
      return;
    destination.current = target;
    previous.current = index;
    lastTime.current = now;
    if (decision.animated) {
      motion.value = offset.current;
      motion.value = withTiming(target, {
        duration: SCROLL.ANIMATION_DURATION_MS,
        easing: Easing.out(Easing.cubic),
      });
    } else {
      motion.value = -1;
      ref.current.scrollToOffset({ offset: target, animated: !initial });
    }
  }, [index, viewport, revision, smooth, videoId, motion, ref]);

  return {
    ref,
    CellRendererComponent,
    scrollEventThrottle: 16,
    onLayout: (e: LayoutChangeEvent) => setViewport(e.nativeEvent.layout.height),
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      offset.current = e.nativeEvent.contentOffset.y;
    },
    onScrollBeginDrag: () => {
      dragging.current = true;
      destination.current = null;
      motion.value = -1;
    },
    onScrollEndDrag: () => {
      dragging.current = false;
      cooldown.current = Date.now() + SCROLL.USER_COOLDOWN_MS;
    },
    onScrollToIndexFailed: (info: { index: number; averageItemLength: number }) => {
      ref.current?.scrollToOffset({
        offset: info.averageItemLength * info.index,
        animated: previous.current >= 0,
      });
    },
  };
}
