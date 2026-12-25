import { expect, it } from 'vitest';
import { fitSavedSourceFlow } from './saved-source-flow';
it('joins title, location and date in one flow',()=>{
 expect(fitSavedSourceFlow('Book','Chapter 3','2026-12-25',100)).toBe('Book · Chapter 3 · 2026-12-25');
});
it('abbreviates long title first and retains locator/date',()=>{
 const result=fitSavedSourceFlow('An unusually long title that cannot fit in this narrow display','Chapter 3','2026-12-25',43);
 expect(result).toContain('… · Chapter 3 · 2026-12-25');
});
it('keeps date when title and chapter are unusually long',()=>{
 expect(fitSavedSourceFlow('非常に長いタイトルの書籍','An extremely long chapter label','2026-12-25',32)).toContain('2026-12-25');
});
