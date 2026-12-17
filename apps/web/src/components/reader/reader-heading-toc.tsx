'use client';

import type { ReaderBlock } from '@/lib/parse-markdown';
import type { ReaderNavigationItem } from '@langplayer/shared';

/** One heading entry in the reader TOC — a heading text block's stream index. */
export interface ReaderHeading {
  /** Index of the heading block in the block stream (navigation target). */
  blockIndex: number;
  text: string;
  /** Heading depth (1–6). */
  depth: number;
}

/** Extract headings from a markdown block stream (h1–h6) for the TOC button. */
export function extractHeadings(blocks: ReaderBlock[] | null): ReaderHeading[] {
  if (!blocks) return [];
  const out: ReaderHeading[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    if (b.kind === 'text' && b.type === 'heading') {
      out.push({ blockIndex: i, text: b.text, depth: b.depth ?? 1 });
    }
  }
  return out;
}

interface ReaderHeadingTocProps {
  headings: ReaderHeading[];
  /** Active heading (the nearest heading not past the reader's current block). */
  activeIndex?: number | null;
  /** Navigate to a heading's block. */
  onSelect: (heading: ReaderHeading) => void;
}

/**
 * Heading-based table of contents for the notes/web reader (SPEC-087 §8).
 * Headings render as a nested list — indentation reflects the heading depth —
 * and the entry containing (or immediately before) the reader's position is
 * highlighted, together with its ancestor headings, mirroring the EPUB chapter
 * tree's active-entry behaviour.
 */
export function ReaderHeadingToc({ headings, activeIndex, onSelect }: ReaderHeadingTocProps) {
  // Active section: the last heading at or before the reader's block.
  let current = -1;
  for (let i = 0; i < headings.length; i++) {
    if (activeIndex != null && headings[i]!.blockIndex <= activeIndex) current = i;
    else break;
  }
  // Ancestor path: headings before `current` whose depth is strictly smaller
  // than every heading after them up to `current` (the parent chain).
  const ancestors = new Set<number>();
  if (current >= 0) {
    let minDepth = headings[current]!.depth;
    for (let i = current - 1; i >= 0; i--) {
      if (headings[i]!.depth < minDepth) {
        ancestors.add(i);
        minDepth = headings[i]!.depth;
      }
    }
  }
  return (
    <div className="p-2">
      {headings.map((h, i) => {
        const isCurrent = i === current;
        const isActive = ancestors.has(i);
        return (
          <button
            key={`${h.blockIndex}-${i}`}
            onClick={() => onSelect(h)}
            className={`block w-full text-left rounded px-3 py-1.5 text-sm transition-colors hover:bg-muted ${
              isCurrent
                ? 'bg-primary/10 text-primary font-medium'
                : isActive
                  ? 'text-primary/80'
                  : 'text-foreground'
            }`}
            style={{ paddingLeft: `${12 + Math.max(0, h.depth - 1) * 16}px` }}
          >
            {h.text}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Site navigation extracted from raw HTML before content cleaning (ADR-0066).
 * Kept visually separate from the article headings; entries open their link
 * in a new tab because they are not blocks in the cleaned reading content.
 */
export function ReaderSiteNavigation({
  items,
  label,
  onSelect,
}: {
  items: ReaderNavigationItem[];
  label: string;
  onSelect: (item: ReaderNavigationItem) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="mt-2 border-t border-border p-2">
      <div className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      {items.map((item, i) => {
        const style = { paddingLeft: `${12 + Math.max(0, Math.min(5, item.level - 1)) * 16}px` };
        if (item.href) {
          return (
            <button
              key={`${item.text}-${i}`}
              type="button"
              onClick={() => onSelect(item)}
              className="block w-full rounded px-3 py-1.5 text-left text-sm text-primary underline-offset-2 hover:bg-muted hover:underline"
              style={style}
            >
              {item.text}
            </button>
          );
        }
        return (
          <div
            key={`${item.text}-${i}`}
            className="block w-full rounded px-3 py-1.5 text-sm text-foreground"
            style={style}
          >
            {item.text}
          </div>
        );
      })}
    </div>
  );
}
