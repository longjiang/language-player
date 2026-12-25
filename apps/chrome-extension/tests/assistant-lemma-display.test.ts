import {describe,expect,it} from 'vitest';
import {assistantReplyDisplayText} from '../src/ai-chat';
describe('extension Explain presentation',()=>{
  it('conceals only the leading machine metadata from rendered/copied assistant text; preserves raw reply',()=>{
    const reply='LEMMA: chino | noun\nA Chinese person.';
    expect(assistantReplyDisplayText('assistant',reply)).toBe('A Chinese person.');
    expect(reply).toBe('LEMMA: chino | noun\nA Chinese person.');
    expect(assistantReplyDisplayText('user',reply)).toBe(reply);
    const body='Here is the explanation.\nLEMMA: quoted example';
    expect(assistantReplyDisplayText('assistant',body)).toBe(body);
  });
  it('suppresses partial leading protocol metadata during streaming without hiding ordinary text',()=>{
    expect(assistantReplyDisplayText('assistant','LEM',true)).toBe('');
    expect(assistantReplyDisplayText('assistant','LEMMA: chino | noun',true)).toBe('');
    expect(assistantReplyDisplayText('assistant','An explanation',true)).toBe('An explanation');
  });
});
