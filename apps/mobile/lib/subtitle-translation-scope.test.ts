import {expect,it} from 'vitest';
import {subtitleTranslationInput} from './subtitle-translation-scope';
it('caps legacy free translation input before batch scheduling; Pro keeps original range',()=>{
  const lines=Array.from({length:30},(_,i)=>({starttime:i,l2Line:`source ${i}`,l1Line:''}));
  expect(subtitleTranslationInput(lines,false)).toEqual(lines.slice(0,10).map(l=>({starttime:l.starttime,line:l.l2Line})));
  expect(subtitleTranslationInput(lines,true)).toHaveLength(30);
});
