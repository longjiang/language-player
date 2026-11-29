import { describe, expect, it } from 'vitest';
import {
  ROLEPLAY_SITUATION_MAX,
  roleplayChatForBlank,
  roleplayRequirementsReady,
  roleplaySituation,
} from './roleplay';
import type { RoleplayStimulus } from './types';

const stimulus: RoleplayStimulus = {
  kind: 'roleplay',
  id: 't7',
  requirements: [
    { prompt: '你现在在哪里：', hint: '（比如，你去中国时，会在哪里下飞机？）', blankId: 'b1' },
    { prompt: '你想去哪里', blankId: 'b2' },
    { prompt: '你希望怎样的座位', blankId: 'b3' },
  ],
  chats: [
    { id: '1', label: '你是乘客，AI是售票员', studentRole: '乘客', aiRole: '售票员', blankId: 'b4' },
    { id: '2', label: '你是售票员，AI是乘客', studentRole: '售票员', aiRole: '乘客', blankId: 'b5' },
  ],
};

describe('roleplaySituation', () => {
  it('assembles one clause per requirement from the printed prompts', () => {
    expect(roleplaySituation(stimulus, { b1: '北京', b2: '上海', b3: '二等座' })).toBe(
      '你现在在哪里：北京。你想去哪里：上海。你希望怎样的座位：二等座。',
    );
  });

  it('strips emphasis markers from a prompt rather than sending them to the model', () => {
    const marked: RoleplayStimulus = {
      ...stimulus,
      requirements: [{ prompt: '**你现在在哪里**', blankId: 'b1' }],
    };
    expect(roleplaySituation(marked, { b1: '北京' })).toBe('你现在在哪里：北京。');
  });

  it('drops an unanswered requirement instead of sending an empty clause', () => {
    expect(roleplaySituation(stimulus, { b1: '北京', b2: '  ', b3: '一等座' })).toBe(
      '你现在在哪里：北京。你希望怎样的座位：一等座。',
    );
  });

  it('returns an empty string when nothing is answered', () => {
    expect(roleplaySituation(stimulus, {})).toBe('');
  });

  it('caps the scene at AI Chat’s limit', () => {
    const long = '很长的答案'.repeat(400);
    expect(roleplaySituation(stimulus, { b1: long, b2: long, b3: long }).length).toBe(
      ROLEPLAY_SITUATION_MAX,
    );
  });
});

describe('roleplayRequirementsReady', () => {
  it('needs every requirement answered', () => {
    expect(roleplayRequirementsReady(stimulus, { b1: '北京', b2: '上海', b3: '二等' })).toBe(true);
    expect(roleplayRequirementsReady(stimulus, { b1: '北京', b2: '上海', b3: '  ' })).toBe(false);
    expect(roleplayRequirementsReady(stimulus, {})).toBe(false);
  });
});

describe('roleplayChatForBlank', () => {
  it('finds the chat that owns a blank, and nothing for another blank', () => {
    expect(roleplayChatForBlank(stimulus, 'b5')?.studentRole).toBe('售票员');
    expect(roleplayChatForBlank(stimulus, 'b1')).toBeNull();
  });
});
