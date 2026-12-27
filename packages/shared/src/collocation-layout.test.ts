import { describe, expect, it } from 'vitest';
import { COLLOCATION_COLUMN_GAP, collocationColumnCount, collocationMinimumWidth } from './collocation-layout';

describe('collocation content-width layout (SPEC-148)', () => {
  it('shows two columns only when both minimum widths and the gap fit', () => {
    const threshold = 2 * collocationMinimumWidth() + COLLOCATION_COLUMN_GAP;
    expect(collocationColumnCount(0)).toBe(1);
    expect(collocationColumnCount(375)).toBe(1);
    expect(collocationColumnCount(threshold - 0.01)).toBe(1);
    expect(collocationColumnCount(threshold)).toBe(2);
    expect(collocationColumnCount(448)).toBe(2);
    expect(collocationColumnCount(1200)).toBe(2);
  });
  it('preserves room for zoom and accessibility text', () => {
    expect(collocationColumnCount(448, 1.25)).toBe(1);
    expect(collocationColumnCount(600, 1.25)).toBe(2);
    expect(collocationColumnCount(800, 2)).toBe(1);
  });
});
