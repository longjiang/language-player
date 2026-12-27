import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import Papa from 'papaparse';

const source = readFileSync(new URL('../app/(tabs)/(vocab)/review.tsx', import.meta.url), 'utf8');

describe('mobile rating override (SPEC-066)', () => {
  it('visually dims alternatives without disabling them', () => {
    expect(source).toContain('const ratingDimmed = !!suggestedRating && r.key !== suggestedRating');
    expect(source).toContain('onPress={() => requestRating(r.key)}');
    expect(source).not.toContain('disabled={ratingDisabled}');
    expect(source).toContain('opacity: ratingDimmed ? 0.5 : 1');
  });
  it('rates direct choices, dismisses without mutation, and applies only a current confirmed override', () => {
    const handler = source.slice(source.indexOf('const ratingConfirmationRef'), source.indexOf('const handleUndo', source.indexOf('const ratingConfirmationRef')));
    expect(handler).toContain('if (!suggestedRating || quality === suggestedRating)');
    expect(handler).toContain("style: 'cancel', onPress: dismiss");
    expect(handler).toContain('cancelable: true, onDismiss: dismiss');
    expect(handler).toContain('if (ratingConfirmationRef.current !== confirmation) return;');
    expect(handler).toContain('if (testRequestVersionRef.current === version) handleRate(quality);');
    expect(handler).toContain('return () => { ratingConfirmationRef.current = null; };');
    expect(handler).toContain('[user?.id, l1Lang.code, l2Code, ratingCardId, reviewMode, suggestedRating, showTabs, rated, ratingFocused]');
  });
  it('names both ratings in all 18 locale prompts', () => {
    const csv = readFileSync(new URL('../../../translations.csv', import.meta.url), 'utf8');
    const { data } = Papa.parse<string[]>(csv, { skipEmptyLines: true });
    const locales = data[0].slice(1);
    const row = data.find(([key]) => key === 'review.confirm_rating_override');
    expect(row).toHaveLength(19);
    expect(locales).toHaveLength(18);
    locales.forEach((locale, index) => {
      const label = row?.[index + 1];
      expect(label).toContain('{recommended}');
      expect(label).toContain('{selected}');
      const json = readFileSync(new URL(`../../../packages/shared/locales/${locale}.json`, import.meta.url), 'utf8');
      expect(JSON.parse(json).review.confirm_rating_override).toBe(label);
    });
  });
});
