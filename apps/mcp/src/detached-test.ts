/** SPEC-165: server-side adapter to the same review generator and scoring used by web/mobile. */
import {
  SrsTestManager, getTestKinds, pronunciationTargetOf, pronunciationReadingOf,
  spellBlankText, scrabbleAnswerText, scrabbleFallsBackToSpell, shuffleScrabbleBlocks,
  scoreTestResult, scoreSpellResult, bestScriptSimilarity, scriptVariants, normalizeTestChoice,
  type SrsTestTransport, type ReviewMode,
} from '@langplayer/utils';
import { toSimplified, toTraditional } from '../../web/src/lib/chinese-script';

export type TestSeed = { target:string; context?:string|null; l1:string; l2:string; entry?:Record<string,unknown>; forms:string[]; effectiveMode:Exclude<ReviewMode,'mixed'>; wordId:string; cardRevision:string; reps:number };
type PublicTest = { task:string; testMode:string; question?:string; choices?:string[]; tiles?:Array<{id:number;char:string}>; maskedContext?:string|null; hint?:string; requiresVisibleScript?:boolean; questionIndex:number; questionCount:number };
export type DetachedTest = { public:PublicTest; correctAnswer:string; total:number };
export async function detachedTest(seed:TestSeed,index:number,regenerate:boolean,transport:SrsTestTransport,prefetch=false):Promise<DetachedTest|null> {
  if(!seed.target||!seed.context)return null;
  const word={forms:seed.forms,context:{form:seed.target,text:seed.context}};
  // Same dictionary entry representation used by the web review helpers.
  const entry=seed.entry as (NonNullable<Parameters<typeof pronunciationReadingOf>[0]> & {head?:string|null; definitions?:string[]}) | undefined;
  const mode=seed.effectiveMode;
  if(mode==='choose'){
    const kinds=getTestKinds(seed.l2,seed.target),kind=kinds[index];if(!kind)return null;
    if(prefetch&&kind==='pronunciation'&&!pronunciationReadingOf(entry,seed.l2))return null;
    const manager=new SrsTestManager(transport);
    const result=await manager.requestTest({cardKey:`${seed.l2}:${seed.l1}:${seed.wordId}:${seed.cardRevision}`,priority:prefetch?'prefetch':regenerate?'user':'current',input:{
      kind,wordForm:kind==='pronunciation'?pronunciationTargetOf(word,seed.target,entry):seed.target,
      context:seed.context,l1Code:seed.l1,l2Code:seed.l2,regenerate,
      pronunciation:kind==='pronunciation'?pronunciationReadingOf(entry,seed.l2):undefined,
    }});
    if(!result.ok)return null;
    const q=result.question;
    return {public:{task:kind,testMode:'choose',question:q.prompt,choices:q.choices,requiresVisibleScript:kind==='pronunciation',questionIndex:index,questionCount:kinds.length},correctAnswer:q.correctAnswer,total:kinds.length};
  }
  return spellingTask(seed,index);
}

export function spellingTask(seed:TestSeed,index:number,random?:()=>number):DetachedTest|null {
  const mode=seed.effectiveMode;
  if(!seed.target||!seed.context||(mode!=='spell'&&mode!=='scrabble'))return null;
  const word={forms:seed.forms,context:{form:seed.target,text:seed.context}};
  const entry=seed.entry as NonNullable<Parameters<typeof pronunciationReadingOf>[0]> | undefined;
  if(index!==0)return null;
  const spelling=spellBlankText(seed.context,word,seed.target,entry,seed.l2);
  if(!spelling||!seed.context.includes(spelling))return null;
  const actual=mode==='scrabble'&&!scrabbleFallsBackToSpell(seed.context,word,seed.target,entry,seed.l2)?'scrabble':'spell';
  const correctAnswer=actual==='scrabble'?scrabbleAnswerText(seed.context,word,seed.target,entry,seed.l2,spelling):spelling;
  if(!correctAnswer)return null;
  const maskedContext=seed.context.split(spelling).join('_____');
  const defs=Array.isArray(seed.entry?.definitions)?seed.entry.definitions.filter((v):v is string=>typeof v==='string').join('; '):'';
  const hint=defs && !defs.toLowerCase().includes(spelling.toLowerCase())?defs.slice(0,500):undefined;
  return {public:{task:actual,testMode:actual,maskedContext,hint,...(actual==='scrabble'?{tiles:shuffleScrabbleBlocks(correctAnswer,random)}:{}),questionIndex:0,questionCount:1},correctAnswer,total:1};
}
async function variants(text:string,l2:string){
  const base=l2.split('-')[0];if(base==='zh'||base==='yue')return [...new Set([text,await toSimplified(text),await toTraditional(text)])];return scriptVariants(text,l2);
}
export async function gradeDetached(test:PublicTest,correctAnswer:string,total:number,previous:{correct:boolean;responseTimeMs:number|null}[],l2:string,submitted:string,ms:number|null){
  let correct:boolean,rating:'again'|'hard'|'good'|'easy';
  if(test.testMode==='choose'){
    // A learner may say the actual option text or an unambiguous number. An
    // unmatched paraphrase is not automatically wrong; ask to map/confirm it.
    const choices=test.choices??[];let match=choices.find(x=>normalizeTestChoice(x)===normalizeTestChoice(submitted));
    if(!match&&/^\d+$/.test(submitted.trim()))match=choices[Number(submitted.trim())-1];if(!match)return null;
    submitted=match;correct=normalizeTestChoice(match)===normalizeTestChoice(correctAnswer);
    const all=[...previous,{correct,responseTimeMs:ms}];const time=all.every(x=>x.responseTimeMs!==null)?all.reduce((a,x)=>a+(x.responseTimeMs??0),0):null;
    rating=scoreTestResult(all.filter(x=>x.correct).length,total,time);
    return {correct,submitted,correctAnswer,ratingRecommendation:all.length===total?{basis:time===null?'correctness-only':'measured-response-time',rating,...(time===null?{}:{responseTimeMs:time})}:null,responseTimeMs:ms};
  }
  const [a,b]=await Promise.all([variants(submitted,l2),variants(correctAnswer,l2)]);
  correct=bestScriptSimilarity(a,b)>=.9;rating=scoreSpellResult(a,b,ms);
  return {correct,submitted,correctAnswer,ratingRecommendation:{basis:ms===null?'correctness-only':'measured-response-time',rating,...(ms===null?{}:{responseTimeMs:ms})},responseTimeMs:ms};
}
