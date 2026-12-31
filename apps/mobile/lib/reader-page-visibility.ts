/** Native page views reuse block indices, especially clean-text PDFs and
 * fixed-layout EPUBs. A monotonically changing block-stream revision prevents
 * a same-page OCR replacement with the same block count from reusing stale
 * native layout identities. */
export function readerPageVisibilityKey(streamRevision:string|number,page:number,start:number,count:number):string{
  return `${streamRevision}:${start}:${page}:${count}`;
}
export type ReaderBlockRects=Record<number,{top:number;height:number}>;
export function recordReaderBlockLayout(rects:ReaderBlockRects,index:number,top:number,height:number){
  const prev=rects[index];
  return prev&&prev.top===top&&prev.height===height?rects:{...rects,[index]:{top,height}};
}
