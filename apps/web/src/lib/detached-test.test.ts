import { describe,expect,it,vi } from 'vitest';
import { detachedTest, gradeDetached, type TestSeed } from '../../../../apps/mcp/src/detached-test';
const seed=(target:string,context:string,mode:TestSeed['effectiveMode']='choose'):TestSeed=>({target,context,l1:'en',l2:'es',entry:{head:target,definitions:['wrong first dictionary sense']},forms:[target],effectiveMode:mode,wordId:'fixture',cardRevision:'a'.repeat(64),reps:2});
describe('detached uses the real shared quiz generator',()=>{
  it.each([
    ['cuarto','Hizo murales que cubrieron todo el cuarto.','room',['hall','yard','roof']],
    ['tocó','el momento que le tocó vivir','happened to',['was forced to','invented','forgot to']],
    ['desafiaban','trabajos que desafiaban la forma de los edificios convencionales','challenged',['imitated','followed','copied']],
    ['colmillos','los colmillos de los elefantes','tusks',['trunks','ears','feet']],
    ['aguantar','no estaba dispuesta a aguantar sus tonterías','tolerate',['admire','encourage','celebrate']],
  ] as const)('asks for contextual %s, not first-sense or unrelated saved words',async(word,context,answer,choices)=>{
    const generate=vi.fn(async(prompt:string)=>{expect(prompt).toContain(context);expect(prompt).not.toContain('wrong first dictionary sense');return JSON.stringify({kind:'definition',question:'What does the word mean?',correct_answer:answer,confounders:choices});});
    const q=await detachedTest(seed(word,context),0,false,{generate});
    expect(q?.correctAnswer).toBe(answer);expect(q?.public.choices).toContain(answer);expect(generate).toHaveBeenCalled();
    expect((await gradeDetached(q!.public,q!.correctAnswer,1,[],'es',answer,null))?.ratingRecommendation?.rating).toBe('good');
    expect(await gradeDetached(q!.public,q!.correctAnswer,1,[],'es','unmatched equivalent',null)).toBeNull();
  });
  it('returns no invented choices when normal generation fails',async()=>{
    const generate=vi.fn(async()=>JSON.stringify({kind:'definition',unavailable:true}));
    expect(await detachedTest(seed('solía','solía cantar'),0,false,{generate})).toBeNull();
  });
  it('reuses exact spelling and Scrabble tiles without an LLM request',async()=>{
    const generate=vi.fn(async()=>{throw Error('not needed')});
    for(const mode of ['spell','scrabble'] as const){
      const q=await detachedTest(seed('cantar','Me gusta cantar.',mode),0,false,{generate});
      expect(q?.public.maskedContext).toBe('Me gusta _____.');expect(q?.correctAnswer).toBe('cantar');
      if(mode==='scrabble')expect(q?.public.tiles?.map(t=>t.char).sort()).toEqual([...q!.correctAnswer].sort());
      expect((await gradeDetached(q!.public,q!.correctAnswer,1,[],'es','cantar',null))?.ratingRecommendation?.rating).toBe('good');
    }
    expect(generate).not.toHaveBeenCalled();
  });
  it('uses a visible-script pronunciation task before meaning in Mandarin',async()=>{
    const s={...seed('妈','这是我妈。'),l2:'zh',entry:{head:'妈',phonetic_detail:{pinyin:'mā'},definitions:['mother']}};
    const q=await detachedTest(s,0,false,{generate:async()=>JSON.stringify({kind:'pronunciation',confounders:['má','mǎ','mà','bā','pā']})});
    expect(q?.public.task).toBe('pronunciation');expect(q?.total).toBe(2);expect(q?.public.requiresVisibleScript).toBe(true);
    const meaning=await detachedTest(s,1,false,{generate:async()=>JSON.stringify({kind:'definition',question:'Meaning?',correct_answer:'mother',confounders:['father','sister','brother']})});expect(meaning?.public.task).toBe('definition');
  });
});
