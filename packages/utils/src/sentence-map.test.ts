import { readerContextTranslation } from './sentence-map';
import { describe, expect, it } from 'vitest';
import { buildSentenceMap, segmentSentences, sentenceIndexAt } from './sentence-map';

describe('segmentSentences', () => {
  it('splits on sentence-final punctuation, keeping closers attached', () => {
    const text = 'Hello world. How are you? "Fine!"';
    const ranges = segmentSentences(text);
    expect(ranges.map((r) => r.start)).toEqual([0, 12, 25]);
    expect(text.slice(ranges[0]!.start, ranges[0]!.end)).toBe('Hello world.');
    // Segments start right after the punctuation run, so the inter-sentence
    // space is the next segment's leading char (web behavior).
    expect(text.slice(ranges[1]!.start, ranges[1]!.end)).toBe(' How are you?');
    expect(text.slice(ranges[2]!.start, ranges[2]!.end)).toBe(' "Fine!"');
  });

  it('handles CJK punctuation', () => {
    const text = '今日は暑い。明日はどうだろう？';
    const ranges = segmentSentences(text);
    expect(ranges).toHaveLength(2);
    expect(text.slice(ranges[0]!.start, ranges[0]!.end)).toBe('今日は暑い。');
    expect(text.slice(ranges[1]!.start, ranges[1]!.end)).toBe('明日はどうだろう？');
  });

  it('does not split on decimal points or abbreviations', () => {
    const ranges = segmentSentences('Pi is 3.14. Dr. Smith arrived. No, wait.');
    // "3.14" and "Dr." must not end a sentence.
    expect(ranges).toHaveLength(3);
  });

  it('covers the whole string including a final segment without punctuation', () => {
    const text = 'First sentence. Second without end';
    const ranges = segmentSentences(text);
    expect(ranges).toHaveLength(2);
    expect(text.slice(ranges[1]!.start, ranges[1]!.end)).toBe(' Second without end');
  });
});

describe('buildSentenceMap', () => {
  it('aligns 1:1 when sentence counts match', () => {
    const map = buildSentenceMap('Alpha. Beta.', 'One. Two.');
    expect(map).not.toBeNull();
    expect(map!.pairs).toHaveLength(2);
  });

  it('aligns proportionally when counts differ (LLM merges/splits)', () => {
    const map = buildSentenceMap('Alpha. Beta. Gamma.', 'One. Two.');
    expect(map).not.toBeNull();
    expect(map!.pairs).toHaveLength(3);
    for (const p of map!.pairs) {
      expect(p.tr.start).toBeGreaterThanOrEqual(0);
      expect(p.tr.end).toBeLessThanOrEqual(9);
    }
  });

  it('returns null for empty/parse-failed input', () => {
    expect(buildSentenceMap('', 'X. Y.')).toBeNull();
    expect(buildSentenceMap('A. B.', '')).toBeNull();
  });
});

describe('sentenceIndexAt', () => {
  const text = 'First sentence here. Second sentence there. Third!';
  const map = buildSentenceMap(text, 'Première phrase ici. Deuxième phrase là. Troisième !');

  it('maps a char position to its containing sentence', () => {
    expect(sentenceIndexAt(map!, text.indexOf('Second'))).toBe(1);
    expect(sentenceIndexAt(map!, 0)).toBe(0);
    expect(sentenceIndexAt(map!, text.length - 1)).toBe(2);
  });

  it('returns null for positions outside all sentences', () => {
    expect(sentenceIndexAt(map!, -1)).toBeNull();
    expect(sentenceIndexAt(map!, text.length + 5)).toBeNull();
  });
});

describe('buildSentenceMap with hard line breaks', () => {
  // The block from the bug report: a book catalogue entry whose four lines
  // carry no sentence-final punctuation at all.
  const L2 = 'Artémis avec une biche\n125-100 AEC\nMarbre\nMusée archéologique de Délos';
  const TR = '阿尔忒弥斯与一只母鹿\n公元前125-100年\n大理石\n提洛岛考古博物馆';

  it('pairs each L2 line with its own translation line', () => {
    const map = buildSentenceMap(L2, TR)!;
    expect(map).not.toBeNull();
    expect(map.pairs).toHaveLength(4);

    const trLine = (i: number) => TR.split('\n')[i]!;
    for (let line = 0; line < 4; line++) {
      // The first character of each L2 line (after the first) is the line's
      // start, i.e. right after the previous break.
      const l2LineStart = L2.split('\n').slice(0, line).reduce((n, l) => n + l.length + 1, 0);
      const idx = sentenceIndexAt(map, l2LineStart)!;
      const pair = map.pairs[idx]!;
      // Exactly the line's text — the trailing break is NOT part of the
      // highlight target (it would paint past the last glyph).
      expect(TR.slice(pair.tr.start, pair.tr.end)).toBe(trLine(line));
    }
  });

  it('keeps the translation segments covering the whole text, breaks included', () => {
    const map = buildSentenceMap(L2, TR)!;
    // Concatenating the segments must reproduce the translation exactly, so a
    // renderer that renders one span per segment reproduces the breaks.
    const rebuilt = map.tr.map((r) => TR.slice(r.start, r.end)).join('');
    expect(rebuilt).toBe(TR);
  });

  it('aligns sentences per line, not across the whole block', () => {
    const l2 = 'Première ligne. Deuxième phrase\nTroisième ligne.';
    const tr = '第一行。第二句\n第三行。';
    const map = buildSentenceMap(l2, tr)!;
    // Line 2's sentence must pair with the translation's SECOND line, even
    // though it is sentence index 2 in the block.
    const line2Start = l2.indexOf('Troisième');
    const pair = map.pairs[sentenceIndexAt(map, line2Start)!]!;
    expect(tr.slice(pair.tr.start, pair.tr.end).trim()).toBe('第三行。');
  });

  it('still produces valid pairs when line counts differ', () => {
    // Trailing break on one side only (an older cached translation).
    const map = buildSentenceMap('un\ndeux\ntrois', '一\n二\n三\n')!;
    expect(map.pairs).toHaveLength(3);
    for (const p of map.pairs) {
      expect(map.tr.some((r) => r.start === p.tr.start)).toBe(true);
    }
  });
});

describe('readerContextTranslation', () => {
  const source = 'La corona cambió de manos. La corona volvió a cambiar.';
  const translated = 'The crown changed hands. The crown changed hands again.';

  it('reuses the highlighted translation of the tapped occurrence', () => {
    expect(readerContextTranslation(source, translated, source.indexOf('corona'))).toBe('The crown changed hands.');
    expect(readerContextTranslation(source, translated, source.lastIndexOf('corona'))).toBe('The crown changed hands again.');
  });

  it('uses the saved block if alignment is missing and preserves pending state', () => {
    expect(readerContextTranslation(source, translated, undefined)).toBe(translated);
    expect(readerContextTranslation(source, translated, -1)).toBe(translated);
    expect(readerContextTranslation(source, null, 2)).toBeNull();
    expect(readerContextTranslation(source, undefined, 2)).toBeUndefined();
  });
});
