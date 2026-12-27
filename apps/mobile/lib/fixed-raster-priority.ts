/** The original page must stay responsive even when the rail needs many thumbnails. */
export type FixedRasterPurpose = 'preview' | 'recognition' | 'zoom' | 'thumbnail';
export type FixedRasterDemand = { page: number; purpose: FixedRasterPurpose; queuedAt: number };
const priority: Record<FixedRasterPurpose, number> = { preview: 3, recognition: 2, zoom: 1, thumbnail: 0 };
export function compareFixedRasterDemand(a: FixedRasterDemand, b: FixedRasterDemand) {
  const order = priority[b.purpose] - priority[a.purpose];
  if (order) return order;
  // The newest page-view request is the one the reader is looking at now.
  return a.purpose === 'preview' || a.purpose === 'zoom' ? b.queuedAt - a.queuedAt : a.queuedAt - b.queuedAt;
}
export function obsoleteFixedRasterDemand(job: FixedRasterDemand, page: number | null) {
  return (job.purpose === 'preview' || job.purpose === 'zoom') && job.page !== page;
}

/** Never upscale a cached page for a thumbnail. Preserve the spread aspect ratio. */
export function fixedThumbnailResize(width: number, height: number, maxDimension: number) {
  const scale = Math.min(1, maxDimension / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function obsoleteFixedThumbnailDemand(job: FixedRasterDemand, retained: ReadonlySet<number>) {
  return job.purpose==='thumbnail' && !retained.has(job.page);
}

/** Source-page cells intersecting the horizontal thumbnail viewport. */
export function fixedRailVisiblePages(offset:number, width:number, stride:number, pageCount:number, padding=16) {
  if (!(width>0 && stride>0 && pageCount>0)) return [];
  const first=Math.max(0,Math.floor((offset-padding)/stride));
  const last=Math.min(pageCount-1,Math.floor((offset+width-padding-1)/stride));
  return Array.from({length:Math.max(0,last-first+1)},(_,i)=>first+i+1);
}
