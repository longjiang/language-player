'use client';

import { useRef, useState, type KeyboardEvent, type PointerEvent, type MouseEvent } from 'react';
import { readerSplitTarget, stepReaderSplit } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';

/**
 * Draggable vertical handle for the readers' text|translation splitter.
 *
 * Sits in the boundary between the L2 tokenized column and the L1 translation
 * column on side-by-side rows. Dragging it updates a shared, persisted ratio
 * (`display.translationSplit`). Because every block shares the same setting,
 * dragging one handle resizes every block's columns at once.
 *
 * The split uses displacement from the initial grab and measured column widths.
 * Its sign follows the L2 direction, so grabbing the gutter does not jump and
 * subsequent movement tracks the pointer without accumulated deltas.
 *
 * Only the first text row shows a grip and exposes the shared setting to
 * assistive technology. Every row still accepts a drag.
 */
export function TranslationSplitHandle({
  ratio,
  showGrip = true,
  gap = 24,
  direction = 'ltr',
  onChange,
  onCommit,
  min = 0.3,
  max = 0.7,
  className = '',
}: {
  direction?: 'ltr' | 'rtl';
  /** Current L2 fraction, 0–1. */
  ratio: number;
  showGrip?: boolean;
  gap?: number;
  /** Called with a new L2 fraction on each pointer move. */
  onChange: (ratio: number) => void;
  /** Called ONCE with the final fraction when the drag ends. */
  onCommit?: (ratio: number) => void;
  /** Clamp bounds for the L2 fraction. */
  min?: number;
  max?: number;
  className?: string;
}) {
  const t = useT();
  const label = t('reader.original_column_width');
  const { width, margin } = readerSplitTarget(gap);
  const [active, setActive] = useState(false);
  const dragRef = useRef<{ id: number; x: number; start: number; width: number; latest: number } | null>(null);

  const clamp = (r: number) => Math.min(max, Math.max(min, r));

  const adjust = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.metaKey || e.ctrlKey || dragRef.current) return;
    let next: number;
    switch (e.key) {
      case 'Home': next = min; break;
      case 'End': next = max; break;
      case 'ArrowLeft':
      case 'ArrowRight':
        next = stepReaderSplit(ratio, (e.key === 'ArrowRight') !== (direction === 'rtl'), min, max);
        break;
      default: return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next === ratio) return;
    onChange(next);
    onCommit?.(next);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const handle = e.currentTarget;
    const row = handle.parentElement;
    if (!row) return;
    // Both flex columns share this width; exclude the gutter and flex gaps.
    const width = (handle.previousElementSibling?.getBoundingClientRect().width ?? 0)
      + (handle.nextElementSibling?.getBoundingClientRect().width ?? 0)
      || row.getBoundingClientRect().width;
    if (width <= 0) return;
    dragRef.current = { id: e.pointerId, x: e.clientX, start: ratio, width, latest: ratio };
    setActive(true);
    handle.setPointerCapture(e.pointerId);
    e.preventDefault();
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== e.pointerId) return;
    const next = clamp(drag.start + (direction === 'rtl' ? -1 : 1) * (e.clientX - drag.x) / drag.width);
    if (next !== drag.latest) {
      drag.latest = next;
      onChange(next);
    }
  };

  const stop = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== e.pointerId) return;
    dragRef.current = null;
    setActive(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (drag.latest !== drag.start) onCommit?.(drag.latest);
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => stop(e);
  const onPointerCancel = (e: PointerEvent<HTMLDivElement>) => stop(e);

  const preventClickDefault = (e: MouseEvent<HTMLDivElement>) => e.preventDefault();

  return (
    <div
      data-reader-translation-divider
      role={showGrip ? 'separator' : undefined}
      aria-hidden={!showGrip || undefined}
      aria-label={showGrip ? label : undefined}
      aria-orientation={showGrip ? 'vertical' : undefined}
      aria-valuemin={showGrip ? Math.round(min * 100) : undefined}
      aria-valuemax={showGrip ? Math.round(max * 100) : undefined}
      aria-valuenow={showGrip ? Math.round(ratio * 100) : undefined}
      aria-valuetext={showGrip ? `${Math.round(ratio * 100)}%` : undefined}
      title={label}
      tabIndex={showGrip ? 0 : undefined}
      onKeyDown={showGrip ? adjust : undefined}
      style={{ width, marginInline: margin }}
      className={`group/divider relative hidden md:block self-stretch flex-none cursor-col-resize select-none touch-none rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${className}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onClick={preventClickDefault}
      onContextMenu={preventClickDefault}
    >
      <span
        className={`pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 rounded-full ${active ? 'bg-primary' : 'group-hover/divider:bg-primary/40 group-focus-visible/divider:bg-primary/40'}`}
        aria-hidden="true"
      />
      {showGrip && (
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 flex h-full max-h-11 items-center justify-center">
          <span className={`grid grid-cols-2 gap-0.5 rounded-full px-[3px] py-1 ${active ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground group-hover/divider:text-primary group-focus-visible/divider:text-primary'}`}>
            {[0, 1, 2, 3, 4, 5].map(dot => <span key={dot} className="size-[3px] rounded-full bg-current" />)}
          </span>
        </span>
      )}
    </div>
  );
}
