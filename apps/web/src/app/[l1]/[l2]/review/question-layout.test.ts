import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('renders the web Review prompt full-width with relaxed spacing and its own separate right-aligned regeneration action', () => {
  const source = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');
  const start = source.indexOf('{/* Explicit per-test regeneration:');
  const container = source.lastIndexOf('<div', start);
  const end = source.indexOf('{slot.question.choices.map', start);
  expect(container).toBeGreaterThan(-1);
  expect(start).toBeGreaterThan(container);
  expect(end).toBeGreaterThan(start);

  const questionHeader = source.slice(container, end);
  expect(questionHeader).toContain('<div className="flex flex-col gap-1">');
  expect(questionHeader).toContain('text-base leading-relaxed font-medium text-foreground');
  expect(questionHeader).toContain("{displaySrsQuestionPrompt(slot.question, wordCtx.text, surfaceFormOf(currentCard.word, wordForm), t('review.test_definition_prompt'))}");
  expect(questionHeader).not.toContain('{slot.question.prompt}');
  expect(questionHeader).toContain('max-w-full items-center gap-1 self-end');
  expect(questionHeader).toContain('onClick={() => handleRegenerateTest(slot.kind)}');
  expect(questionHeader).toContain('disabled={rated || awaitingNext || regeneratingKind !== null}');
  expect(questionHeader).toContain('regeneratingKind === slot.kind');
  expect(questionHeader).toContain("title={t('review.regenerate_question')}");
  expect(questionHeader).toContain("{t('review.regenerate_question')}</span>");
});
