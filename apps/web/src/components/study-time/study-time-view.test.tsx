// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { StudyTimeView } from './study-time-view';
import { StudyTimeWidget } from '@/components/dashboard/study-time-widget';
import { LearningPathEffort } from './learning-path-effort';
import { studyTimeMetrics, type StudySummary } from '@langplayer/shared';
const MIN=60_000;
const calendar={today:'2026-12-23',from:'2026-12-21',to:'2026-12-24',tz:'UTC'};
const summary:StudySummary={
  asOfMs:Date.parse('2026-12-23T18:00:00Z'),collectionStartMs:Date.parse('2026-12-21T00:00:00Z'),timeZone:'UTC',
  range:{from:calendar.from,to:calendar.to,totalMs:90*MIN,byLanguage:{es:90*MIN},byActivity:{video:60*MIN,review:30*MIN},bySource:{web:90*MIN},byLevel:{'2':60*MIN,unknown:30*MIN},days:[
    {date:'2026-12-21',totalMs:60*MIN,byActivity:{video:60*MIN},byLevel:{'2':60*MIN}},
    {date:'2026-12-22',totalMs:30*MIN,byActivity:{review:30*MIN},byLevel:{unknown:30*MIN}},
    {date:'2026-12-23',totalMs:0,byActivity:{},byLevel:{}},
  ]},
  lifetime:{measuredMs:120*MIN,legacyEstimatedMs:600*MIN,byLanguage:{es:120*MIN},byLevel:{'2':90*MIN,unknown:30*MIN}},
};
const mock=vi.hoisted(()=>({state:null as unknown}));
vi.mock('@/providers/language-provider',()=>({useLanguage:()=>({l1:{code:'en'},l2:{code:'es'}})}));
vi.mock('next/navigation',()=>({usePathname:()=>'/en/es/dashboard',useRouter:()=>({push:vi.fn()})}));
vi.mock('@/hooks/use-study-summary',()=>({useStudySummary:()=>mock.state}));
vi.mock('./summary-scope',()=>({StudySummaryScope:({children}:{children:React.ReactNode})=>children}));
vi.mock('@/hooks/use-t',()=>({useT:()=> (key:string,values?:Record<string,string|number>)=>{
  const labels:Record<string,string>={'study_time.minutes':'{minutes}m','study_time.hours':'{hours}h','study_time.hours_minutes':'{hours}h {minutes}m','study_time.legacy_estimate':'Classic estimate: {time}','study_time.cached_as_of':'Last server-confirmed summary: {date}','path.total':'Estimated {low}–{high} hours'};
  return (labels[key]??key).replace(/\{(\w+)\}/g,(_,k)=>String(values?.[k]));
}}));
const state=(active=true)=>({signedIn:active,loading:false,summary:active?summary:null,metrics:studyTimeMetrics(active?summary:null,calendar),
  calendar,sync:{ready:true,pending:1,error:false,changedAt:0},cached:true,unavailable:false,offline:false,retry:vi.fn()});
afterEach(cleanup);
describe('learner study time',()=>{
  it('distinguishes actual effort from separate Classic estimate and unknown levels',()=>{
    mock.state=state();
    render(<StudyTimeView l1="en" l2="es" />);
    expect(screen.getAllByText('2h').length).toBeGreaterThan(0);
    expect(screen.getByText('Classic estimate: 10h')).toBeTruthy();
    expect(screen.getByText('study_time.selected_level_note')).toBeTruthy();
    expect(screen.getAllByText('label.unknown')).toHaveLength(2);
    expect(screen.getByText(/Last server-confirmed summary:/)).toBeTruthy();
    expect(screen.getAllByText('—')).toHaveLength(4);
  });
  it('sign-in gate does not invent 0 study time',()=>{
    mock.state=state(false);
    render(<StudyTimeView l1="en" l2="es" />);
    expect(screen.getByText('study_time.sign_in')).toBeTruthy();
    expect(screen.queryByText('0m')).toBeNull();
  });
  it('dashboard widget links to current-language detail and uses acknowledged time',()=>{
    mock.state=state();
    render(<StudyTimeWidget refreshToken={0} size={{cols:2,rows:1}} />);
    expect(screen.getByText('0m')).toBeTruthy();
    expect(screen.getByText('1h 30m')).toBeTruthy();
    expect(screen.getByText('2h')).toBeTruthy();
    expect(screen.getByText('Classic estimate: 10h')).toBeTruthy();
    expect(screen.getByText(/study_time.pending/)).toBeTruthy();
    expect(screen.getByRole('link',{name:'study_time.details'}).getAttribute('href')).toBe('/en/es/study-time');
  });
  it('Learning Path separates measured 2h and legacy 10h from estimated plan',()=>{
    mock.state=state();
    render(<LearningPathEffort l1="en" l2="es" language="Spanish" total={{low:600,high:750}} />);
    expect(screen.getByText('2h')).toBeTruthy();
    expect(screen.getByText('Classic estimate: 10h')).toBeTruthy();
    expect(screen.getByText('Estimated 600–750 hours')).toBeTruthy();
    expect(screen.getByText('study_time.effort_not_proficiency')).toBeTruthy();
    expect(screen.getByRole('link',{name:'study_time.details'}).getAttribute('href')).toBe('/en/es/study-time');
  });
});
