import type { ReaderNavigationItem } from './fetch-page';

/** Minimal block shape shared by the web ReaderBlock and mobile ContentBlock. */
export interface NavigationBlockLike {
  kind: string;
  type?: string;
  text?: string;
  depth?: number;
}

/** One heading entry in a reader's table of contents. */
export interface ReaderHeadingLike {
  blockIndex: number;
  text: string;
  depth: number;
}

/**
 * Extract heading blocks for the TOC. A leading H1 is the document title, not
 * a section: selecting it would just jump to the top of the page the reader is
 * already at, so it is omitted. If that leaves no entries the caller disables
 * the TOC control.
 */
export function extractReaderHeadings(
  blocks: ReadonlyArray<NavigationBlockLike> | null | undefined,
): ReaderHeadingLike[] {
  if (!blocks) return [];
  const firstTextIndex = blocks.findIndex(
    block => block.kind === 'text' && typeof block.text === 'string' && block.text.trim().length > 0,
  );
  const out: ReaderHeadingLike[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (!block || block.kind !== 'text' || block.type !== 'heading') continue;
    if (i === firstTextIndex && block.depth === 1) continue;
    out.push({ blockIndex: i, text: block.text ?? '', depth: block.depth ?? 1 });
  }
  return out;
}

function normalizeNavigationText(value: string): string {
  return value
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#*_`>\[\]()]/g, '')
    .replace(/\s+/g, '');
}

/**
 * Resolve a same-page navigation anchor (`#fragment`) to the cleaned block it
 * targets. Returns null when the anchor has no matching block in the cleaned
 * page, in which case the UI omits that entry.
 */
export function findNavigationAnchorBlock(
  blocks: ReadonlyArray<NavigationBlockLike> | null | undefined,
  item: ReaderNavigationItem,
): number | null {
  if (!blocks || !item.href?.startsWith('#')) return null;
  const candidates = [item.anchorText, item.text].filter(
    (value): value is string => Boolean(value && value.trim()),
  );
  for (const candidate of candidates) {
    const target = normalizeNavigationText(candidate);
    if (!target) continue;
    let partial: number | null = null;
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      if (!block || block.kind !== 'text' || typeof block.text !== 'string') continue;
      const text = normalizeNavigationText(block.text);
      if (!text) continue;
      if (block.type === 'heading' && text === target) return i;
      if (partial !== null) continue;
      if (text === target) {
        partial = i;
      } else if (target.length >= 4 && text.includes(target)) {
        partial = i;
      } else if (text.length >= 4 && target.includes(text)) {
        partial = i;
      }
    }
    if (partial !== null) return partial;
  }
  return null;
}
