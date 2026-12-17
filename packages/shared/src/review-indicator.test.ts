import { describe, expect, it } from 'vitest';
import { getReviewIndicatorState } from './review-indicator';

describe('getReviewIndicatorState', () => {
  it('shows only the colors that have due cards, in blue-red-green order', () => {
    expect(getReviewIndicatorState({ newCount: 1, againCount: 0, reviewCount: 2 })).toEqual({
      dots: ['new', 'review'],
      dimmed: false,
    });
    expect(getReviewIndicatorState({ newCount: 0, againCount: 3, reviewCount: 0 })).toEqual({
      dots: ['learning'],
      dimmed: false,
    });
    expect(getReviewIndicatorState({ newCount: 2, againCount: 3, reviewCount: 4 })).toEqual({
      dots: ['new', 'learning', 'review'],
      dimmed: false,
    });
  });

  it('is dimmed only when every due count is zero', () => {
    expect(getReviewIndicatorState({ newCount: 0, againCount: 0, reviewCount: 0 })).toEqual({
      dots: [],
      dimmed: true,
    });
  });
});
