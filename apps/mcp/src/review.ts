import {randomUUID,createHash} from 'node:crypto';
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {z} from 'zod/v4';
import {newCard,rate,isDue, type FsrsCard, type SrsRating} from '../../../packages/utils/src/fsrs-scheduler';
const fixtures=[
 {id:'es-1',target:'brújula',context:'Usamos una brújula para orientarnos en el bosque.',choices:['compass','lantern','map','basket'],correct:0,aliases:['compass','a compass']},
 {id:'es-2',target:'huella',context:'Encontramos una huella en la arena.',choices:['wave','footprint','cloud','pebble'],correct:1,aliases:['footprint','a footprint','track','a track']},
 {id:'es-3',target:'despejar',context:'El viento ayudó a despejar el cielo.',choices:['to darken','to paint','to clear','to count'],correct:2,aliases:['clear','to clear','clear up','to clear up']},
 {id:'es-4',target:'amanecer',context:'Salimos de casa al amanecer.',choices:['dawn','midnight','rainfall','sunset'],correct:0,aliases:['dawn','sunrise','daybreak']},
 {id:'es-5',target:'entorno',context:'Aprendió a observar su entorno.',choices:['warning','surroundings','journey','reply'],correct:1,aliases:['surroundings','environment','setting']}
];
type Lane='demo'|'qa';
type Feedback={preparedAt:number;correct:boolean|null;answer:string;submitted:string;assessment:string;ratingOptions:SrsRating[]};
type Receipt={saved:true;cardId:string;rating:SrsRating;ratingId:string;reviewedAt:number;nextDueAt:string;remaining:number};
type Session={id:string;deck:string[];index:number;feedback:Record<string,Feedback>;receipts:Record<string,Receipt>};
export type State={cardStates:Record<string,FsrsCard>;session?:Session};
export interface Store {load(lane:Lane):Promise<{data:State;etag:string}|null>; save(lane:Lane,state:State,etag:string|null):Promise<boolean>; reserveRating(lane:Lane,sessionId:string,cardId:string,rating:SrsRating):Promise<SrsRating>;}
const laneSchema=z.enum(['demo','qa']).default('demo').describe('demo for interactive learner test; qa for automated synthetic tests');
const langSchema=z.literal('es').default('es');
const ratingSchema=z.enum(['again','hard','good','easy']);
const sessionSchema=z.string().uuid();
const cardSchema=z.enum(['es-1','es-2','es-3','es-4','es-5']);
const textResult=(value:Record<string,unknown>)=>({content:[{type:'text' as const,text:JSON.stringify(value)}],structuredContent:value});
const fail=(message:string)=>({isError:true,content:[{type:'text' as const,text:message}]});
const normalize=(s:string)=>s.trim().toLowerCase().replace(/[.!?]+$/,'').replace(/\s+/g,' ');
function initial():State{return {cardStates:Object.fromEntries(fixtures.map(c=>[c.id,newCard()]))};}
function due(state:State){return fixtures.filter(c=>isDue(state.cardStates[c.id])).map(c=>c.id);}
function remaining(s:Session){return s.deck.length-s.index;}
function requireSession(state:State,id:string){if(!state.session||state.session.id!==id)throw new Error('Unknown session: start or resume review.');return state.session;}
function requireCard(s:Session,id:string){if(s.deck[s.index]!==id)throw new Error('Card is not current.');return fixtures.find(x=>x.id===id)!;}
async function read(store:Store,lane:Lane){return (await store.load(lane))?.data??initial();}
async function mutate<T>(store:Store,lane:Lane,fn:(state:State)=>{value:T;changed:boolean}):Promise<T>{
 for(let i=0;i<6;i++){
  const saved=await store.load(lane),state=saved?.data??initial();
  const out=fn(state);
  if(!out.changed)return out.value;
  if(await store.save(lane,state,saved?.etag??null))return out.value;
 }
 throw new Error('Concurrent update, retry the same tool call.');
}
function safe<T>(fn:()=>Promise<T>){return async()=>{try{return textResult(await fn() as Record<string,unknown>);}catch(e){return fail(e instanceof Error?e.message:'Review tool failed.');}}}
export function createReviewServer(store:Store){
 const server=new McpServer({name:'language-player-synthetic-review',version:'0.1.0'});
 server.registerTool('get_review_summary',{description:'Summarize synthetic Spanish review deck. Do not call for real learner data.',inputSchema:{lane:laneSchema,language:langSchema},annotations:{readOnlyHint:true}},async({lane})=>safe(async()=>{const state=await read(store,lane);return {language:'es',total:fixtures.length,due:due(state).length,sessionId:state.session?.id??null,nextDueAt:new Date(Math.min(...Object.values(state.cardStates).map(c=>c.due))).toISOString(),synthetic:true};})());
 server.registerTool('start_review',{description:'Start or resume a synthetic review deck. Same lane resumes current session.',inputSchema:{lane:laneSchema,language:langSchema},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},async({lane})=>safe(()=>mutate(store,lane,state=>{
  if(state.session&&remaining(state.session)>0)return {value:{sessionId:state.session.id,remaining:remaining(state.session),synthetic:true},changed:false};
  state.session={id:randomUUID(),deck:due(state),index:0,feedback:{},receipts:{}};
  return {value:{sessionId:state.session.id,remaining:remaining(state.session),synthetic:true},changed:true};
 }))());
 server.registerTool('get_review_card',{description:'Get the current card, first read target word, then slowly read context. Choices only on request. Never reveal the answer before an attempt.',inputSchema:{lane:laneSchema,sessionId:sessionSchema},annotations:{readOnlyHint:true}},async({lane,sessionId})=>safe(async()=>{
 const state=await read(store,lane),s=requireSession(state,sessionId);
 if(!remaining(s))return {done:true,remaining:0,nextDueAt:new Date(Math.min(...Object.values(state.cardStates).map(c=>c.due))).toISOString()};
 const card=requireCard(s,s.deck[s.index]);return {cardId:card.id,target:card.target,context:card.context,choices:card.choices,source:'Original synthetic example',remaining:remaining(s)};
 })());
 server.registerTool('submit_review_answer',{description:'Reveal feedback after the learner attempts an answer. Exact choices and aliases graded automatically; use agent judgment for free-form answers.',inputSchema:{lane:laneSchema,sessionId:sessionSchema,cardId:cardSchema,answer:z.string().trim().min(1).max(120)},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},async({lane,sessionId,cardId,answer})=>safe(()=>mutate(store,lane,state=>{
 const s=requireSession(state,sessionId),prior=s.feedback[cardId];
 if(prior){if(normalize(prior.submitted)!==normalize(answer))throw new Error('Answer already submitted; use its feedback.');return {value:prior,changed:false};}
 const c=requireCard(s,cardId),n=normalize(answer),selected=/^[a-d]$/.test(n)?n.charCodeAt(0)-97:c.choices.indexOf(n),correct=c.aliases.includes(n)||selected===c.correct;
 const feedback:Feedback={preparedAt:Date.now(),correct:correct?true:selected>=0?false:null,answer:c.choices[c.correct],submitted:answer,assessment:correct?'correct':selected>=0?'incorrect':'Assess free-form answer against the definition.',ratingOptions:['again','hard','good','easy']};
 s.feedback[cardId]=feedback;return {value:feedback,changed:true};
 }))());
 server.registerTool('rate_review_card',{description:'Record explicit recall rating with shared Language Player FSRS. Duplicate identical calls return original receipt; conflicting repeats are rejected.',inputSchema:{lane:laneSchema,sessionId:sessionSchema,cardId:cardSchema,rating:ratingSchema},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}},async({lane,sessionId,cardId,rating})=>safe(async()=>{
 const pre=await read(store,lane),before=requireSession(pre,sessionId);
 const existing=before.receipts[cardId];if(existing){if(existing.rating!==rating)throw new Error('Already rated differently; no change made.');return existing;}
 requireCard(before,cardId);if(!before.feedback[cardId])throw new Error('Submit an answer before rating.');
 const reserved=await store.reserveRating(lane,sessionId,cardId,rating);if(reserved!==rating)throw new Error('Already rated differently; no change made.');
 return mutate(store,lane,state=>{
 const s=requireSession(state,sessionId),prior=s.receipts[cardId];
 if(prior){if(prior.rating!==rating)throw new Error('Already rated differently; no change made.');return {value:prior,changed:false};}
 requireCard(s,cardId);if(!s.feedback[cardId])throw new Error('Submit an answer before rating.');
 const reviewedAt=s.feedback[cardId].preparedAt,scheduled=rate(state.cardStates[cardId],rating,reviewedAt);
 state.cardStates[cardId]=scheduled;s.index++;
 const receipt:Receipt={saved:true,cardId,rating,ratingId:createHash("sha256").update(sessionId+":"+cardId).digest("hex"),reviewedAt,nextDueAt:new Date(scheduled.due).toISOString(),remaining:remaining(s)};
 s.receipts[cardId]=receipt;return {value:receipt,changed:true};
 });})());
 return server;
}

/** Safe display snapshot: the answer is exposed only after submission. */
export function getDisplaySnapshot(state:State) {
 const s=state.session;
 if(!s)return {status:'idle' as const};
 if(!remaining(s))return {status:'complete' as const,remaining:0};
 const c=requireCard(s,s.deck[s.index]), feedback=s.feedback[c.id];
 return {status:'review' as const,cardId:c.id,target:c.target,context:c.context,choices:c.choices,remaining:remaining(s),...(feedback?{feedback:{answer:feedback.answer,correct:feedback.correct,submitted:feedback.submitted}}:{})};
}
