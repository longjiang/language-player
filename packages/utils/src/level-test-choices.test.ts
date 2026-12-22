import { describe, expect, it, vi } from 'vitest';
import {
  assembleLevelTestChoices,
  LevelTestChoiceManager,
  LevelTestChoiceRejectedError,
  buildLevelTestVerificationPrompt,
  validateLevelTestVerification,
  levelTestChoiceCacheKey,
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
  it('asks for a parallel model-rendered key when L1 is English', () => {
    const prompt = buildLevelTestChoicesPrompt(REQUEST);
    expect(prompt).toContain('"confounders"');
    expect(prompt).toContain('"correct"');
    expect(prompt).toContain('Word: calme');
    expect(prompt).toContain('Authoritative dictionary definition (English): calm');
    expect(prompt).toContain('Prefer short, natural everyday equivalents or translations');
    expect(prompt).toContain('same compact length and grammatical format');
    expect(prompt).toContain('preserving every distinct sense and its precision');
  });

  it('also asks for the key when the L1 is not English', () => {
    const prompt = buildLevelTestChoicesPrompt({ ...REQUEST, l1Code: 'zh-Hans', l1Name: 'Chinese' });
    expect(prompt).toContain('"correct"');
    expect(levelTestNeedsModelKey('zh-Hans')).toBe(true);
    expect(levelTestNeedsModelKey('en')).toBe(true);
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

  it('rejects a conspicuously short key even when wrong options are all plausible', () => {
    expect(validateLevelTestChoices({correct:'receiver',confounders:['a person who approves a transfer','a person who records a transaction','a person who submits a payment'],head:'수취인'}).reason).toContain('shorter');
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

describe('verified parallel choices', () => {
  const request = {
    ...REQUEST, head: '수취인', pos: 'noun', band: 6, l2Name: 'Korean',
    definition: 'beneficiary, payee, receiver',
  };
  const correct = 'a person who receives a payment or benefit';
  const wrong = ['a person who sends a payment or package',
    'a person who guarantees another’s payment', 'a person who checks the records of a bank'];
  const draft = JSON.stringify({ correct, confounders: wrong });
  const response = (prompt: string, which: 'accept' | 'wrong' | 'multiple' = 'accept') => {
    const options = JSON.parse(prompt.split('Options (ID and text):\n')[1]!.split('\n')[0]!) as {id:string,text:string}[];
    const actual = options.find(option => option.text === correct)!.id;
    const other = options.find(option => option.id !== actual)!.id;
    return JSON.stringify({matchingIds: which === 'accept' ? [actual] : which === 'wrong' ? [other] : [actual,other],
      equivalent: true, wrongOptionsDefinitelyWrong: true, consistentStyle: true, noTransparentAnswerClue:true,transparentAnswerClue:"", reason: ''});
  };
  it('accepts a rewritten key only when blinded verifier independently identifies it', async () => {
    const transport = vi.fn(async (prompt: string) => prompt.startsWith('Independently') ? response(prompt) : draft);
    const save = vi.fn();
    const manager = new LevelTestChoiceManager(transport, { load: () => ({}), save });
    const result = await manager.generate(request);
    expect(result.choices.find(c => c.id === result.correctChoiceId)?.text).toBe(correct);
    expect(result.keySource).toBe('model');
    expect(transport).toHaveBeenCalledTimes(2);
    expect(transport.mock.calls[1]?.[0]).not.toContain('correctChoiceId');
    expect(save).toHaveBeenCalledOnce();
    expect(Object.keys(save.mock.calls[0]![0])[0]).toMatch(/^verified-v4:/);
    await manager.generate(request);
    expect(transport).toHaveBeenCalledTimes(2);
  });
  it('rejects a mismatched verifier key and reruns both calls without cache', async () => {
    let verifies = 0;
    const transport = vi.fn(async (prompt: string, _options: unknown) => prompt.startsWith('Independently')
      ? response(prompt, verifies++ === 0 ? 'wrong' : 'accept') : draft);
    const manager = new LevelTestChoiceManager(transport, { load: () => ({}), save: vi.fn() });
    expect((await manager.generate(request)).choices).toHaveLength(4);
    expect(transport).toHaveBeenCalledTimes(4);
    expect(transport.mock.calls[2]?.[0]).toContain('semantic verification rejected');
    expect(transport.mock.calls[2]?.[1]).toMatchObject({cache:false});
    expect(transport.mock.calls[3]?.[1]).toMatchObject({cache:false});
  });
  it('never stores a question with two plausible correct answers or a malformed verdict', async () => {
    for (const mode of ['multiple','malformed'] as const) {
      const transport = vi.fn(async (prompt: string) => prompt.startsWith('Independently')
        ? mode === 'multiple' ? response(prompt,'multiple') : '{"equivalent":true}' : draft);
      const save = vi.fn();
      const manager = new LevelTestChoiceManager(transport, { load: () => ({}), save });
      await expect(manager.generate(request)).rejects.toBeInstanceOf(LevelTestChoiceRejectedError);
      expect(transport).toHaveBeenCalledTimes(4);
      expect(save).not.toHaveBeenCalled();
    }
  });
  it('requires strict affirmative equivalence, style and unambiguous distractors', () => {
    const choices = [{id:'c0',text:'a factual phrase'}, {id:'c1',text:'an incorrect phrase'}];
    const valid = {matchingIds:['c0'],equivalent:true,wrongOptionsDefinitelyWrong:true,consistentStyle:true,noTransparentAnswerClue:true,transparentAnswerClue:"",reason:''};
    expect(validateLevelTestVerification(JSON.stringify(valid),'c0',choices).ok).toBe(true);
    for(const verdict of [{...valid,equivalent:false},{...valid,consistentStyle:false},{...valid,noTransparentAnswerClue:false},{...valid,wrongOptionsDefinitelyWrong:false},
      {...valid,equivalent:'true'}, {...valid,matchingIds:['unknown']}]) {
      expect(validateLevelTestVerification(JSON.stringify(verdict),'c0',choices).ok).toBe(false);
    }
    const prompt = buildLevelTestVerificationPrompt(request,choices);
    expect(prompt).toContain(request.definition);
    expect(prompt).not.toContain('correctChoiceId');
  });
  it('replaces a clue-bearing head immediately and does not regenerate it after prefetch',async()=>{
    const transport=vi.fn(async(prompt:string)=>prompt.startsWith('Independently')
      ? JSON.stringify({...JSON.parse(response(prompt)),transparentAnswerClue:'recognizable cognate',noTransparentAnswerClue:true})
      : draft);
    const save=vi.fn();
    const manager=new LevelTestChoiceManager(transport,{load:()=>({}),save});
    await expect(manager.generate(request)).rejects.toThrow('transparent answer clue');
    await expect(manager.generate(request)).rejects.toThrow('transparent answer clue');
    expect(transport).toHaveBeenCalledTimes(2);
    expect(save).not.toHaveBeenCalled();
  });
  it('fails closed if the verifier transport is unavailable', async () => {
    const save = vi.fn();
    const transport = vi.fn(async (prompt:string) => {
      if (prompt.startsWith('Independently')) throw new Error('HTTP 500');
      return draft;
    });
    const manager = new LevelTestChoiceManager(transport,{load:()=>({}),save});
    await expect(manager.generate(request)).rejects.toThrow('HTTP 500');
    expect(save).not.toHaveBeenCalled();
  });
  it('does not use the old unverified cached English options', async () => {
    const key = levelTestChoiceCacheKey({ l2: request.l2Name, l1:request.l1Code, head:request.head, band:request.band, correct:request.definition, pos:request.pos });
    expect(key).toContain('verified-v4:');
    const transport = vi.fn(async (prompt:string) => prompt.startsWith('Independently') ? response(prompt) : draft);
    const manager = new LevelTestChoiceManager(transport, {load:()=>({[key.replace('verified-v4:','verified-v3:')]:{choices:[],correctChoiceId:'c0'}}), save:vi.fn()});
    expect((await manager.generate(request)).choices).toHaveLength(4);
    expect(transport).toHaveBeenCalledTimes(2);
  });
});
