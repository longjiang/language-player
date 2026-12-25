/** Native page views reuse block indices, especially clean-text PDFs and
 * fixed-layout EPUBs. A monotonically changing block-stream revision prevents
 * a same-page OCR replacement with the same block count from reusing stale
 * native layout identities. */
export function readerPageVisibilityKey(streamRevision:string|number,page:number,start:number,count:number):string{
  return `${streamRevision}:${start}:${page}:${count}`;
}
export type ReaderBlockRects=Record<number,{top:number;height:number}>;
/** Discard layout rectangles as well as the report's dedup identity. A new
 * source page can have exactly the previous page's layout, so keeping rects
 * would cause its first callback to be skipped and leave no visible tokens. */
export function resetReaderVisibility(previousKey:string,key:string,rects:ReaderBlockRects){
  return previousKey===key?rects:{};
}
export function recordReaderBlockLayout(rects:ReaderBlockRects,index:number,top:number,height:number){
  const prev=rects[index];
  return prev&&prev.top===top&&prev.height===height?rects:{...rects,[index]:{top,height}};
}
