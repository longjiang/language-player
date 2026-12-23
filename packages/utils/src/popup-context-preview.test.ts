import { describe, expect, it } from 'vitest';
import { popupContextFocus, popupSelectionContext, popupContextExcerpt, popupNativeContextLines, popupContextShrinkOverflow } from './popup-context-preview';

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

describe('overflow after adding Context ellipses', () => {
  it('trims trailing words without touching the focus or changing its absolute position', () => {
    const source = 'vimos llegar a alcanzar otro pueblo lejano';
    const range = { start: source.indexOf('alcanzar'), end: source.length };
    const focus = { start: range.start, end: range.start + 'alcanzar'.length };
    const next = popupContextShrinkOverflow(source, range, focus);
    expect(source.slice(next.start, next.end)).toBe('alcanzar otro pueblo');
    expect(next.start).toBe(focus.start);
    expect(next.end).toBeLessThan(source.length);
  });

  it('trims leading words instead when the focused word is already last', () => {
    const source = 'vimos llegar a alcanzar';
    const focus = { start: source.indexOf('alcanzar'), end: source.length };
    const range = popupContextShrinkOverflow(source, { start: 0, end: source.length }, focus);
    expect(source.slice(range.start, range.end)).toBe('llegar a alcanzar');
    expect(range.end).toBe(focus.end);
  });

  it('makes progress on unspaced text without splitting emoji or cutting the focus', () => {
    const source = '前後中文😀';
    const focus = { start: 2, end: 4 };
    let range = { start: 0, end: source.length };
    while (range.start < focus.start || range.end > focus.end) {
      const next = popupContextShrinkOverflow(source, range, focus);
      expect(next.end - next.start).toBeLessThan(range.end - range.start);
      expect(next.start).toBeLessThanOrEqual(focus.start);
      expect(next.end).toBeGreaterThanOrEqual(focus.end);
      range = next;
    }
    expect(source.slice(range.start, range.end)).toBe('中文');
    expect(popupContextShrinkOverflow(source, range, focus)).toEqual(range);
  });
});

describe('full selection source range',()=>{
  it('highlights por mi cuenta rather than the nearby pues',()=>{
    const source='En el pasado. Pues trabajé por mi cuenta.';
    const selected = popupSelectionContext(source,'por mi cuenta',source.indexOf('por mi cuenta'),'es');
    expect(selected.text).toBe('Pues trabajé por mi cuenta.');
    expect(selected.text.slice(selected.range?.start,selected.range?.end)).toBe('por mi cuenta');
  });
  it('preserves the exact repeated selection occurrence',()=>{
    const source='Unos cuantos llegaron, y unos cuantos regresaron.';
    const selected = popupSelectionContext(source,'unos cuantos',source.indexOf('unos cuantos',1),'es');
    expect(selected.range).toEqual({start:25,end:37});
  });
  it('does not highlight unrelated text if the selection cannot be verified',()=>{
    expect(popupSelectionContext('Pues trabajé solo.','por mi cuenta',0,'es').range).toBeUndefined();
  });
});
