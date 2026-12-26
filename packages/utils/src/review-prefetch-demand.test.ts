import {describe,expect,it} from 'vitest';
import {nextReviewPrefetchKind,type TestQuestionKind,type ReviewMode} from './srs-test-mode';
const active={
  active:true,intent:true,rated:false,currentMode:'choose' as ReviewMode,nextMode:'choose' as ReviewMode,
  currentKinds:['pronunciation','definition'] as TestQuestionKind[],
  nextKinds:['pronunciation','definition'] as TestQuestionKind[],
  slots:[{kind:'pronunciation' as TestQuestionKind,status:'ready'},{kind:'definition' as TestQuestionKind,status:'ready'}]
};
describe('review prefetch demand',()=>{
  it('never prefetches on bare review reveal, hidden/focus loss, rated or recall',()=>{
    expect(nextReviewPrefetchKind({...active,intent:false})).toBeUndefined();
    expect(nextReviewPrefetchKind({...active,active:false})).toBeUndefined();
    expect(nextReviewPrefetchKind({...active,rated:true})).toBeUndefined();
    expect(nextReviewPrefetchKind({...active,currentMode:'recall'})).toBeUndefined();
    expect(nextReviewPrefetchKind({...active,nextMode:'spell'})).toBeUndefined();
  });
  it('waits until the last current choice question is ready and returns only next first kind',()=>{
    expect(nextReviewPrefetchKind({...active,slots:[active.slots[0]!]})).toBeUndefined();
    expect(nextReviewPrefetchKind({...active,slots:[active.slots[0]!,{...active.slots[1]!,status:'loading'}]})).toBeUndefined();
    expect(nextReviewPrefetchKind(active)).toBe('pronunciation');
  });
});
