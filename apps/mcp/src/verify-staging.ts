import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {newCard,rate, type SrsRating} from '../../../packages/utils/src/fsrs-scheduler';
const url=new URL('https://language-player-mcp-pilot.netlify.app/mcp');
const token=readFileSync(homedir()+'/.config/language-player-mcp-pilot/token','utf8').trim();
const transport=()=>new StreamableHTTPClientTransport(url,{requestInit:{headers:{Authorization:'Bearer '+token}}});
const init=async()=>{const c=new Client({name:'lp-staging-qa',version:'1'});await c.connect(transport());return c;};
const first=await init();
let client=first;
const invoke=async(name:string,args:Record<string,unknown>={})=>client.callTool({name,arguments:{lane:'qa',...args}});
const call=async(name:string,args:Record<string,unknown>={})=>{
 const r=await invoke(name,args);assert.ok(!r.isError,JSON.stringify(r));return r.structuredContent as Record<string,unknown>;
};
const all=await client.listTools();assert.equal(all.tools.length,5);
const summary=await call('get_review_summary');assert.ok(Number(summary.due)>0);
const session=await call('start_review');const sessionId=session.sessionId;
await client.close(); client=await init();assert.equal((await call('start_review')).sessionId,sessionId);
const answers:Record<string,{answer:string;rating:SrsRating}>={'es-1':{answer:'compass',rating:'easy'},'es-2':{answer:'footprint',rating:'good'},'es-3':{answer:'to clear',rating:'hard'},'es-4':{answer:'dawn',rating:'easy'},'es-5':{answer:'surroundings',rating:'again'}};
let count=0;
try{
 for(;;){
  const c=await call('get_review_card',{sessionId});if(c.done)break;assert.ok(!('answer' in c)&&!('correct' in c));const cardId=String(c.cardId);
  const {answer,rating}=answers[cardId];const f=await call('submit_review_answer',{sessionId,cardId,answer});assert.equal(f.correct,true);
  const results=await Promise.all([call('rate_review_card',{sessionId,cardId,rating}),call('rate_review_card',{sessionId,cardId,rating})]);assert.deepEqual(results[0],results[1]);
  const r=results[0];const expected=rate(newCard(Number(r.reviewedAt)),rating,Number(r.reviewedAt));assert.equal(r.nextDueAt,new Date(expected.due).toISOString());
  assert.equal((await invoke('rate_review_card',{sessionId,cardId,rating:rating==='again'?'easy':'again'})).isError,true);
  console.log(cardId,rating,r.nextDueAt,'parallel retries and exact shared scheduler match');count++;
 }
 assert.equal((await call('get_review_card',{sessionId})).remaining,0);
 const demo=await client.callTool({name:'get_review_summary',arguments:{lane:'demo'}});assert.ok(!demo.isError);assert.equal((demo.structuredContent as Record<string,unknown>).due,5);assert.equal((demo.structuredContent as Record<string,unknown>).sessionId,null);
 console.log('PASS: independent MCP connections, '+count+' QA cards, exact shared FSRS comparison, concurrent retry/conflict, completion; all 5 demo cards untouched.');
}finally{await client.close();}
