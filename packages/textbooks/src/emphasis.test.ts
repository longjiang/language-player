import { describe, expect, it } from 'vitest';
import { emphasisRanges, stripEmphasis } from './emphasis';

describe('emphasisRanges', () => {
  it('strips the markers and reports the bold span in the stripped text', () => {
    const { text, formats } = emphasisRanges('可以用**那/就/那就……吧**：');
    expect(text).toBe('可以用那/就/那就……吧：');
    expect(formats).toEqual([{ type: 'bold', start: 3, end: 12 }]);
    // The offsets address `text`, so the emphasized run is exactly the key phrase.
    expect(text.slice(3, 12)).toBe('那/就/那就……吧');
  });

  it('handles several spans and an empty string', () => {
    const { text, formats } = emphasisRanges('**要不**，还便宜一些：**等一下**、**我看看**');
    expect(text).toBe('要不，还便宜一些：等一下、我看看');
    expect(formats.map((f) => text.slice(f.start, f.end))).toEqual(['要不', '等一下', '我看看']);
    expect(emphasisRanges('')).toEqual({ text: '', formats: [] });
  });

  it('leaves an unpaired marker in the text instead of deleting it', () => {
    // Dropping it would silently remove what the author typed and nothing would report it.
    const { text, formats } = emphasisRanges('先说 **没有闭合');
    expect(text).toBe('先说 **没有闭合');
    expect(formats).toEqual([]);
  });

  it('drops an empty pair without making a zero-length range', () => {
    const { text, formats } = emphasisRanges('a****b');
    expect(text).toBe('ab');
    expect(formats).toEqual([]);
  });

  it('is a no-op for plain text', () => {
    const { text, formats } = emphasisRanges('这班车没有商务座了。');
    expect(text).toBe('这班车没有商务座了。');
    expect(formats).toEqual([]);
  });

  it('stripEmphasis returns the same text', () => {
    expect(stripEmphasis('现在，**按照** ➏ 分析。')).toBe('现在，按照 ➏ 分析。');
  });
});
