import { expect, it } from 'vitest';
import { formatSavedSourceMetadataLine } from './saved-source-flow';
it('joins locator and ISO date on the secondary line without repeating title',()=>{
 expect(formatSavedSourceMetadataLine('Chapter 3','2026-12-25')).toBe('Chapter 3 · 2026-12-25');
});
it('omits separators for a date-only or locator-only source',()=>{
 expect(formatSavedSourceMetadataLine(undefined,'2026-12-25')).toBe('2026-12-25');
 expect(formatSavedSourceMetadataLine('Page 4','')).toBe('Page 4');
});
it('omits the second line when no metadata is available',()=>{
 expect(formatSavedSourceMetadataLine(null,'')).toBe('');
});
