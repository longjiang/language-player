'use client';

import { useRef, useState, type PointerEvent, type MouseEvent } from 'react';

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
 * The handle is deliberately slim and neutral — a faint highlight on hover /
 * drag plus a col-resize cursor — so per-block rows stay visually quiet until
 * the user interacts. Pointer capture keeps the drag tracking even when the
 * pointer leaves the small hit area.
 */
export function TranslationSplitHandle({
  ratio,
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
  /** Called with a new L2 fraction on each pointer move. */
  onChange: (ratio: number) => void;
  /** Called ONCE with the final fraction when the drag ends. */
  onCommit?: (ratio: number) => void;
  /** Clamp bounds for the L2 fraction. */
  min?: number;
  max?: number;
  className?: string;
}) {
  const [active, setActive] = useState(false);
  const dragRef = useRef<{ id: number; x: number; start: number; width: number; latest: number } | null>(null);

  const clamp = (r: number) => Math.min(max, Math.max(min, r));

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
    onCommit?.(drag.latest);
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => stop(e);
  const onPointerCancel = (e: PointerEvent<HTMLDivElement>) => stop(e);

  const preventClickDefault = (e: MouseEvent<HTMLDivElement>) => e.preventDefault();

  return (
    <div
      data-reader-translation-divider
      role="separator"
      aria-label="Language text and translation divider"
      className={`group/divider relative hidden md:block self-stretch w-4 -mx-1 flex-none cursor-col-resize select-none touch-none transition-colors  ${className}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onClick={preventClickDefault}
      onContextMenu={preventClickDefault}
    >
      <span
        className={`pointer-events-none absolute inset-y-0 left-1 right-1 rounded-sm transition-colors ${active ? 'bg-primary/40' : 'group-hover/divider:bg-primary/20'}`}
        aria-hidden="true"
      />
    </div>
  );
}
