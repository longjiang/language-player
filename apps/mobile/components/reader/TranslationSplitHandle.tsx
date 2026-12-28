import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { ICON_MUTED, ICON_PRIMARY } from '@/lib/theme-colors';

/**
 * Draggable vertical handle for the readers' text|translation splitter
 * (SPEC-082 Task 3, web `translation-split-handle.tsx` parity).
 *
 * Sits in the boundary between the L2 tokenized column and the L1 translation
 * column on side-by-side rows. Dragging it updates a shared, persisted ratio
 * (`display.translationSplit`). Because every block shares the same setting,
 * dragging one handle resizes every block's columns at once.
 *
 * The split uses displacement from the initial grab with a direction-aware
 * sign and the available L2 + translation column width. No accumulated deltas.
 * `onChange` fires on every move (live re-split, no persistence); `onCommit`
 * fires ONCE on release so the caller can persist + re-measure page breaks.
 */
export function TranslationSplitHandle({
  ratio,
  direction = 'ltr',
  rowWidth,
  onChange,
  onCommit,
  min = 0.3,
  max = 0.7,
  hidden = false,
}: {
  direction?: 'ltr' | 'rtl';
  /** Current L2 fraction, 0–1. */
  ratio: number;
  /** Distributable column width, excluding the gutter and row actions. */
  rowWidth: number;
  /** Called with a new L2 fraction on each move. */
  onChange: (ratio: number) => void;
  /** Called ONCE with the final fraction when the drag ends. */
  onCommit?: (ratio: number) => void;
  /** Clamp bounds for the L2 fraction. */
  min?: number;
  max?: number;
  /** Hide the visible grip but keep the draggable touch target (EPUB). */
  hidden?: boolean;
}) {
  const [active, setActive] = useState(false);
  const handleRef = useRef<View>(null);
  const dragStateRef = useRef<{ start: number; latest: number; width: number } | null>(null);

  const clamp = (r: number) => Math.min(max, Math.max(min, r));

  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-3, 3])
    .onStart(() => {
      if (rowWidth <= 0) return;
      dragStateRef.current = { start: ratio, latest: ratio, width: rowWidth };
      setActive(true);
    })
    .onUpdate((e) => {
      const s = dragStateRef.current;
      if (!s) return;
      const next = clamp(s.start + (direction === 'rtl' ? -1 : 1) * e.translationX / s.width);
      if (next !== s.latest) {
        s.latest = next;
        onChange(next);
      }
    })
    .onEnd(() => {
      const s = dragStateRef.current;
      dragStateRef.current = null;
      setActive(false);
      if (s) onCommit?.(s.latest);
    })
    .onFinalize(() => {
      dragStateRef.current = null;
      setActive(false);
    });

  return (
    <GestureDetector gesture={pan}>
      <View
        ref={handleRef}
        collapsable={false}
        className="w-4 flex-none self-stretch"
        style={{
          marginHorizontal: -4,
          backgroundColor: active ? ICON_PRIMARY : 'transparent',
        }}
        accessibilityRole="adjustable"
        accessibilityLabel="Language text and translation divider"
      >
        {/* Invisible until the user starts dragging — the divider only appears
            while adjusting (SPEC-087 §4): no permanent line between the
            columns. The touch target stays the full width so the drag is
            still discoverable at the boundary. */}
        <View
          pointerEvents="none"
          className="absolute inset-y-0 left-1 right-1 rounded-sm"
          style={{ backgroundColor: active ? ICON_PRIMARY : ICON_MUTED, opacity: active ? 0.5 : 0 }}
        />
      </View>
    </GestureDetector>
  );
}
