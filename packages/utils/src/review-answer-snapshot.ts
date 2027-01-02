import type { ReviewMode } from './srs-test-mode';

/** Ephemeral, portable answer state. The rating/receipt itself remains in the existing SRS undo record. */
export type ReviewAnswerPresentation<Slot, Answer, Evidence = undefined> = {
  mode: ReviewMode;
  slots: Slot[];
  answers: Answer[];
  questionIndex: number;
  answered: boolean;
  selected: string | null;
  correct: boolean | null;
  scores: number[];
  spellText: string;
  spellSubmitted: boolean;
  spellResult: { correct: boolean; answer: string; submitted: string } | null;
  suggestedRating: 'again' | 'hard' | 'good' | 'easy' | null;
  evidence: Evidence;
};
export type ReviewAnswerSnapshot<T> = { scope: string; wordId: string; state: T };

export function captureReviewAnswerSnapshot<Slot, Answer, Evidence>(
  scope: string, wordId: string, state: ReviewAnswerPresentation<Slot, Answer, Evidence>,
): ReviewAnswerSnapshot<ReviewAnswerPresentation<Slot, Answer, Evidence>> {
  // Preserve sparse arrays because a skipped test may leave an unanswered slot.
  return { scope, wordId, state: { ...state, slots: state.slots.slice(), answers: state.answers.slice(), scores: state.scores.slice(), spellResult: state.spellResult ? { ...state.spellResult } : null } };
}

/** Never reveal prior answers on a different account, language pair, or card. */
export function matchingReviewAnswer<T>(snapshot: ReviewAnswerSnapshot<T> | null, scope: string, wordId: string): T | null {
  return snapshot?.scope === scope && snapshot.wordId === wordId ? snapshot.state : null;
}
