import { expect, it } from 'vitest';
import { captureReviewAnswerSnapshot, matchingReviewAnswer, type ReviewAnswerPresentation } from './review-answer-snapshot';

it('keeps completed choices, skipped positions, spelling and recommendation without restarting', () => {
  const answers = new Array<{ answer: string; correct: boolean }>(2);
  answers[1] = { answer: 'belt', correct: true };
  const state: ReviewAnswerPresentation<string, { answer: string; correct: boolean }, string> = {
    mode: 'choose', slots: ['skipped', 'ready'], answers, questionIndex: 1, answered: true, selected: 'belt', correct: true, scores: [3], spellText: 'belt', spellSubmitted: true,
    spellResult: { correct: true, submitted: 'belt', answer: 'belt' }, suggestedRating: 'good', evidence: 'correctness-only',
  };
  const snapshot = captureReviewAnswerSnapshot('owner|en|es', 'card', state);
  state.answers.length = 0;
  state.slots.length = 0;
  const restored = matchingReviewAnswer(snapshot, 'owner|en|es', 'card');
  expect(restored).toMatchObject({ mode: 'choose', slots: ['skipped', 'ready'], questionIndex: 1, suggestedRating: 'good', spellResult: { submitted: 'belt' } });
  expect(restored?.answers[1]).toEqual({ answer: 'belt', correct: true });
  expect(0 in restored!.answers).toBe(false);
  expect(matchingReviewAnswer(snapshot, 'other|en|es', 'card')).toBeNull();
  expect(matchingReviewAnswer(snapshot, 'owner|en|fr', 'card')).toBeNull();
  expect(matchingReviewAnswer(snapshot, 'owner|en|es', 'other-card')).toBeNull();
});
