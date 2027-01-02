import { expect, it, vi } from 'vitest';
import { confirmedChoice, createReviewVoice, reviewTask } from './review-voice';
import { reviewIntentSchema, teachingGuide } from '../../../mcp/src/review-page-contract';
import { validIntent } from '../../../../packages/shared/src/review-bridge';
import type { ReaderSpeechCallbacks } from '@langplayer/utils';

it('distinguishes reading, meaning and phonetic tiles without asserting microphone access', () => {
  expect(reviewTask('choose','pronunciation',false,'zh')).toMatchObject({
    requiresVisibleScript:true, task:'pronunciation', microphone:false, pronunciationAssessment:false,
  });
  expect(reviewTask('choose','definition',false,'zh').task).toBe('definition');
  expect(reviewTask('scrabble',undefined,true,'zh').task).toBe('assemble-reading');
  expect(reviewTask('spell',undefined,false,'zh').task).toBe('spell');
  expect(teachingGuide).toContain('homophone');
});

it('requires an explicit unambiguous numbered choice and never folds tones', () => {
  const choices = ['mā','má','mǎ','mà'];
  expect(confirmedChoice(choices,3)).toBe('mǎ');
  expect(confirmedChoice(['shì','shì'],1)).toBeNull();
  for (const n of [0,1.5,5]) expect(confirmedChoice(choices,n)).toBeNull();
  const valid = {kind:'choice', number:2, confirmed:true, responseTimeMs:2300} as const;
  expect(validIntent(reviewIntentSchema.parse(valid))).toBe(true);
  for (const bad of [{...valid,confirmed:false},{...valid,number:0},{...valid,responseTimeMs:-1},
    {...valid,untrusted:'text'},{kind:'speak',part:'target',text:'hidden'}]) {
    expect(reviewIntentSchema.safeParse(bad).success).toBe(false);
  }
});

it('reports actual speech events and cancels only its owned system voice', () => {
  const voice = createReviewVoice();
  const cancel = vi.fn();
  let events!: ReaderSpeechCallbacks;
  const speak = vi.fn((_text:string,_l2:string,_rate:undefined,e:ReaderSpeechCallbacks) => {
    events=e;
    return {cancel,pause:()=>false,resume:()=>false};
  });
  expect(voice.play(speak,'zh','银行')).toBe(true);
  expect(speak).toHaveBeenCalledWith('银行','zh',undefined,expect.anything(),true);
  expect(voice.status()).toBe('requested');
  events.onBoundary?.(0);
  expect(voice.status()).toBe('speaking');
  voice.stop();
  events.onDone();
  expect(cancel).toHaveBeenCalledOnce();
  expect(voice.status()).toBe('idle');
  voice.play(()=>undefined,'zh','行');
  expect(voice.status()).toBe('unavailable');
  expect(voice.play(speak,'zh','')).toBe(false);
});

it('gives a distinct action for front, asynchronous readiness and terminal errors', async () => {
  const {questionStep} = await import('./review-voice');
  const question = {prompt:'Choose',choices:['b','a'],correctAnswer:'a'};
  expect(questionStep('choose',false,false,false)).toEqual({phase:'front',nextAction:'start'});
  for (const status of ['loading','retrying','ready']) {
    const pending = questionStep('choose',false,false,false,{status,question});
    expect(pending.nextAction).toBe('get_review_card');
    expect(pending).not.toHaveProperty('choices');
  }
  expect(questionStep('choose',false,true,false,{status:'ready',question})).toEqual({
    phase:'test',questionStatus:'ready',nextAction:'waitForAnswer',question:'Choose',choices:['b','a'],
  });
  expect(questionStep('choose',false,false,false,{status:'error'}).nextAction).toBe('askRetryOrSkip');
  expect(teachingGuide).toContain('kind: "start"');
});
