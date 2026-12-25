import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('renders elapsed review history via translated relative labels without altering the next-review date or rating color',()=>{
 const source=readFileSync(new URL('../app/(tabs)/(vocab)/review.tsx',import.meta.url),'utf8');
 expect(source).toContain('formatNextDueLabel(nextDue.due');
 expect(source).not.toContain('formatNextDueLabel(srs.lastReview');
 const history=source.slice(source.indexOf('{/* SRS info (compact) */}'),source.indexOf('{/* Test progress bar:'));
 expect(history).toContain("t('review.srs_last_rated_at',{date:formatLastReviewedElapsed(srs.lastReview,(key,values)=>t(key,values)),rating:t(`review.${srs.rating}`)})");
 expect(history).toContain("t('review.srs_last_reviewed',{date:formatLastReviewedElapsed(srs.lastReview,(key,values)=>t(key,values))})");
 expect(history).toContain('mark:chunks=><Text style={{color:RATING_ICON_COLORS[srs.rating!]}}>{chunks}</Text>');
});
