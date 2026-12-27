import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');

describe('web rating override (SPEC-066)', () => {
  it('keeps non-recommended buttons clickable and routes clicks and keyboard shortcuts through one guard', () => {
    expect(source).toContain('onClick={() => requestRating(key)}');
    expect(source).not.toContain('disabled={rated || (suggestedRating');
    expect(source).toContain("suggestedRating && key !== suggestedRating ? 'opacity-50'");
    expect(source).toContain('requestRating(rating)');
    expect(source).toContain("key === ' ' || key === 'Enter') rating = suggestedRating ?? 'good'");
    expect(source).toContain('if (e.repeat) return;');
  });
  it('confirms a differing rating before persisting the requested rating', () => {
    const start = source.indexOf('const requestRating = useCallback');
    const end = source.indexOf('const handleUndo', start);
    const handler = source.slice(start, end);
    expect(handler).toContain('if (suggestedRating && quality !== suggestedRating)');
    expect(handler).toContain("if (!window.confirm(t('review.confirm_rating_override', { recommended, selected }))) return;");
    expect(handler.indexOf('window.confirm')).toBeLessThan(handler.indexOf('handleRate(quality)'));
    expect(handler).not.toContain('handleRate(suggestedRating)');
  });
});
