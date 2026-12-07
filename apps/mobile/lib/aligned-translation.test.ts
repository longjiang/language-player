import { describe, expect, it } from 'vitest';
import { lineOffsets } from './aligned-translation';

describe('lineOffsets', () => {
  it('maps a single line to the full text range', () => {
    expect(lineOffsets('hello world', [{ text: 'hello world' }])).toEqual([
      { start: 0, end: 11 },
    ]);
  });

  it('maps sequential wrapped lines, skipping the whitespace dropped at breaks', () => {
    const text = 'The quick brown fox jumps over the lazy dog.';
    const lines = [
      { text: 'The quick brown fox ' }, // trailing space dropped by layout
      { text: 'jumps over the lazy ' },
      { text: 'dog.' },
    ];
    expect(lineOffsets(text, lines)).toEqual([
      { start: 0, end: 19 },
      { start: 20, end: 39 },
      { start: 40, end: 44 },
    ]);
  });

  it('maps lines split at a newline', () => {
    const text = 'line one\nline two';
    expect(lineOffsets(text, [{ text: 'line one' }, { text: 'line two' }])).toEqual([
      { start: 0, end: 8 },
      { start: 9, end: 17 },
    ]);
  });

  it('skips whitespace-only lines without advancing', () => {
    const text = 'aaa bbb';
    expect(lineOffsets(text, [{ text: 'aaa' }, { text: ' ' }, { text: 'bbb' }])).toEqual([
      { start: 0, end: 3 },
      { start: 3, end: 3 },
      { start: 4, end: 7 },
    ]);
  });

  it('falls back to a positional slice when a line text cannot be matched', () => {
    const text = 'abcdef';
    // "xy" appears nowhere; falls back to the current position with the
    // same length so offsets stay monotonic.
    expect(lineOffsets(text, [{ text: 'xy' }, { text: 'def' }])).toEqual([
      { start: 0, end: 2 },
      { start: 3, end: 6 },
    ]);
  });

  it('handles repeated words without re-matching earlier occurrences', () => {
    const text = 'la la land';
    expect(lineOffsets(text, [{ text: 'la ' }, { text: 'la ' }, { text: 'land' }])).toEqual([
      { start: 0, end: 2 },
      { start: 3, end: 5 },
      { start: 6, end: 10 },
    ]);
  });

  it('keeps offsets indexing the unindented text when the first line carries the indent', () => {
    // The side-by-side translation mirrors a book paragraph's first-line indent
    // by measuring its wrapping probe WITH a leading ideographic space
    // (U+3000), so the probe's first line text starts with that space. The
    // offsets slice the unindented translation, so line 0 must still map to
    // [0, cut) and the rendered row re-adds the indent itself.
    const text = '他们对塞西尔命运所知的那一点点，让我不堪重负。';
    const cut = 14;
    const lines = [{ text: `\u3000${text.slice(0, cut)}` }, { text: text.slice(cut) }];
    expect(lineOffsets(text, lines)).toEqual([
      { start: 0, end: cut },
      { start: cut, end: text.length },
    ]);
  });

  it('maps hard-break lines to ranges that exclude the breaks', () => {
    // A block's hard line breaks are structure (SPEC-087 §3, SPEC-006): the
    // backend returns the translation with the same lines, RN's Text breaks at
    // each '\n' and its layout reports one line per hard line WITHOUT the
    // break. Each row must slice exactly its own line's text, so the breaks
    // never end up inside a rendered row (they are the row boundaries).
    const text = '阿尔忒弥斯与一只母鹿\n公元前125-100年\n大理石';
    const lines = [
      { text: '阿尔忒弥斯与一只母鹿' },
      { text: '公元前125-100年' },
      { text: '大理石' },
    ];
    const offsets = lineOffsets(text, lines);
    expect(offsets.map((o) => text.slice(o.start, o.end))).toEqual([
      '阿尔忒弥斯与一只母鹿',
      '公元前125-100年',
      '大理石',
    ]);
    // Each row's range stops before its break, so the break stays a row
    // boundary rather than text inside a row.
    for (const offset of offsets) {
      expect(text[offset.end] === undefined || text[offset.end] === '\n').toBe(true);
    }
  });
});
