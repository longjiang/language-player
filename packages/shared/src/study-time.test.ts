import {describe,it,expect} from 'vitest';
import {StudyTracker,type StudyInterval,type StudyContext,studyWeekRange,canonicalStudyL2} from './study-time';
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
 it('maps Chinese script variants and calendar week',()=>{
  expect(canonicalStudyL2('zh-Hant')).toBe('zh');expect(canonicalStudyL2('ES')).toBe('es');
  expect(studyWeekRange(new Date(2026,11,27)).from).toBe('2026-12-21');
 });
});
