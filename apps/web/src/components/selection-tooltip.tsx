'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { Copy, Volume2, BookOpen, Square } from 'lucide-react';
import { useT } from '@/hooks/use-t';

interface SelectionTooltipProps {
  /** Selected text — shown as an affordance on hover (title). */
  text: string;
  /** Viewport rect of the selection — the tooltip is anchored near it. */
  rect: { x: number; y: number; width: number; height: number };
  onCopy: () => void;
  onSpeak: () => void;
  onLookUp: () => void;
  /** True while the selection is being spoken (swap the icon). */
  isSpeaking?: boolean;
  /** A modal host keeps this menu inside the dialog’s pointer/focus boundary. */
  within?: HTMLElement | null;
}

const INITIAL_TOOLTIP_HEIGHT = 72;
const TOOLTIP_WIDTH = 220;

/**
 * Custom selection tooltip shown when the user drag-selects (or Shift-arrow
 * selects) tokenized text. Instead of immediately opening the dictionary
 * popup, the learner gets three actions (Copy / Read aloud / Look up), and the
 * native selection stays active so the handles can still be dragged to re-tune
 * the selection. `onMouseDown` preventDefault keeps the browser from collapsing
 * the selection when the tooltip is clicked.
 */
export function SelectionTooltip({
  text,
  rect,
  onCopy,
  onSpeak,
  onLookUp,
  isSpeaking = false,
  within,
}: SelectionTooltipProps) {
  const t = useT();
  const toolbar = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(INITIAL_TOOLTIP_HEIGHT);
  useLayoutEffect(() => {
    const element = toolbar.current;
    if (!element) return;
    const measure = () => setHeight(element.offsetHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const host = within?.getBoundingClientRect();
  const minX = Math.max(0, host?.left ?? 0) + 12;
  const maxX = Math.min(window.innerWidth, host?.right ?? window.innerWidth) - 12;
  const minY = Math.max(0, host?.top ?? 0) + 12;
  const maxY = Math.min(window.innerHeight, host?.bottom ?? window.innerHeight) - 12;
  const width = Math.min(TOOLTIP_WIDTH, maxX - minX);
  const left = Math.max(minX, Math.min(rect.x + rect.width / 2 - width / 2, maxX - width));
  const preferredTop = rect.y + rect.height + 8;
  const top = preferredTop + height <= maxY
    ? preferredTop : Math.max(minY, Math.min(maxY - height, rect.y - height - 8));

  return (
    <div
      ref={toolbar}
      onMouseDown={(e) => e.preventDefault()}
      className="z-50 flex items-center gap-1 rounded-lg border border-border bg-card p-1 shadow-lg"
      style={within && host ? {
        position: 'absolute', top: top - host.top + within.scrollTop, left: left - host.left + within.scrollLeft, width,
      } : { position: 'fixed', top, left, width }}
      title={text}
      role="toolbar"
      aria-label={t('action.look_up')}
    >
      <button
        type="button"
        onClick={onCopy}
        title={t('action.copy')}
        aria-label={t('action.copy')}
        className="flex flex-1 flex-col items-center gap-0.5 rounded-md px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Copy className="h-4 w-4" />
        <span>{t('action.copy')}</span>
      </button>
      <button
        type="button"
        onClick={onSpeak}
        title={t('action.read_aloud')}
        aria-label={t('action.read_aloud')}
        className="flex flex-1 flex-col items-center gap-0.5 rounded-md px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        {isSpeaking ? <Square className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        <span>{t('action.read_aloud')}</span>
      </button>
      <button
        type="button"
        onClick={onLookUp}
        title={t('action.look_up')}
        aria-label={t('action.look_up')}
        className="flex flex-1 flex-col items-center gap-0.5 rounded-md px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <BookOpen className="h-4 w-4" />
        <span>{t('action.look_up')}</span>
      </button>
    </div>
  );
}
