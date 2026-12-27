/**
 * ZoomableImage — full-size, zoomable image for the reader's PDF page preview
 * modal (SPEC-089). Web reference: `apps/web/src/components/reader/zoomable-image.tsx`;
 * this is the touch-device counterpart of the same dialog behaviour:
 *
 * - tap toggles 1× ↔ 2×; tapping while zoomed (pinched to any scale > 1) resets
 *   to 1× centred, exactly like the web component's click handler;
 * - pinch zooms continuously between 1× and 4×, anchored at the pinch focal
 *   point (so the content under the fingers stays under the fingers);
 * - one-finger drag pans, but only while zoomed in (> 1×);
 * - at rest at 1× the image is fully contained in the box (resizeMode
 *   "contain", no cropping) and panning is disabled.
 *
 * Reanimated is not used: it is not a direct dependency of `apps/mobile` and
 * ADR-0016 keeps application code off it (importing it crashes Expo Go). The
 * transform is driven by React Native's built-in `Animated` values, written
 * directly from the gesture callbacks, so no gesture frame re-renders React —
 * the only re-render is the `zoomed` flip that enables/disables panning.
 */
import { pdfUnderlineTop, PDF_OVERLAY_DEFAULTS, type PdfOverlayOffsets } from '@langplayer/shared';
import { readerPageDrag, readerPageFlick, readerSwipe, type ReaderPagePreview } from '@langplayer/shared';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  PixelRatio,
  Text,
  StyleSheet,
  View,
  type ImageLoadEvent,
  type LayoutChangeEvent,
  type ViewStyle,
} from 'react-native';
import { usePdfZoomRaster, type RenderSharpPdfPage } from '@/hooks/use-pdf-zoom-raster';
import { needsPdfSharpRaster } from '@/lib/pdf-zoom-raster';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { log } from '@/lib/logger';
import { fittedPdfImage, normalizedPdfTap, pdfQuickGlossLayout, pdfSelectionMenuPosition, type PdfQuickGlossLabel, type PdfViewPoint, type PdfViewRect } from '@/lib/pdf-page-hit';

const gestureTrace = (...args: unknown[]) => { if (__DEV__) log('[page-gesture-diag]', ...args); };

/** Zoom bounds — web parity (`Math.min(4, Math.max(1, …))`). */
const MIN_SCALE = 1;
const MAX_SCALE = 4;
/** Single tap zooms to 2× (web: 1× ↔ 2×). */
const TAP_SCALE = 2;
/** Tolerance for "is the image at 1×?" comparisons on a float scale. */
const SCALE_EPSILON = 0.001;
/** Tap zoom animation length — web parity (`transform 150ms ease-out`). */
const ZOOM_MS = 150;
/**
 * Finger travel (px) that still counts as a tap. A pan must travel at least
 * PAN_MIN_DISTANCE before it activates, and `Gesture.Exclusive` gives the
 * pinch/pan group priority, so a pan can never be reported as a tap.
 */
const TAP_MAX_DISTANCE = 10;
/** Finger travel (px) required before a one-finger pan takes over. */
const PAN_MIN_DISTANCE = 8;

type RangeEndpoints = readonly [PdfViewPoint, PdfViewPoint];
export type PdfTouchSelection = (start: PdfViewPoint, end: PdfViewPoint, phase: 'begin' | 'move' | 'end') => void;

export interface ZoomableImageProps {
  onRasterLoad?: (failed: boolean) => void;
  /** Full-size image URI (remote URL or local `file://` page render). */
  uri: string;
  renderSharpPage?: RenderSharpPdfPage;
  /** Accessibility label for the image (no user-facing strings inside). */
  accessibilityLabel?: string;
  /** Extra sizing/layout for the clipping box (usually `flex: 1`). */
  style?: ViewStyle;
  onSwipe?: (direction: number) => void;
  onTap?: (point: PdfViewPoint | null) => void;
  wordHighlight?: PdfViewRect;
  savedWordMarks?: readonly PdfViewRect[];
  pdfOverlayOffsets?: PdfOverlayOffsets;
  savedGlosses?: readonly PdfQuickGlossLabel[];
  rangeHighlights?: readonly PdfViewRect[];
  rangeHandles?: RangeEndpoints;
  onRangeSelection?: PdfTouchSelection;
  selectionMenu?: React.ReactNode;
  selectionTopInset?: number;
  pagePreview?: ReaderPagePreview;
  counter?: string;
  counterShown?: boolean;
  counterOpacity?: Animated.Value;
  counterBottomInset?: number;
}

export function ZoomableImage({ onRasterLoad, uri, renderSharpPage, accessibilityLabel, style, onSwipe, onTap, wordHighlight, savedWordMarks, savedGlosses, pdfOverlayOffsets = PDF_OVERLAY_DEFAULTS, rangeHighlights, rangeHandles, onRangeSelection, selectionMenu, selectionTopInset = 0, pagePreview, counter, counterShown = true, counterOpacity, counterBottomInset = 0 }: ZoomableImageProps) {
  // Reader state and callbacks change as background rasters arrive. Keep the
  // native recognizer graph stable across those renders and read the latest
  // data only inside callbacks. The actual gesture modes still change with
  // zoom state and supported features.
  const latestInteraction = useRef({onSwipe,onTap,onRangeSelection,pagePreview,renderSharpPage});
  latestInteraction.current = {onSwipe,onTap,onRangeSelection,pagePreview,renderSharpPage};
  const canNavigate = !!onSwipe && !!onTap;
  const hasPagePreview = !!pagePreview;
  const canSelectRange = !!onRangeSelection;
  // Transform driven by Animated values, never React state: a pinch or drag
  // writes straight to the native view without a re-render per frame.
  const scale = useRef(new Animated.Value(MIN_SCALE)).current;
  const translate = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const pageSlide = useRef(new Animated.Value(0)).current;
  const pageSliding = useRef(false);
  const settlingTurn = useRef(false);
  const rejectedSwipe = useRef(false);
  const pageAnimation = useRef<Animated.CompositeAnimation | null>(null);
  const resetPageSlide = useCallback(() => {
    if (settlingTurn.current) return;
    pageAnimation.current?.stop();
    pageAnimation.current = null;
    pageSliding.current = false;
    pageSlide.setValue(0);
  }, [pageSlide]);
  useEffect(() => () => pageAnimation.current?.stop(), []);

  // JS-side mirrors of the animated values. The gesture callbacks run on the
  // JS thread (`.runOnJS(true)` — this app has no worklets, ADR-0016), and
  // they need the current scale/offset synchronously for the zoom math.
  const scaleRef = useRef(MIN_SCALE);
  const translateRef = useRef({ x: 0, y: 0 });

  /** Clipping box size from `onLayout` — the basis for the pan bounds. */
  const containerRef = useRef({ width: 0, height: 0 });
  /** Intrinsic image size from `onLoad` (0 until known). */
  const naturalRef = useRef({ width: 0, height: 0 });
  const [imageFit, setImageFit] = useState<PdfViewRect | null>(null);
  const [settledScale, setSettledScale] = useState(MIN_SCALE);
  const [loadedSharpUri, setLoadedSharpUri] = useState<string>();
  const sharpUri = usePdfZoomRaster(renderSharpPage, !!imageFit &&
    needsPdfSharpRaster(settledScale, Math.max(imageFit.width, imageFit.height), PixelRatio.get()));
  const [menuSize, setMenuSize] = useState({ width: 234, height: 54 });
  const [, refreshMenu] = useState(0);
  const updateMenuPosition = useCallback(() => { if (rangeMenuVisible.current) refreshMenu(n => n + 1); }, []);
  const rangeMenuVisible = useRef(false);
  rangeMenuVisible.current = !!selectionMenu;
  const updateImageFit = useCallback(() => {
    setImageFit(fittedPdfImage(containerRef.current, naturalRef.current));
  }, []);

  // Pan is only enabled while zoomed in. This flips at gesture boundaries
  // (never per frame), so rebuilding the gesture here is cheap.
  const [zoomed, setZoomed] = useState(false);
  const zoomedRef = useRef(false);

  /** Pinch session: scale at start + content-space anchor under the fingers. */
  const pinchStartRef = useRef<{ scale: number; anchorX: number; anchorY: number } | null>(null);
  /** One-finger pan session: translation at drag start. */
  const panStartRef = useRef({ x: 0, y: 0 });

  // Keep the mirrors in step with the animated values while a tap zoom
  // animates frame by frame.
  useEffect(() => {
    const scaleId = scale.addListener(({ value }) => {
      scaleRef.current = value;
    });
    const translateId = translate.addListener(({ x, y }) => {
      translateRef.current = { x, y };
    });
    return () => {
      scale.removeListener(scaleId);
      translate.removeListener(translateId);
    };
  }, [scale, translate]);

  const syncZoomed = useCallback((nextScale: number) => {
    const next = nextScale > MIN_SCALE + SCALE_EPSILON;
    if (next === zoomedRef.current) return;
    zoomedRef.current = next;
    setZoomed(next);
  }, []);

  /**
   * Maximum translation along each axis: half the overhang of the on-screen
   * image past the box. Derived from the container size (`onLayout`) and the
   * contained image size (`onLoad`); at 1× it is zero, so the image stays
   * centred and cannot be panned at all. Before the intrinsic size is known the
   * box itself stands in for the content; `handleImageLoad` re-clamps with the
   * real bounds once the image reports its dimensions.
   */
  const maxPanFor = useCallback((atScale: number) => {
    const { width: cw, height: ch } = containerRef.current;
    if (cw <= 0 || ch <= 0) return { x: 0, y: 0 };
    const { width: iw, height: ih } = naturalRef.current;
    // resizeMode="contain": the 1× content size is the image fitted in the box.
    const fit = iw > 0 && ih > 0 ? Math.min(cw / iw, ch / ih) : 0;
    const contentW = fit > 0 ? iw * fit : cw;
    const contentH = fit > 0 ? ih * fit : ch;
    return {
      x: Math.max(0, (contentW * atScale - cw) / 2),
      y: Math.max(0, (contentH * atScale - ch) / 2),
    };
  }, []);

  /** Clamp a translation into the pan bounds for the given scale. */
  const clampTranslation = useCallback(
    (atScale: number, x: number, y: number) => {
      const max = maxPanFor(atScale);
      return {
        x: Math.min(max.x, Math.max(-max.x, x)),
        y: Math.min(max.y, Math.max(-max.y, y)),
      };
    },
    [maxPanFor],
  );

  /** Write a scale/offset straight to the animated transform. */
  const applyTransform = useCallback(
    (nextScale: number, x: number, y: number) => {
      scaleRef.current = nextScale;
      translateRef.current = { x, y };
      scale.setValue(nextScale);
      translate.setValue({ x, y });
      syncZoomed(nextScale);
    },
    [scale, translate, syncZoomed],
  );

  /** Cancel any in-flight tap zoom animation (a new gesture takes over). */
  const stopAnimations = useCallback(() => {
    scale.stopAnimation();
    translate.stopAnimation();
    syncZoomed(scaleRef.current);
  }, [scale, translate, syncZoomed]);

  /** Animate to a target transform (tap zoom; web parity 150ms ease-out). */
  const animateTo = useCallback(
    (nextScale: number, x: number, y: number) => {
      scale.stopAnimation();
      translate.stopAnimation();
      const target = clampTranslation(nextScale, x, y);
      if (latestInteraction.current.renderSharpPage) setSettledScale(MIN_SCALE);
      // Flip the pan on/off for the destination right away: while zooming back
      // out the image is being recentred, so it must not be draggable.
      syncZoomed(nextScale);
      Animated.parallel([
        Animated.timing(scale, {
          toValue: nextScale,
          duration: ZOOM_MS,
          easing: Easing.out(Easing.ease),
          // JS-driven on purpose: without worklets the JS value is the source
          // of truth for the gesture math, and it updates the mirrors above.
          useNativeDriver: false,
        }),
        Animated.timing(translate, {
          toValue: target,
          duration: ZOOM_MS,
          easing: Easing.out(Easing.ease),
          useNativeDriver: false,
        }),
      ]).start(({ finished }) => {
        if (finished && latestInteraction.current.renderSharpPage) setSettledScale(nextScale);
        updateMenuPosition();
      });
    },
    [clampTranslation, scale, syncZoomed, translate, updateMenuPosition],
  );

  const resetTransform = useCallback(() => {
    scale.stopAnimation();
    translate.stopAnimation();
    pinchStartRef.current = null;
    setSettledScale(MIN_SCALE);
    applyTransform(MIN_SCALE, 0, 0);
  }, [applyTransform, scale, translate]);

  // A reused component (the preview modal pages through a PDF) must start each
  // new image unzoomed and centred, before the new image paints.
  const fittedUriRef = useRef(uri);
  useLayoutEffect(() => {
    // Fast Refresh can rerun this effect without reloading the native image.
    // Keep its measured bounds unless the actual image source changed.
    if (fittedUriRef.current === uri) return;
    fittedUriRef.current = uri;
    naturalRef.current = { width: 0, height: 0 };
    setImageFit(null);
    resetTransform();
  }, [uri, resetTransform]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { width, height } = event.nativeEvent.layout;
      if (width <= 0 || height <= 0) return;
      const prev = containerRef.current;
      if (prev.width === width && prev.height === height) return;
      containerRef.current = { width, height };
      updateImageFit();
      // Rotation/resize can leave a panned image outside the new bounds.
      const clamped = clampTranslation(scaleRef.current, translateRef.current.x, translateRef.current.y);
      if (clamped.x !== translateRef.current.x || clamped.y !== translateRef.current.y) {
        applyTransform(scaleRef.current, clamped.x, clamped.y);
      }
    },
    [updateImageFit, applyTransform, clampTranslation],
  );

  const handleImageLoad = useCallback(
    (event: ImageLoadEvent) => {
      const { width, height } = event.nativeEvent.source;
      naturalRef.current = { width, height };
      updateImageFit();
      // The bounds are tighter than the container-based fallback; re-clamp in
      // case a zoom/pan happened before the image reported its size.
      const clamped = clampTranslation(scaleRef.current, translateRef.current.x, translateRef.current.y);
      applyTransform(scaleRef.current, clamped.x, clamped.y);
    },
    [updateImageFit, applyTransform, clampTranslation],
  );

  /** Tap: 1× → 2×, or back to 1× centred when already zoomed (web parity). */
  const handleTap = useCallback(() => {
    if (settlingTurn.current) return;
    if (scaleRef.current > MIN_SCALE + SCALE_EPSILON) {
      animateTo(MIN_SCALE, 0, 0);
    } else {
      animateTo(TAP_SCALE, 0, 0);
    }
  }, [animateTo]);

  const pinch = useMemo(
    () =>
      Gesture.Pinch()
        // No worklets in this app (ADR-0016): run every callback on the JS
        // thread, where the Animated values and mirrors live.
        .runOnJS(true)
        .onStart((event) => {
          if (settlingTurn.current) return;
          resetPageSlide();
          stopAnimations();
          if (latestInteraction.current.renderSharpPage) setSettledScale(MIN_SCALE);
          const { width: cw, height: ch } = containerRef.current;
          const startScale = Math.max(MIN_SCALE, scaleRef.current);
          // Content-space point under the pinch focal point (relative to the
          // image centre), kept under the fingers for the whole gesture.
          const focalX = event.focalX - cw / 2;
          const focalY = event.focalY - ch / 2;
          pinchStartRef.current = {
            scale: startScale,
            anchorX: (focalX - translateRef.current.x) / startScale,
            anchorY: (focalY - translateRef.current.y) / startScale,
          };
        })
        .onUpdate((event) => {
          const start = pinchStartRef.current;
          if (!start) return;
          const { width: cw, height: ch } = containerRef.current;
          if (cw <= 0 || ch <= 0) return;
          const nextScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, start.scale * event.scale));
          // Anchor the zoom at the (moving) focal point: t = f − anchor · s.
          // At the start scale this reproduces the starting translation exactly,
          // so there is no jump when the pinch begins. Clamping keeps the image
          // edges from leaving the box, and at 1× forces the centred position.
          const focalX = event.focalX - cw / 2;
          const focalY = event.focalY - ch / 2;
          const next = clampTranslation(
            nextScale,
            focalX - start.anchorX * nextScale,
            focalY - start.anchorY * nextScale,
          );
          applyTransform(nextScale, next.x, next.y);
        })
        .onFinalize(() => {
          if (pinchStartRef.current && latestInteraction.current.renderSharpPage) setSettledScale(scaleRef.current);
          pinchStartRef.current = null;
          updateMenuPosition();
        }),
    [applyTransform, clampTranslation, stopAnimations, resetPageSlide, updateMenuPosition],
  );

  const pan = useMemo(
    () =>
      Gesture.Pan()
        // Panning only exists while zoomed in; at 1× the image is contained and
        // centred, so the gesture is not even recognised.
        .enabled(zoomed)
        .minDistance(PAN_MIN_DISTANCE)
        .maxPointers(1)
        .shouldCancelWhenOutside(false)
        .runOnJS(true)
        .onStart(() => {
          stopAnimations();
          panStartRef.current = { x: translateRef.current.x, y: translateRef.current.y };
        })
        .onUpdate((event) => {
          const currentScale = scaleRef.current;
          if (currentScale <= MIN_SCALE + SCALE_EPSILON) return;
          const next = clampTranslation(
            currentScale,
            panStartRef.current.x + event.translationX,
            panStartRef.current.y + event.translationY,
          );
          applyTransform(currentScale, next.x, next.y);
        })
        .onFinalize(() => {
          // If a pan interrupted a double-tap animation, use its actual scale.
          if (latestInteraction.current.renderSharpPage && !pinchStartRef.current) setSettledScale(scaleRef.current);
          updateMenuPosition();
        }),
    [applyTransform, clampTranslation, stopAnimations, zoomed, updateMenuPosition],
  );

  const tap = useMemo(
    () =>
      Gesture.Tap()
        // Generous duration (a slow tap is still a tap); the movement limit is
        // what separates a tap from a drag, and the drag activates first.
        .maxDuration(2000)
        .maxDistance(TAP_MAX_DISTANCE)
        .runOnJS(true)
        .onEnd((_event, success) => {
          if (success) handleTap();
        }),
    [handleTap],
  );

  const currentHandles = useRef(rangeHandles);
  currentHandles.current = rangeHandles;
  const rangeCallback = useRef(onRangeSelection);
  rangeCallback.current = onRangeSelection;
  const makeHandlePan = (index: 0 | 1) => {
    let start: RangeEndpoints | undefined;
    const update = (dx: number, dy: number, phase: 'move' | 'end') => {
      if (!start) return;
      const fit = fittedPdfImage(containerRef.current, naturalRef.current);
      if (!fit) return;
      const at = start[index];
      const target = {
        x: Math.max(0, Math.min(1, at.x + dx / (fit.width * scaleRef.current))),
        y: Math.max(0, Math.min(1, at.y + dy / (fit.height * scaleRef.current))),
      };
      if (index === 0) rangeCallback.current?.(target, start[1], phase);
      else rangeCallback.current?.(start[0], target, phase);
    };
    return Gesture.Pan().minDistance(1).maxPointers(1).runOnJS(true)
      .onStart(() => { start = currentHandles.current; })
      .onUpdate(event => update(event.translationX, event.translationY, 'move'))
      .onEnd(event => update(event.translationX, event.translationY, 'end'))
      .onFinalize(() => { start = undefined; });
  };
  // Retain the recognizers as updated highlight geometry comes back from PDFKit.
  const handlePans = useMemo(() => [makeHandlePan(0), makeHandlePan(1)] as const, []); // eslint-disable-line react-hooks/exhaustive-deps

  const gesture = useMemo(() => {
    const gestures = Gesture.Simultaneous(pinch, pan);
    if (!canNavigate) return Gesture.Exclusive(gestures, tap);
    gestureTrace('compose', {zoomed, preview:hasPagePreview, range:canSelectRange});
    const swipe = Gesture.Pan().enabled(!zoomed).maxPointers(1).minDistance(hasPagePreview ? 8 : 12);
    if (hasPagePreview) swipe.activeOffsetX([-8, 8]).failOffsetY([-16, 16]);
    swipe.runOnJS(true)
      .onBegin(() => gestureTrace('swipe begin', {scale:scaleRef.current, pinch:!!pinchStartRef.current}))
      .onStart(() => {
        rejectedSwipe.current = settlingTurn.current;
        gestureTrace('swipe start', {rejected:rejectedSwipe.current});
        if (hasPagePreview && !rejectedSwipe.current) resetPageSlide();
      })
      .onUpdate((event) => {
        const pagePreview=latestInteraction.current.pagePreview;
        if (rejectedSwipe.current || settlingTurn.current || !pagePreview || pinchStartRef.current || scaleRef.current > MIN_SCALE + SCALE_EPSILON) return;
        pageSliding.current = true;
        pageSlide.setValue(readerPageDrag(event.translationX, event.translationY, containerRef.current.width, pagePreview));
      })
      .onEnd((event, success) => {
        const pagePreview=latestInteraction.current.pagePreview;
        gestureTrace('swipe end', {success,pinch:!!pinchStartRef.current,sliding:pageSliding.current,scale:scaleRef.current,dx:event.translationX,dy:event.translationY});
        if (rejectedSwipe.current || settlingTurn.current || !success || pinchStartRef.current) return;
        if (!pagePreview) {
          const step = readerSwipe(event.translationX, event.translationY, scaleRef.current);
          if (step) latestInteraction.current.onSwipe?.(step);
          return;
        }
        if (!pageSliding.current || scaleRef.current > MIN_SCALE + SCALE_EPSILON) return;
        pageSliding.current = false;
        const width = containerRef.current.width;
        const step = readerPageFlick(event.translationX, event.translationY, event.velocityX, width, pagePreview);
        settlingTurn.current = step !== 0;
        const motion = Animated.timing(pageSlide, {
          toValue: -step * width,
          duration: 175,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        });
        pageAnimation.current = motion;
        motion.start(({ finished }) => {
          gestureTrace('slide completion', {finished, step, current:pageAnimation.current===motion});
          if (pageAnimation.current !== motion) return;
          pageAnimation.current = null;
          settlingTurn.current = false;
          if (finished && step) latestInteraction.current.onSwipe?.(step);
        });
      })
      .onFinalize((_event,success) => {
        gestureTrace('swipe finalize', {success,sliding:pageSliding.current});
        if (!rejectedSwipe.current && pageSliding.current) resetPageSlide();
        rejectedSwipe.current = false;
      });
    const doubleTap = Gesture.Tap().numberOfTaps(2).runOnJS(true)
      .onEnd((_, ok) => { gestureTrace('double tap end', {ok}); if (ok) handleTap(); });
    const singleTap = Gesture.Tap().maxDistance(TAP_MAX_DISTANCE).runOnJS(true)
      .onBegin(() => gestureTrace('single tap begin'))
      .onFinalize((_event,ok) => gestureTrace('single tap finalize', {ok}))
      .onEnd((event, ok) => {
        gestureTrace('single tap end', {ok,scale:scaleRef.current});
        if (!ok || settlingTurn.current) return;
        const frame = containerRef.current;
        const fit = fittedPdfImage(frame, naturalRef.current);
        latestInteraction.current.onTap?.(fit ? normalizedPdfTap(event, frame, fit, scaleRef.current, translateRef.current) : null);
      });
    const navigation = Gesture.Simultaneous(pinch, pan, swipe);
    if (!canSelectRange) return Gesture.Exclusive(navigation, doubleTap, singleTap);
    let anchor: PdfViewPoint | null = null;
    let endpoint: PdfViewPoint | null = null;
    const normalized = (x: number, y: number) => {
      const frame = containerRef.current;
      const fit = fittedPdfImage(frame, naturalRef.current);
      return fit ? normalizedPdfTap({ x, y }, frame, fit, scaleRef.current, translateRef.current) : null;
    };
    const select = Gesture.Pan().maxPointers(1).activateAfterLongPress(360).runOnJS(true)
      .onStart(event => {
        anchor = normalized(event.x - event.translationX, event.y - event.translationY);
        endpoint = anchor;
        if (anchor) latestInteraction.current.onRangeSelection?.(anchor, anchor, 'begin');
      })
      .onUpdate(event => {
        endpoint = normalized(event.x, event.y) ?? endpoint;
        if (anchor && endpoint) latestInteraction.current.onRangeSelection?.(anchor, endpoint, 'move');
      })
      .onFinalize(event => {
        endpoint = normalized(event.x, event.y) ?? endpoint;
        if (anchor && endpoint) latestInteraction.current.onRangeSelection?.(anchor, endpoint, 'end');
        anchor = endpoint = null;
      });
    return Gesture.Exclusive(Gesture.Race(navigation, select), doubleTap, singleTap);
  }, [pan, pinch, tap, zoomed, handleTap, canNavigate, canSelectRange, hasPagePreview, pageSlide, resetPageSlide]);

  const transform = useMemo(
    () => ({
      transform: [
        { translateX: translate.x },
        { translateY: translate.y },
        { scale },
      ],
    }),
    [scale, translate],
  );

  const menuAt = selectionMenu && imageFit && rangeHighlights?.length
    ? pdfSelectionMenuPosition(containerRef.current, imageFit, scaleRef.current, translateRef.current,
        rangeHighlights, menuSize, selectionTopInset, counterBottomInset)
    : null;

  return (
    <View className="relative flex-1 overflow-hidden">
    <GestureDetector gesture={gesture}>
      <View
        className="flex-1 overflow-hidden bg-background"
        testID={pagePreview ? 'pdf-page-drag-surface' : undefined}
        style={style}
        onLayout={handleLayout}
      >
        <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: pageSlide }] }]}>
          {pagePreview && <>
            <PageNeighbor uri={pagePreview.before} before />
            <PageNeighbor uri={pagePreview.after} />
          </>}
          <Animated.View style={[StyleSheet.absoluteFill, transform]}>
            <Image
              key={uri}
              source={{ uri }}
              style={StyleSheet.absoluteFill}
              resizeMode="contain"
              onLoad={event => { handleImageLoad(event); onRasterLoad?.(false); }}
              onError={onRasterLoad ? () => onRasterLoad(true) : undefined}
              accessible
              accessibilityRole="image"
              accessibilityLabel={accessibilityLabel}
            />
            {zoomed && imageFit && sharpUri && (
              <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
                style={{ position: 'absolute', left: imageFit.x, top: imageFit.y, width: imageFit.width, height: imageFit.height }}>
                <Image key={sharpUri} source={{ uri: sharpUri }} resizeMode="stretch" resizeMethod="scale" fadeDuration={0}
                  style={[StyleSheet.absoluteFill, { opacity: loadedSharpUri === sharpUri ? 1 : 0 }]}
                  onLoad={() => setLoadedSharpUri(sharpUri)} onError={() => setLoadedSharpUri(undefined)} />
              </View>
            )}
            {imageFit && savedGlosses?.map((label, index) => (
              <PdfQuickGloss key={index + ':' + label.text} label={label} fit={imageFit} offset={pdfOverlayOffsets.gloss} />
            ))}
            {imageFit && savedWordMarks?.map((box, index) => {
              const height = box.height * imageFit.height * 0.15;
              return <View key={'saved-' + index} pointerEvents="none" className="absolute rounded-full bg-primary"
                style={{ left: imageFit.x + box.x * imageFit.width,
                  top: imageFit.y + Math.min(imageFit.height - height, pdfUnderlineTop(box.y, box.height, pdfOverlayOffsets.underline) * imageFit.height),
                  width: box.width * imageFit.width, height, opacity: 0.45 }} />;
            })}
            {imageFit && (rangeHighlights ?? (wordHighlight ? [wordHighlight] : [])).map((box, index) => (
              <View key={index} pointerEvents="none" className="absolute bg-primary/30"
                style={{ left: imageFit.x + box.x * imageFit.width,
                  top: imageFit.y + box.y * imageFit.height,
                  width: box.width * imageFit.width,
                  height: box.height * imageFit.height }} />
            ))}
          </Animated.View>
        </Animated.View>
        {counter && (
          <Animated.View pointerEvents="none" accessibilityElementsHidden={!counterShown}
            importantForAccessibility={counterShown ? 'auto' : 'no-hide-descendants'}
            className="absolute rounded-md bg-background/30 px-2 py-1"
            style={{ opacity: counterOpacity, right: (imageFit?.x ?? 0) + 8, bottom: Math.max((imageFit?.y ?? 0) + 8, counterBottomInset + 8) }}>
            <Text className="text-xs text-foreground tabular-nums">{counter}</Text>
          </Animated.View>
        )}
      </View>
    </GestureDetector>
    {imageFit && rangeHandles && rangeHighlights?.length ? (
      <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, transform]}>
        {rangeHandles.map((point, index) => {
          const box = index === 0 ? rangeHighlights[0]! : rangeHighlights[rangeHighlights.length - 1]!;
          const reversed = rangeHandles[0].y > rangeHandles[1].y + box.height / 2 ||
            (Math.abs(rangeHandles[0].y - rangeHandles[1].y) <= box.height / 2 && rangeHandles[0].x > rangeHandles[1].x);
          const edge = reversed ? 1 - index : index;
          const visibleBox = edge === 0 ? rangeHighlights[0]! : rangeHighlights[rangeHighlights.length - 1]!;
          const x = visibleBox.x + (edge ? visibleBox.width : 0);
          const snapX = Number.isFinite(x) ? x : point.x;
          return <GestureDetector key={index} gesture={handlePans[index]!}>
            <View testID={index === 0 ? 'pdf-selection-start' : 'pdf-selection-end'} className="absolute size-8 items-center justify-center"
              style={{ left: imageFit.x + snapX * imageFit.width - 16,
                top: imageFit.y + (visibleBox.y + visibleBox.height) * imageFit.height - 8 }}>
              <View className="size-3 rounded-full bg-primary" />
            </View>
          </GestureDetector>;
        })}
      </Animated.View>
    ) : null}
    {menuAt && (
      <View className="absolute z-30" style={{ left: menuAt.x, top: menuAt.y, maxWidth: containerRef.current.width - 16 }}
        onLayout={({ nativeEvent }) => {
          const { width, height } = nativeEvent.layout;
          setMenuSize(previous => previous.width === width && previous.height === height ? previous : { width, height });
        }}>
        {selectionMenu}
      </View>
    )}
    </View>
  );
}

function PageNeighbor({ uri, before = false }: { uri?: string; before?: boolean }) {
  if (!uri) return null;
  return (
    <Image
      source={{ uri }}
      style={{ position: 'absolute', top: 0, bottom: 0, width: '100%', height: '100%', left: before ? '-100%' : '100%' }}
      resizeMode="contain"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}

/** Text layout supplies its actual native baseline; the whole layer zooms with the image. */
function PdfQuickGloss({ label, fit, offset }: { label: PdfQuickGlossLabel; fit: PdfViewRect; offset: number }) {
  const layout = pdfQuickGlossLayout(label.bounds, fit, label.text.length, offset);
  const [measured, setMeasured] = useState<{ size: number; ascent: number }>();
  if (!layout) return null;
  const ascent = measured?.size === layout.fontSize ? measured.ascent : layout.fontSize * 0.8;
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', left: layout.left, top: layout.baseline - ascent, width: layout.width }}>
      <Text testID="pdf-quick-gloss" className="text-primary" allowFontScaling={false} numberOfLines={1}
        style={{ fontSize: layout.fontSize, fontWeight: '700', includeFontPadding: false, opacity: 0.45, textAlign: 'center' }}
        onTextLayout={({ nativeEvent }) => {
          const line = nativeEvent.lines[0];
          const next = line ? line.y + line.ascender : 0;
          if (next > 0) setMeasured(previous => previous?.size === layout.fontSize && previous.ascent === next
            ? previous : { size: layout.fontSize, ascent: next });
        }}>
        {label.text}
      </Text>
    </View>
  );
}
