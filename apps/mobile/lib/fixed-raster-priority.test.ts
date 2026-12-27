import { expect, it } from 'vitest';
import { compareFixedRasterDemand, obsoleteFixedRasterDemand, obsoleteFixedThumbnailDemand, fixedThumbnailResize, fixedRailVisiblePages, type FixedRasterDemand } from './fixed-raster-priority';
const job = (page: number, purpose: FixedRasterDemand['purpose'], queuedAt: number): FixedRasterDemand => ({ page, purpose, queuedAt });
it('prefers the current preview over thumbnail, zoom and recognition backlog', () => {
  const jobs = [job(1,'thumbnail',1),job(4,'preview',2),job(2,'zoom',3),job(4,'recognition',1),job(5,'preview',4)];
  expect(jobs.sort(compareFixedRasterDemand).map(j=>[j.page,j.purpose])).toEqual([[5,'preview'],[4,'preview'],[4,'recognition'],[2,'zoom'],[1,'thumbnail']]);
});
it('drops queued stale visual work but never explicit recognition or rail thumbnails', () => {
  const jobs = [job(3,'preview',1),job(4,'preview',2),job(3,'zoom',3),job(3,'recognition',4),job(3,'thumbnail',5)];
  expect(jobs.filter(j=>obsoleteFixedRasterDemand(j,4)).map(j=>j.purpose)).toEqual(['preview','zoom']);
  expect(jobs.filter(j=>obsoleteFixedRasterDemand(j,null)).map(j=>j.purpose)).toEqual(['preview','preview','zoom']);
});

it('resizes a cached spread proportionally without upscaling', () => {
  expect(fixedThumbnailResize(1600, 980, 320)).toEqual({width:320,height:196});
  expect(fixedThumbnailResize(400, 800, 320)).toEqual({width:160,height:320});
  expect(fixedThumbnailResize(150, 100, 320)).toEqual({width:150,height:100});
});

it('discards only unneeded queued rail thumbnails', () => {
  const retained=new Set([4,5,6]);
  expect([job(1,'thumbnail',1),job(5,'thumbnail',2),job(1,'recognition',3),job(1,'preview',4)].filter(j=>obsoleteFixedThumbnailDemand(j,retained))).toEqual([job(1,'thumbnail',1)]);
});

it('uses the actual rail viewport instead of the offscreen mounted-cell window', () => {
  expect(fixedRailVisiblePages(0,820,158,18)).toEqual([1,2,3,4,5,6]);
  expect(fixedRailVisiblePages(375,820,158,18)).toEqual([3,4,5,6,7,8]);
  expect(fixedRailVisiblePages(2400,820,158,18)).toEqual([16,17,18]);
  expect(fixedRailVisiblePages(0,0,158,18)).toEqual([]);
});
