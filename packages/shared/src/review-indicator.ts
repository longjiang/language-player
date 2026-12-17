/**
 * Presence-only review indicator shared by the web and mobile header buttons
 * (SPEC-066). The counts are the same Anki due-today counts the review page
 * renders; the header only needs to know which colors are present.
 */
export type ReviewIndicatorDot = 'new' | 'learning' | 'review';

export interface ReviewIndicatorCounts {
  newCount: number;
  againCount: number;
  reviewCount: number;
}

export interface ReviewIndicatorState {
  /** Present dots, in the review page's blue → red → green order. */
  dots: ReviewIndicatorDot[];
  /** True when no due cards remain in any color. */
  dimmed: boolean;
}

export function getReviewIndicatorState(counts: ReviewIndicatorCounts): ReviewIndicatorState {
  const dots: ReviewIndicatorDot[] = [];
  if (counts.newCount > 0) dots.push('new');
  if (counts.againCount > 0) dots.push('learning');
  if (counts.reviewCount > 0) dots.push('review');
  return { dots, dimmed: dots.length === 0 };
}
