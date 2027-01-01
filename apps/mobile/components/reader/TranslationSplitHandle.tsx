import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { readerSplitTarget, stepReaderSplit } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { suppressReaderTap } from '@/lib/reader-tap-guard';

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
  showGrip,
  gap,
  pagePan,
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
  showGrip: boolean;
  gap: number;
  pagePan?: ReturnType<typeof Gesture.Pan>;
}) {
  const t = useT();
  const { width, margin } = readerSplitTarget(gap);
  const [active, setActive] = useState(false);
  const dragStateRef = useRef<{ start: number; latest: number; width: number } | null>(null);

  const clamp = (r: number) => Math.min(max, Math.max(min, r));

  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-3, 3])
    .failOffsetY([-12, 12])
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
      if (s && s.latest !== s.start) onCommit?.(s.latest);
    })
    .onFinalize(() => {
      dragStateRef.current = null;
      setActive(false);
    });
  if (pagePan) pan.blocksExternalGesture(pagePan);

  return (
    <GestureDetector gesture={pan}>
      <View
        collapsable={false}
        className="flex-none self-stretch items-center"
        style={{ width, marginHorizontal: margin }}
        onTouchStart={() => suppressReaderTap()}
        onTouchEnd={() => suppressReaderTap()}
        testID={showGrip ? 'reader-translation-divider' : undefined}
        accessible={showGrip}
        importantForAccessibility={showGrip ? 'yes' : 'no-hide-descendants'}
        accessibilityRole={showGrip ? 'adjustable' : undefined}
        accessibilityLabel={showGrip ? t('reader.original_column_width') : undefined}
        accessibilityValue={showGrip ? {
          min: Math.round(min * 100), max: Math.round(max * 100),
          now: Math.round(ratio * 100), text: `${Math.round(ratio * 100)}%`,
        } : undefined}
        accessibilityActions={showGrip ? [{ name: 'increment' }, { name: 'decrement' }] : undefined}
        onAccessibilityAction={showGrip ? ({ nativeEvent: { actionName } }) => {
          if (actionName !== 'increment' && actionName !== 'decrement') return;
          const next = stepReaderSplit(ratio, actionName === 'increment', min, max);
          if (next === ratio) return;
          onChange(next);
          onCommit?.(next);
        } : undefined}
      >
        {active && <View pointerEvents="none" className="absolute inset-y-0 w-0.5 rounded-full bg-primary" />}
        {showGrip && (
          <View pointerEvents="none" className="absolute inset-x-0 top-0 h-full max-h-11 items-center justify-center">
            <View className={`gap-0.5 rounded-full px-[3px] py-1 ${active ? 'bg-primary' : 'bg-muted'}`}>
              {[0, 1, 2].map(row => (
                <View key={row} className="flex-row gap-0.5">
                  {[0, 1].map(dot => <View key={dot} className={`h-[3px] w-[3px] rounded-full ${active ? 'bg-primary-foreground' : 'bg-muted-foreground'}`} />)}
                </View>
              ))}
            </View>
          </View>
        )}
      </View>
    </GestureDetector>
  );
}
