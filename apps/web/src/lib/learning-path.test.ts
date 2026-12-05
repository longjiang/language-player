import { describe, expect, it } from 'vitest';
import { scaleFromSearchParams } from './learning-path';

describe('learning path URL state', () => {
  it('reads the scale from the query string, defaulting to 2025', () => {
    expect(scaleFromSearchParams(new URLSearchParams('scale=2010'))).toBe('2010');
    expect(scaleFromSearchParams(new URLSearchParams('scale=2025'))).toBe('2025');
    expect(scaleFromSearchParams(new URLSearchParams('scale=nonsense'))).toBe('2025');
    expect(scaleFromSearchParams(new URLSearchParams())).toBe('2025');
  });
});
