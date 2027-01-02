import { expect, it } from 'vitest';
import { reviewExampleMatches, reviewExampleQuery } from './review-examples';
const rows = Array.from({ length: 7 }, (_, id) => ({
  id,
  youtube_id: 'example000' + id,
  views: id,
  title: 'Item ' + id,
  category: id === 6 ? 10 : 11,
  tv_show: id === 5 ? 5 : null,
  subs_l2: 'starttime,line,duration\n1.25,el cuarto,0.75\n2,fin,1',
}));
it('uses saved forms, filters before quota, searches and sorts within the bounded result', () => {
  const query = reviewExampleQuery('es', 'cuarto', ['cuartos', 'cuarto'], {
    forms: true,
    sort: 'views',
  });
  expect(query.terms).toBe('cuarto,cuartos');
  const options = { forms: true, sort: 'views' as const };
  expect(reviewExampleMatches(rows, query.terms, options).map((r) => r.video.id)).toEqual([
    4, 3, 2, 1, 0,
  ]);
  expect(reviewExampleMatches(rows, query.terms, { ...options, search: 'Item 5' })).toEqual([]);
  expect(
    reviewExampleMatches(rows, query.terms, { ...options, filter: 'tvShows' })[0]?.video.id,
  ).toBe(5);
  expect(
    reviewExampleMatches(rows, query.terms, { ...options, filter: 'entertainment' })[0]?.clip,
  ).toMatchObject({ start: 1.25, end: 2, timing: 'duration' });
});
