import { describe, expect, it } from 'vitest';
import {
  assembleLevelTestChoices,
  buildLevelTestChoicesPrompt,
  levelTestNeedsModelKey,
  parseLevelTestChoices,
  validateLevelTestChoices,
} from './level-test-choices';

const REQUEST = {
  head: 'calme',
  pos: 'noun',
  band: 4,
  definition: 'calm',
  l2Name: 'French',
  l1Name: 'English',
  l1Code: 'en',
};

describe('prompt', () => {
  it('asks for confounders only when the L1 is English (the app owns the key)', () => {
    const prompt = buildLevelTestChoicesPrompt(REQUEST);
    expect(prompt).toContain('"confounders"');
    expect(prompt).not.toContain('"correct"');
    expect(prompt).toContain('Word: calme');
    expect(prompt).toContain('Its definition: calm');
  });

  it('also asks for the key when the L1 is not English', () => {
    const prompt = buildLevelTestChoicesPrompt({ ...REQUEST, l1Code: 'zh-Hans', l1Name: 'Chinese' });
    expect(prompt).toContain('"correct"');
    expect(levelTestNeedsModelKey('zh-Hans')).toBe(true);
    expect(levelTestNeedsModelKey('en')).toBe(false);
  });

  it('carries a rejection reason into the retry', () => {
    const prompt = buildLevelTestChoicesPrompt(REQUEST, 'two options are identical');
    expect(prompt).toContain('two options are identical');
    expect(prompt).toContain('different set');
  });

  it('does not offer the placeholder POS from a banded index', () => {
    const prompt = buildLevelTestChoicesPrompt({ ...REQUEST, pos: 'other' });
    expect(prompt).not.toContain('(other)');
  });
});

describe('parsing', () => {
  it('reads a JSON object out of prose or a fenced block', () => {
    expect(parseLevelTestChoices('{"confounders":["a","b","c"]}').confounders).toHaveLength(3);
    expect(
      parseLevelTestChoices('Here:\n```json\n{"correct":"x","confounders":["a","b","c"]}\n```')
        .correct,
    ).toBe('x');
  });

  it('returns no confounders for garbage', () => {
    expect(parseLevelTestChoices('not json')).toEqual({ confounders: [] });
  });
});

describe('validation', () => {
  const confounders = ['a state of noisy confusion', 'a small boat', 'to polish metal'];

  it('accepts three distinct plausible confounders', () => {
    expect(
      validateLevelTestChoices({ correct: 'calm and quiet', confounders, head: 'calme' }).ok,
    ).toBe(true);
  });

  it('rejects a duplicate of the key', () => {
    expect(
      validateLevelTestChoices({
        correct: 'a small boat',
        confounders,
        head: 'calme',
      }),
    ).toMatchObject({ ok: false, reason: 'two options are identical' });
  });

  it('rejects a confounder that contains the key', () => {
    expect(
      validateLevelTestChoices({
        correct: 'quiet',
        confounders: ['very quiet indeed', 'a small boat', 'to polish metal'],
        head: 'calme',
      }),
    ).toMatchObject({ ok: false, reason: 'a confounder overlaps the correct answer' });
  });

  it('rejects a key that is the unique longest option', () => {
    expect(
      validateLevelTestChoices({
        correct: 'a long and unusually precise definition of the word',
        confounders: ['a boat', 'a cat', 'a rug'],
        head: 'calme',
      }),
    ).toMatchObject({ ok: false, reason: 'the correct answer is the longest option' });
  });

  it('rejects an option that repeats the word', () => {
    expect(
      validateLevelTestChoices({
        correct: 'calm and quiet',
        confounders: ['calme as a noun', 'a small boat', 'to polish metal'],
        head: 'calme',
      }),
    ).toMatchObject({ ok: false, reason: 'an option repeats the word' });
  });

  it('accepts two-character Chinese definitions as complete options', () => {
    expect(
      validateLevelTestChoices({
        correct: '记者',
        confounders: ['编辑', '律师', '翻译'],
        head: 'journaliste',
      }).ok,
    ).toBe(true);
  });

  it('still rejects a one-character Chinese fragment', () => {
    expect(
      validateLevelTestChoices({
        correct: '记者',
        confounders: ['编', '律师', '翻译'],
        head: 'journaliste',
      }),
    ).toMatchObject({ ok: false, reason: 'an option is too short' });
  });

  it('rejects the wrong number of confounders', () => {
    expect(
      validateLevelTestChoices({ correct: 'calm', confounders: ['a boat'], head: 'calme' }),
    ).toMatchObject({ ok: false, reason: 'expected 3 confounders' });
  });
});

describe('assembly', () => {
  it('shuffles four options and marks exactly one as the key', () => {
    const { choices, correctChoiceId } = assembleLevelTestChoices('silver', [
      'a boat',
      'a cat',
      'a rug',
    ]);
    expect(choices).toHaveLength(4);
    expect(choices.map((choice) => choice.text)).toContain('silver');
    expect(choices.filter((choice) => choice.id === correctChoiceId)).toHaveLength(1);
    expect(choices.find((choice) => choice.id === correctChoiceId)?.text).toBe('silver');
  });
});
