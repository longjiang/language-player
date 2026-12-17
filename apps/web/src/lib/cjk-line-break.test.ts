import { describe, expect, it } from 'vitest';
import { canBreakBetweenHan } from './cjk-line-break';

describe('canBreakBetweenHan', () => {
  it('allows an explicit break between two Han characters', () => {
    expect(canBreakBetweenHan('再', '说')).toBe(true);
    expect(canBreakBetweenHan('赶来', '心里')).toBe(true);
    expect(canBreakBetweenHan('里', '心')).toBe(true);
  });

  it('leaves punctuation boundaries to the browser kinsoku rules', () => {
    expect(canBreakBetweenHan('来', '，')).toBe(false);
    expect(canBreakBetweenHan('，', '心')).toBe(false);
    expect(canBreakBetweenHan('着', '：“')).toBe(false);
    expect(canBreakBetweenHan('：“', '曹')).toBe(false);
    expect(canBreakBetweenHan('命', '。”')).toBe(false);
  });

  it('does not insert breaks inside Latin text or at empty boundaries', () => {
    expect(canBreakBetweenHan('hel', 'lo')).toBe(false);
    expect(canBreakBetweenHan('iPhone', '手机')).toBe(false);
    expect(canBreakBetweenHan('手机', 'iPhone')).toBe(false);
    expect(canBreakBetweenHan('', '好')).toBe(false);
    expect(canBreakBetweenHan('好', undefined)).toBe(false);
  });
});
