import { describe, expect, it } from 'vitest';
import { parseStudySummary, studyTimeMetrics, studyWeekBars, studyActivityBreakdown, studyTimeDuration, studyLevelBreakdown, studyResetRequest, parseStudyResetResponse, studyResetMetadata, classicStudyTimeManageUrl } from './study-time-presentation';
const MIN = 60_000;
const summary = {
  asOfMs: Date.parse('2026-12-23T18:00:00Z'), timeZone: 'UTC', collectionStartMs: Date.parse('2026-12-21T00:00:00Z'),
  range: {
    from:'2026-12-21', to:'2026-12-24', totalMs:90*MIN, byLanguage:{es:90*MIN},
    byActivity:{video:60*MIN,review:30*MIN}, bySource:{web:90*MIN}, byLevel:{'2':60*MIN,unknown:30*MIN},
    days:[{date:'2026-12-21',totalMs:60*MIN,byActivity:{video:60*MIN},byLevel:{'2':60*MIN}},
      {date:'2026-12-22',totalMs:30*MIN,byActivity:{review:30*MIN},byLevel:{unknown:30*MIN}},
      {date:'2026-12-23',totalMs:0,byActivity:{},byLevel:{}}],
  },
  lifetime:{measuredMs:120*MIN,legacyEstimatedMs:600*MIN,byLanguage:{es:120*MIN},byLevel:{'2':90*MIN,unknown:30*MIN}},
};
const calendar={today:'2026-12-23',from:'2026-12-21',to:'2026-12-24',tz:'UTC'};
describe('study-time presentation uses acknowledged server totals only',()=>{
  it('preserves true zero, keeps legacy separate and handles absent summaries',()=>{
    const parsed=parseStudySummary(summary,'es');
    expect(parsed).not.toBeNull();
    expect(studyTimeMetrics(parsed,calendar)).toEqual({todayMs:0,weekMs:90*MIN,measuredMs:120*MIN,legacyMs:600*MIN,comparable:true});
    expect(studyTimeMetrics(null,calendar)).toMatchObject({todayMs:null,weekMs:null,measuredMs:null,legacyMs:null});
  });
  it('never interprets a prior week or different timezone as the present',()=>{
    const parsed=parseStudySummary(summary,'es')!;
    expect(studyTimeMetrics(parsed,{...calendar,today:'2026-12-28',from:'2026-12-28',to:'2026-12-29'})).toMatchObject({todayMs:null,weekMs:null,measuredMs:120*MIN,comparable:false});
    expect(studyTimeMetrics(parsed,{...calendar,tz:'America/Vancouver'}).todayMs).toBeNull();
    expect(studyTimeMetrics(parsed,{...calendar,today:'2026-12-24',to:'2026-12-25'})).toMatchObject({todayMs:null,weekMs:90*MIN,comparable:true});
  });
  it('renders seven slots but does not invent future-day or missing time',()=>{
    const bars=studyWeekBars(parseStudySummary(summary,'es')!);
    expect(bars.map(b=>b.totalMs)).toEqual([60*MIN,30*MIN,0,null,null,null,null]);
    expect(bars.map(b=>b.fraction)).toEqual([1,.5,0,null,null,null,null]);
    expect(studyActivityBreakdown(parseStudySummary(summary,'es')!).map(v=>v.totalMs)).toEqual([60*MIN,30*MIN]);
  });
  it('rejects mismatched language, old contract, nonfinite and malformed values',()=>{
    expect(parseStudySummary(summary,'ja')).toBeNull();
    expect(parseStudySummary({...summary,asOfMs:Number.MAX_SAFE_INTEGER},'es')).toBeNull();
    expect(parseStudySummary({...summary,range:{...summary.range,byLevel:{'8':5}}},'es')).toBeNull();
    expect(parseStudySummary({...summary,range:{...summary.range,byLevel:undefined}},'es')).toBeNull();
    expect(parseStudySummary({...summary,range:{...summary.range,totalMs:-1}},'es')).toBeNull();
  });
  it('groups only measured time using selected level and a separate unknown bucket',()=>{
    expect(studyLevelBreakdown(summary.lifetime.byLevel)).toEqual([{level:'2',totalMs:90*MIN},{level:'unknown',totalMs:30*MIN}]);
  });
  it('formats unknown and genuine zero differently; durations are floored',()=>{
    const t=(key:string,values?:Record<string,string|number>) => (key==='study_time.under_minute'?'under one minute':key==='study_time.hours_minutes'?'{hours}h {minutes}m':key==='study_time.hours'?'{hours}h':'{minutes}m').replace(/\{(\w+)\}/g,(_,k)=>String(values?.[k]));
    expect(studyTimeDuration(null,'en',t)).toBe('—');
    expect(studyTimeDuration(0,'en',t)).toBe('0m');
    expect(studyTimeDuration(59_999,'en',t)).toBe('under one minute');
    expect(studyTimeDuration(90*MIN+59_999,'en',t)).toBe('1h 30m');
  });
});

describe('reset request contract and Classic management',()=>{
 it('fails closed without explicit capability and pins exact language and epoch',()=>{
   const old=parseStudySummary(summary,'es')!;
   expect(studyResetRequest(old,'es','measured','r')).toBeNull();
   expect(parseStudySummary({...summary,resetEpochs:{es:-1}},'es')).toBeNull();
   const ready=parseStudySummary({...summary,resetCapabilities:{measured:true,legacy:false},resetEpochs:{es:4},lastResetMs:100},'es')!;
   expect(studyResetRequest({...ready,resetCapabilities:{measured:true,legacy:true}},'es','legacy' as 'measured','r')).toBeNull();
   const request=studyResetRequest(ready,'es','measured','r')!;
   expect(request).toEqual({kind:'measured',l2:'es',expectedEpoch:4,requestId:'r'});
   const response={kind:'measured',epoch:5,requestId:'r',l2:'es',resetAtMs:101};
   expect(parseStudyResetResponse({...response,requestId:'other'},request)).toBeNull();
   expect(parseStudyResetResponse({...response,epoch:4},request)).toBeNull();
   expect(studyResetMetadata(parseStudyResetResponse(response,request)!)).toEqual({resetEpochs:{es:5},lastResetMs:101});
 });
 it('uses the real Classic login redirect, not the direct static-404 route',()=>{
   expect(classicStudyTimeManageUrl('en','es')).toBe('https://v2.languageplayer.io/login/?redirect=%2Fen%2Fes%2Fprofile');
 });
});
