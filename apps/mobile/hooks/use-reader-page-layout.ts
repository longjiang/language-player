import { useLayoutEffect, useMemo, useReducer } from 'react';
import type { SentenceMap } from '@langplayer/utils';
import type { GridLine } from '@/lib/aligned-translation';
import type { ContentBlock } from '@/lib/parse-markdown';
import { recordReaderBlockLayout, type ReaderBlockRects } from '@/lib/reader-page-visibility';

type TokenPress = (range: { start: number; end: number } | null) => void;
type LineGrid = (lines: GridLine[]) => void;

/** All native events close over the mount that requested them. A → B → A
 * creates three independent layouts even if both A pages have identical
 * indices and geometry. The full book still owns each ContentBlock, so a
 * WeakMap keyed by block alone would keep its values for the entire book. */
export function useReaderPageLayout(key: string) {
  const [, redraw] = useReducer((revision: number) => revision + 1, 0);
  const layout = useMemo(() => ({
    key,
    active: true,
    scrollY: 0,
    visibleKey: '',
    rects: {} as ReaderBlockRects,
    grids: {} as Record<number, GridLine[]>,
    signatures: {} as Record<number, string>,
    sourceGrids: new WeakMap<ContentBlock, GridLine[]>(),
    gridHandlers: new WeakMap<ContentBlock, { index: number; handler: LineGrid }>(),
    tokenHandlers: new Map<number, TokenPress>(),
    sentences: new Map<string, SentenceMap | null>(),

    recordRect(index: number, top: number, height: number) {
      if (!this.active) return false;
      const next = recordReaderBlockLayout(this.rects, index, top, height);
      if (next === this.rects) return false;
      this.rects = next;
      return true;
    },

    // Only the side-by-side translation column consumes this snapshot.
    // New source geometry for speech alone never triggers a render.
    recordGrid(index: number, signature: string, lines: GridLine[]) {
      if (!this.active || this.signatures[index] === signature) return;
      this.signatures[index] = signature;
      this.grids = { ...this.grids, [index]: lines };
      redraw();
    },
  }), [key]);

  useLayoutEffect(() => {
    layout.active = true;
    return () => { layout.active = false; };
  }, [layout]);
  return layout;
}
