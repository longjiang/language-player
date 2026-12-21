import { describe, expect, it } from 'vitest';
import { popupContextFocus, popupContextExcerpt, popupNativeContextLines } from './popup-context-preview';

describe('popup Context preview', () => {
  const source = 'First sentence line.\nAnother line.\nThe late target is here.\nThe last line.';
  const lines = popupNativeContextLines(source, ['First sentence line.', 'Another line.', 'The late target is here.', 'The last line.'])!;

  it('centres a late exact word on two source lines', () => {
    const focus = popupContextFocus(source, 'TARGET');
    const excerpt = popupContextExcerpt(source, lines, focus);
    expect(source.slice(excerpt.start, excerpt.end)).toBe('The late target is here.\nThe last line.');
  });

  it('shows the preceding line when the focus is on the final line', () => {
    const excerpt = popupContextExcerpt(source, lines, popupContextFocus(source, 'last'));
    expect(source.slice(excerpt.start, excerpt.end)).toBe('The late target is here.\nThe last line.');
  });

  it('does not guess at substrings, duplicate forms, or invalid verified offsets', () => {
    expect(popupContextFocus('Inglaterra', 'la')).toBeUndefined();
    expect(popupContextFocus('la primera y la segunda', 'la')).toBeUndefined();
    expect(popupContextFocus('la primera y la segunda', 'la', { start: 13, end: 15 })).toEqual({ start: 13, end: 15 });
    expect(popupContextFocus(source, 'target', { start: -1, end: 2 })).toBeUndefined();
    const excerpt = popupContextExcerpt(source, lines);
    expect(source.slice(excerpt.start, excerpt.end)).toBe('First sentence line.\nAnother line.');
  });

  it('accepts word forms in unspaced scripts and normalizes embedded phrase whitespace', () => {
    expect(popupContextFocus('日本語の文', '日本語')).toEqual({ start: 0, end: 3 });
    expect(popupContextFocus('que se\ntrataba', 'se trataba')).toEqual({ start: 4, end: 14 });
  });

  it('keeps short text intact and refuses misaligned measurements', () => {
    expect(popupContextExcerpt('hello', [{ start: 0, end: 5 }])).toEqual({ start: 0, end: 5 });
    expect(popupNativeContextLines('safe ABC other', ['ABC', 'other'])).toBeUndefined();
    expect(popupNativeContextLines('before\n  selected', ['before', 'selected'])).toEqual([{ start: 0, end: 6 }, { start: 9, end: 17 }]);
  });
});
