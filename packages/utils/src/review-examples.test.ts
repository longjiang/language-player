import { expect, it } from 'vitest';
import { reviewExampleMatches, reviewExampleQuery,validReviewReplayTerms } from './review-examples';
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

it('matches normal Pro and expand-search policy without a separate MCP cap',()=>{
  const options={forms:true,sort:'views' as const};
  expect(reviewExampleQuery('es','cuarto',[],options,{isPro:true,expand:false}).path).toContain('limit=50');
  expect(reviewExampleQuery('es','cuarto',[],options,{isPro:true,expand:true}).path).toContain('limit=500');
  expect(reviewExampleQuery('es','cuarto',[],options,{isPro:false,expand:true}).path).toContain('limit=50');
  expect(reviewExampleMatches(rows,'cuarto',options,{isPro:true,expand:false}).map(r=>r.video.id)).toEqual([6,5,4,3,2,1,0]);
  expect(reviewExampleMatches(rows,'cuarto',{...options,search:'Item 6'},{isPro:true,expand:true})[0]?.video.id).toBe(6);
});

it('orders context groups using every selected form like the mounted Videos list',()=>{
  const inflected=['¿estoy?','¿estaba?','estaba.'].map((line,id)=>({
    ...rows[id]!,subs_l2:'starttime,line,duration\n1.25,'+line+',0.75',
  }));
  const matches=reviewExampleMatches(inflected,'estoy,estaba',{forms:true,sort:'rightContext'});
  expect(matches.map(x=>x.video.id)).toEqual([0,1,2]);
});

it('does not truncate a canonical normal form list at twelve and validates exact literal replay',()=>{
 const terms=Array.from({length:24},(_,i)=>`form${String(i).padStart(2,'0')}`);
 const requested=terms.join(',');
 expect(reviewExampleQuery('es',terms[0]!,terms,{forms:true,sort:'views',queryTerms:requested}).terms).toBe(requested);
 expect(validReviewReplayTerms(requested,terms,[])).toBe(true);
 expect(validReviewReplayTerms('form00,unrelated',terms,[])).toBe(false);
 expect(validReviewReplayTerms('form00,saved-occurrence',terms,['saved-occurrence'])).toBe(true);
 expect(validReviewReplayTerms('form00,*',terms,['*'])).toBe(false);
 expect(()=>reviewExampleQuery('es','form00',terms,{forms:true,sort:'views',queryTerms:'form00,*'})).toThrow();
});

it('matches ordinary multi-category/show include lists and matched-cue exclusions, including explicit none',()=>{
 const opts={forms:true,sort:'views' as const,categories:[11,10],shows:[5,3],excludeTerms:'cuarto'};
 const q=reviewExampleQuery('es-ES','cuarto',[],opts,{isPro:true,expand:false});
 expect(new URLSearchParams(q.path.split('?')[1]).get('category')).toBe('10,11');
 expect(new URLSearchParams(q.path.split('?')[1]).get('tv_show')).toBe('3,5');
 expect(new URLSearchParams(q.path.split('?')[1]).get('l2')).toBe('es');
 expect(reviewExampleMatches(rows,'cuarto',{...opts,excludeTerms:'unrelated'},{isPro:true,expand:false}).map(r=>r.video.id)).toEqual([5]);
 expect(reviewExampleMatches(rows,'cuarto',opts,{isPro:true,expand:false})).toEqual([]);
 expect(reviewExampleQuery('es','cuarto',[],{...opts,categories:[]}).empty).toBe(true);
 expect(reviewExampleMatches(rows,'cuarto',{...opts,shows:[]})).toEqual([]);
});
