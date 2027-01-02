import { describe, expect, it } from 'vitest';
import { validIntent, type ReviewIntent } from './review-bridge';

describe('review answer timing contract', () => {
  it('accepts no timing or bounded measured milliseconds', () => {
    expect(validIntent({ kind: 'answer', text: 'belt' })).toBe(true);
    expect(validIntent({ kind: 'answer', text: 'belt', responseTimeMs: 0 })).toBe(true);
    expect(validIntent({ kind: 'answer', text: 'belt', responseTimeMs: 1800000 })).toBe(true);
  });
  it('rejects fabricated or malformed out-of-range protocol values', () => {
    for (const responseTimeMs of [-1, 1800001, 2.5, NaN, Infinity, '2000']) {
      expect(validIntent({ kind: 'answer', text: 'belt', responseTimeMs } as ReviewIntent)).toBe(false);
    }
    expect(validIntent({ kind: 'answer', text: 'belt', responseTimeMs: 100, extra: true } as ReviewIntent)).toBe(false);
  });
});
