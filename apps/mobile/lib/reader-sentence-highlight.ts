/**
 * Reader translation-sentence highlight helpers (SPEC-082 Task 4).
 *
 * Tapping a token in the L2 text highlights the paired translation sentence,
 * matching apps/web's sentence highlight. The reader renders translations per
 * page keyed by a block's LOCAL index within the page's text blocks
 * (`use-epub-pagination` resets the map whenever the page's text-block set
 * changes), while tokens are identified by their GLOBAL block index. These
 * helpers resolve a tapped block's translation slot the same way
 * `renderBlock` looks translations up, so the tap-highlight works on every
 * page — not just the first one where global and local indices happen to
 * coincide.
 */

import type { ContentBlock, TextBlock } from '@/lib/parse-markdown';
import { sentenceIndexAt, type SentenceMap, type SentenceRange } from '@langplayer/utils';

/** Reader body text blocks — the only blocks that get per-paragraph
 *  translations (paragraph / blockquote / list-item / heading). */
export function isReaderTextBlock(b: ContentBlock): b is TextBlock {
  return (
    b.kind === 'text'
    && (b.type === 'paragraph' || b.type === 'blockquote' || b.type === 'list-item' || b.type === 'heading')
  );
}

export interface ReaderRowPosition {
  globalIdx: number;
  localIdx: number;
}

/** The mounted page is contiguous. Only text rows occupy translation slots. */
export function readerRowPositions(blocks: readonly ContentBlock[], start: number): ReaderRowPosition[] {
  let slot = 0;
  return blocks.map((block, index) => ({
    globalIdx: start + index,
    localIdx: isReaderTextBlock(block) ? slot++ : -1,
  }));
}

/** Local index of `blk` within the current page's text blocks — the keying
 *  of `blockTranslations`. Returns -1 when the block is not a text block or
 *  is not on the current page. */
export function localTextBlockIndex(
  visibleBlocks: ContentBlock[] | null | undefined,
  blk: ContentBlock | undefined,
): number {
  if (!blk || !visibleBlocks) return -1;
  return visibleBlocks.filter(isReaderTextBlock).indexOf(blk as TextBlock);
}

/** Resolve independent speech/lookup source offsets against the existing
 * alignment map. Never guess when mapping or offsets are unavailable. */
export function readerTranslationHighlightRanges(
  map:SentenceMap|null|undefined, offsets:readonly (number|null|undefined)[],
):SentenceRange[]{
  if(!map)return [];
  const ranges=offsets.flatMap(offset=>{
    const index=typeof offset==='number'?sentenceIndexAt(map,offset):null;
    const tr=index==null?undefined:map.pairs[index]?.tr;
    return tr&&tr.start<tr.end?[{...tr}]:[];
  }).sort((a,b)=>a.start-b.start||a.end-b.end);
  const merged:SentenceRange[]=[];
  for(const range of ranges){
    const last=merged.at(-1);
    if(last&&range.start<last.end)last.end=Math.max(last.end,range.end);
    else merged.push(range);
  }
  return merged;
}

/** Clip ordered aligned translation highlights to one rendered line, or the
 * whole paragraph, without modifying its text. */
export function splitReaderTranslationHighlights(text:string,ranges:readonly SentenceRange[],offset=0){
  const parts:{text:string;highlighted:boolean}[]=[];
  let cursor=0;
  for(const range of ranges){
    const start=Math.max(cursor,range.start-offset,0);
    const end=Math.min(text.length,range.end-offset);
    if(start>=end)continue;
    if(start>cursor)parts.push({text:text.slice(cursor,start),highlighted:false});
    parts.push({text:text.slice(start,end),highlighted:true});
    cursor=end;
  }
  if(cursor<text.length)parts.push({text:text.slice(cursor),highlighted:false});
  return parts;
}
