import {describe,it,expect,vi} from 'vitest';
import {StudyTracker,StudyTimeCoordinator,StudyTimeDisabledError,StudySurfaceRuntime,type StudyQueueRecord,type StudyStatus,type StudyInterval,type StudyContext,studyWeekRange,canonicalStudyL2} from './study-time';
const START=1_800_000_000_000;
const reading:StudyContext={l2:'es',activity:'reading',source:'web'};
const video:StudyContext={l2:'es',activity:'video',source:'ios'};
function setup(){
 const rows:StudyInterval[]=[];let uuid=0;
 const tracker=new StudyTracker(r=>rows.push(r),()=>String(++uuid));
 const observe=(sec:number,context:StudyContext|null,direct=false,media?:number)=>
   tracker.observe({wallMs:START+sec*1000,monoMs:sec*1000},{context,direct,mediaThroughMonoMs:media===undefined?undefined:media*1000});
 const final=()=>{tracker.stop();return rows.filter(r=>r.closed&&r.endMs>r.startMs);};
 return {rows,tracker,observe,final};
}
describe('SPEC-157 crash-safe tracker',()=>{
 it('records one 30-minute interval with bounded checkpoints, not per tick rows',()=>{
  const {observe,rows,final}=setup();observe(0,video,true);
  for(let i=1;i<=1800;i++)observe(i,video,false,i);
  const done=final();expect(done).toHaveLength(1);expect(done[0]!.endMs-done[0]!.startMs).toBe(1_800_000);
  expect(new Set(rows.map(r=>r.sessionId)).size).toBe(1);expect(rows.length).toBeLessThan(185);
 });
 it('keeps paused subtitle study for 60 seconds and then excludes idle',()=>{
  const {observe,final}=setup();observe(0,video,true);
  for(let i=1;i<=30;i++)observe(i,video,false,i);
  observe(30.1,video,true);
  for(let i=31;i<=120;i++)observe(i,video);
  observe(121,video,true);observe(122,video);
  const done=final();expect(done).toHaveLength(2);
  expect(done[0]!.endMs-START).toBe(90_100);expect(done[1]!.startMs-START).toBe(121_000);
 });
 it('does not bridge sleep/crash/activity/language transitions',()=>{
  const {observe,rows,final}=setup();observe(0,reading,true);observe(5,reading);observe(10,reading);
  observe(50,reading);observe(51,reading,true);observe(55,reading);
  observe(56,{...reading,l2:'ja'},true);observe(60,{...reading,l2:'ja'});
  expect(rows.find(r=>r.closed&&r.sessionId==='1')?.endMs).toBe(START+10_000);
  const done=final();
  expect(done.map(r=>[r.l2,r.startMs-START,r.endMs-START])).toEqual([['es',0,10000],['es',51000,55000],['ja',56000,60000]]);
 });
 it('media callback sample before a tick keeps interval continuous without counting stalls',()=>{
  const {observe,final}=setup();observe(0,video);
  observe(1,video,false,0.9);observe(2,video,false,1.9);observe(3,video,false,2.9);observe(4,video);observe(5,video);
  const done=final();expect(done).toHaveLength(1);expect(done[0]!.endMs).toBe(START+2900);
 });
 it('samples attention once per bucket and never serializes future markers',()=>{
  const {observe,final,rows}=setup();observe(0,reading,true);observe(2,reading,true);observe(14,reading);observe(16,reading,true);observe(17,reading);
  const done=final();expect(done[0]!.attentionOffsetsMs).toEqual([0,16000]);
  for(const row of rows)expect(row.attentionOffsetsMs.every(m=>m<row.endMs-row.startMs)).toBe(true);
 });
 it('splits on selected level change and clear, without modifying prior level',()=>{
  const {observe,final}=setup();const l7={...reading,level:7},l2={...reading,level:2};
  observe(0,l7,true);observe(2,l7);observe(3,l2,true);observe(5,l2);observe(6,{...reading,level:null},true);observe(7,reading);
  expect(final().map(r=>r.level)).toEqual([7,2,null]);
 });
 it('carries earned study lease across level-only change and clearing without renewal',()=>{
  const {observe,final}=setup();const old={...reading,level:3},next={...reading,level:4};
  observe(0,old,true);observe(10,old);observe(11,next);observe(20,next);
  observe(21,{...reading,level:null});
  for(let i=30;i<=130;i+=10)observe(i,{...reading,level:null});
  const done=final();
  expect(done.map(r=>[r.level,r.startMs-START,r.endMs-START])).toEqual([[3,0,11000],[4,11000,21000],[null,21000,120000]]);
 });
 it('maps Chinese script variants and calendar week',()=>{
  expect(canonicalStudyL2('zh-Hant')).toBe('zh');expect(canonicalStudyL2('ES')).toBe('es');
  expect(studyWeekRange(new Date(2026,11,27)).from).toBe('2026-12-21');
 });
});


describe('owner-bound durable checkpoints',()=>{
 it('recovers offline local interval, retries same id, and never uploads another owner',async()=>{
  vi.useFakeTimers();
  try{
   let wall=START,owner='a',online=false,id=0;
   const records=new Map<string,StudyQueueRecord>(),status=new Map<string,StudyStatus>([['a',{collectionStartMs:START,serverNowMs:START}]]);
   const sent:{owner:string;rows:StudyInterval[]}[]=[];
   const queue={
    async list(who:string){return [...records.values()].filter(r=>r.owner===who);},
    async put(r:StudyQueueRecord){const k=r.owner+':'+r.interval.sessionId,prev=records.get(k);if(!prev||prev.interval.revision<=r.interval.revision)records.set(k,r);},
    async remove(who:string,key:string,rev:number){const k=who+':'+key;if((records.get(k)?.interval.revision??Infinity)<=rev)records.delete(k);},
    async clear(who:string){for(const [k,r] of records)if(r.owner===who)records.delete(k);status.delete(who);},
    async loadStatus(who:string){return status.get(who);},
    async saveStatus(who:string,s:StudyStatus){status.set(who,s);},
    async clearStatus(who:string){status.delete(who);}
   };
   const transport={async status(){return {collectionStartMs:START,serverNowMs:wall};},
    async send(who:string,rows:StudyInterval[]){sent.push({owner:who,rows});return rows.map((r,index)=>({index,sessionId:r.sessionId,status:'applied' as const,revision:r.revision,endMs:r.endMs,closed:r.closed}));}};
   const coordinator=new StudyTimeCoordinator(queue,transport,()=>({wallMs:wall,monoMs:wall-START}),()=>String(++id),()=>owner,()=>online,()=>{});
   await coordinator.setOwner(owner);
   expect(coordinator.isReady).toBe(true);
   coordinator.observe({context:reading,direct:true});
   for(let i=1;i<=12;i++){wall=START+i*1000;coordinator.observe({context:reading});}
   coordinator.stopActivity();await vi.runAllTimersAsync();
   expect(records.size).toBe(1);expect(sent).toHaveLength(0);
   online=true;await coordinator.flush();
   expect(sent[0]?.rows[0]?.sessionId).toBe('1');expect(sent[0]?.rows[0]?.endMs).toBe(START+12000);expect(records.size).toBe(0);
   online=false;wall+=1000;coordinator.observe({context:reading,direct:true});wall+=1000;coordinator.observe({context:reading});coordinator.stopActivity();await vi.runAllTimersAsync();
   expect(records.size).toBe(1);
   owner='b';await coordinator.setOwner(owner);expect(records.size).toBe(0);expect(coordinator.isReady).toBe(false);
   online=true;await coordinator.flush();expect(sent.every(s=>s.owner==='a')).toBe(true);
  }finally{vi.useRealTimers();}
 });
 it('never activates from stale cached status when explicitly disabled',async()=>{
   const c=new StudyTimeCoordinator({async list(){return[];},async put(){},async remove(){},async clear(){},async loadStatus(){return {collectionStartMs:START,serverNowMs:START};},async clearStatus(){}},
   {async status(){throw new StudyTimeDisabledError();},async send(){return[];}},()=>({wallMs:START,monoMs:0}),()=> 'one',()=> 'a',()=>true,()=>{});
   await c.setOwner('a');expect(c.isReady).toBe(false);
 });
 it('only accepts advancing media proof and preserves selected level matching',()=>{
   const calls:any[]=[];let t=0;
   const fake={isReady:true,stopActivity(){},observe(o:unknown){calls.push(o);}} as unknown as StudyTimeCoordinator;
   const runtime=new StudySurfaceRuntime(fake,()=>({wallMs:START+t,monoMs:t}));
   const key={};runtime.enter(key,{...video,level:7},false);runtime.media(key,1,true);t=1000;runtime.media(key,2,true);runtime.tick();
   expect(calls.at(-1)?.mediaThroughMonoMs).toBe(1000);expect(calls.at(-1)?.context.level).toBe(7);
   t=2000;runtime.media(key,800,true);runtime.tick();expect(calls.at(-1)?.mediaThroughMonoMs).toBe(1000);
   runtime.setLevel('es',null);runtime.tick();expect(calls.at(-1)?.context.level).toBeNull();
 });
});

describe('SPEC-157 irreversible reset epochs',()=>{
 it('drops stale offline and crossing rows on authoritative epoch, preserving other language and new activity',async()=>{
  vi.useFakeTimers();
  try{
   let wall=START, owner='a', online=false, id=0, currentEpoch=0;
   const records=new Map<string,StudyQueueRecord>();
   let cached:StudyStatus={collectionStartMs:START,serverNowMs:START};
   const sent:StudyInterval[]=[];
   const queue={
    async list(who:string){return [...records.values()].filter(r=>r.owner===who);},
    async put(r:StudyQueueRecord){const key=r.owner+':'+r.interval.sessionId; const prior=records.get(key);if(!prior||prior.interval.revision<=r.interval.revision)records.set(key,r);},
    async remove(who:string,key:string,rev:number){const k=who+':'+key;if((records.get(k)?.interval.revision??Infinity)<=rev)records.delete(k);},
    async clear(who:string){for(const [k,r] of records)if(r.owner===who)records.delete(k);},
    async loadStatus(){return cached;},
    async saveStatus(_who:string,status:StudyStatus){cached=status;}
   };
   const transport={
    async status(){return {collectionStartMs:START,serverNowMs:wall,resetEpochs:{es:currentEpoch}};},
    async send(_who:string,rows:StudyInterval[]){
     sent.push(...rows);
     return rows.map((row,index)=>row.l2==='es'&&(row.epoch??0)!==currentEpoch
      ? {index,sessionId:row.sessionId,status:'invalid' as const,reason:'reset_epoch',epoch:currentEpoch,resetAtMs:START+500}
      : {index,sessionId:row.sessionId,status:'applied' as const,revision:row.revision,endMs:row.endMs,closed:row.closed});
    }
   };
   const c=new StudyTimeCoordinator(queue,transport,()=>({wallMs:wall,monoMs:wall-START}),()=>String(++id),()=>owner,()=>online,()=>{});
   await c.setOwner(owner);
   const ja={...reading,l2:'ja'};
   c.observe({context:ja,direct:true});wall+=1000;c.observe({context:ja});c.stopActivity();
   wall+=1000;c.observe({context:reading,direct:true});wall+=1000;c.observe({context:reading});c.checkpoint();
   await vi.runAllTimersAsync();expect(records.size).toBe(2);
   currentEpoch=1;online=true;await c.flush();
   expect(sent.map(r=>r.l2)).toEqual(['ja','es']);expect(records.size).toBe(0);
   expect(cached.resetEpochs).toMatchObject({es:1});
   // Old in-flight tracker UUID cannot be reused, including further checkpoints.
   const old=sent[1]!.sessionId;
   wall+=1000;c.observe({context:reading,direct:true});wall+=1000;c.observe({context:reading});c.stopActivity();
   await vi.runAllTimersAsync();
   const fresh=sent.at(-1)!;expect(fresh.l2).toBe('es');expect(fresh.epoch).toBe(1);expect(fresh.sessionId).not.toBe(old);
   expect(records.size).toBe(0);
   await c.acceptResetMetadata('another-owner',{resetEpochs:{es:99}});
   expect(cached.resetEpochs).toMatchObject({es:1});
   await c.acceptResetMetadata('a',{resetEpochs:{es:0}});
   expect(cached.resetEpochs).toMatchObject({es:1});
  }finally{vi.useRealTimers();}
 });
});
