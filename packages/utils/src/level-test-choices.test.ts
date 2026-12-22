import { describe, expect, it, vi } from 'vitest';
import {
  assembleLevelTestChoices,
  LevelTestChoiceManager,
  LevelTestChoiceRejectedError,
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
    ).toMatchObject({ ok: false, reason: expect.stringContaining('the correct answer is the longest option') });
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

describe('Korean fixed-key recovery', () => {
  const request = {
    ...REQUEST, head: '제치다', pos: 'verb', band: 6, l2Name: 'Korean',
    definition: 'to croquet an opponent`s ball in another direction, take sth out of the way',
  };
  const good = ['to lift a heavy object onto one’s shoulders and carry it steadily over a short distance',
    'to fold a piece of cloth neatly along its edges before storing it away in a drawer',
    'to loosen the soil around a plant’s roots with a small hand tool before watering'];
  it('bypasses poisoned server caches on retry and preserves the original dictionary key', async () => {
    const transport = vi.fn().mockResolvedValueOnce(JSON.stringify({ confounders: ['to jump', 'to fold', 'to wash'] }))
      .mockResolvedValueOnce(JSON.stringify({ confounders: good }));
    const manager = new LevelTestChoiceManager(transport, { load: () => ({}), save: vi.fn() });
    const result = await manager.generate(request);
    expect(result.choices.find(c => c.id === result.correctChoiceId)?.text).toBe(request.definition);
    expect(transport.mock.calls[0]?.[0]).toContain('75 characters');
    expect(transport.mock.calls[0]?.[1]).toMatchObject({ cache: true });
    expect(transport.mock.calls[1]?.[0]).toContain('key 75 characters; longest wrong option');
    expect(transport.mock.calls[1]?.[1]).toMatchObject({ cache: false });
  });
  it('distinguishes a persistently unusable question from a transient transport error', async () => {
    const rejected = new LevelTestChoiceManager(vi.fn().mockResolvedValue(JSON.stringify({ confounders: ['to jump', 'to fold', 'to wash'] })), { load: () => ({}), save: vi.fn() });
    await expect(rejected.generate(request)).rejects.toBeInstanceOf(LevelTestChoiceRejectedError);
    const offline = new LevelTestChoiceManager(vi.fn().mockRejectedValue(new Error('HTTP 500')), { load: () => ({}), save: vi.fn() });
    await expect(offline.generate(request)).rejects.toThrow('HTTP 500');
  });
});
