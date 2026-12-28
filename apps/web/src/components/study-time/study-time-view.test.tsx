// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { StudyTimeView } from './study-time-view';
import { StudyTimeWidget } from '@/components/dashboard/study-time-widget';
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
const mock=vi.hoisted(()=>({state:null as unknown,send:vi.fn(),accept:vi.fn()}));
vi.mock('@/lib/authenticated-fetch',()=>({authenticatedFetch:mock.send}));
vi.mock('@/lib/study-time',()=>({acceptStudyResetMetadata:mock.accept}));
vi.mock('@/providers/language-provider',()=>({useLanguage:()=>({l1:{code:'en'},l2:{code:'es'}})}));
vi.mock('next/navigation',()=>({usePathname:()=>'/en/es/dashboard',useRouter:()=>({push:vi.fn()})}));
vi.mock('@/hooks/use-study-summary',()=>({useStudySummary:()=>mock.state}));
vi.mock('./summary-scope',()=>({StudySummaryScope:({children}:{children:React.ReactNode})=>children}));
vi.mock('@/hooks/use-t',()=>({useT:()=> (key:string,values?:Record<string,string|number>)=>{
  const labels:Record<string,string>={'study_time.minutes':'{minutes}m','study_time.hours':'{hours}h','study_time.hours_minutes':'{hours}h {minutes}m','study_time.legacy_estimate':'Classic estimate: {time}','study_time.cached_as_of':'Last server-confirmed summary: {date}','path.total':'Estimated {low}–{high} hours'};
  return (labels[key]??key).replace(/\{(\w+)\}/g,(_,k)=>String(values?.[k]));
}}));
const state=(active=true)=>({owner:active?'owner-a':null,signedIn:active,loading:false,summary:active?summary:null,metrics:studyTimeMetrics(active?summary:null,calendar),
  calendar,sync:{ready:true,pending:1,error:false,changedAt:0},cached:true,unavailable:false,offline:false,retry:vi.fn()});
afterEach(()=>{cleanup();mock.send.mockReset();mock.accept.mockReset();});
describe('learner study time',()=>{
  it('distinguishes actual effort from separate Classic estimate and unknown levels',()=>{
    mock.state=state();
    render(<StudyTimeView l1="en" l2="es" />);
    expect(screen.getAllByText('2h')).toHaveLength(1);
    expect(screen.getByText('study_time.legacy_title')).toBeTruthy();
    expect(screen.getByText('10h')).toBeTruthy();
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
    expect(screen.queryByText('10h')).toBeNull();
    expect(screen.queryByText('study_time.legacy_title')).toBeNull();
    expect(screen.getByText(/study_time.pending/)).toBeTruthy();
    expect(screen.getByRole('link',{name:'study_time.details'}).getAttribute('href')).toBe('/en/es/study-time');
  });
  it('moves Refresh into the accessible actions menu and removes the old subtitle',()=> {
    mock.state=state();
    render(<StudyTimeView l1="en" l2="es" />);
    expect(screen.queryByText('study_time.measured_note')).toBeNull();
    expect(screen.queryByText('action.refresh')).toBeNull();
    fireEvent.click(screen.getByRole('button', {name:'action.more'}));
    fireEvent.click(screen.getByRole('button', {name:'action.refresh'}));
    expect((mock.state as ReturnType<typeof state>).retry).toHaveBeenCalledOnce();
  });
  it('only shows Delete when server capability is confirmed; Classic opens the manual editor',()=>{
    mock.state=state();
    render(<StudyTimeView l1="en" l2="es" />);
    fireEvent.click(screen.getByRole('button',{name:'action.more'}));
    expect(screen.queryByRole('button',{name:'action.delete'})).toBeNull();
    expect(screen.getByRole('link',{name:'study_time.manage_classic'}).getAttribute('href')).toBe('https://v2.languageplayer.io/login/?redirect=%2Fen%2Fes%2Fprofile');
  });
  it('requires explicit confirmation and retries the same owner-bound request after uncertain result',async()=>{
    mock.state={...state(),cached:false,summary:{...summary,resetCapabilities:{measured:true,legacy:false},resetEpochs:{es:2}}};
    mock.send.mockRejectedValueOnce(new Error('network'));
    mock.send.mockImplementationOnce(async(_url:string,init:RequestInit)=>{
      const body=JSON.parse(String(init.body));return new Response(JSON.stringify({...body,epoch:3,resetAtMs:100}),{status:200});
    });
    render(<StudyTimeView l1="en" l2="es" />);
    fireEvent.click(screen.getByRole('button',{name:'action.more'}));fireEvent.click(screen.getByRole('button',{name:'action.delete'}));
    expect(mock.send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'action.cancel'}));
    expect(mock.send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'action.more'}));fireEvent.click(screen.getByRole('button',{name:'action.delete'}));
    fireEvent.click(screen.getByRole('button',{name:'action.delete'}));
    await screen.findByText('study_time.delete_failed');
    fireEvent.click(screen.getByRole('button',{name:'action.delete'}));
    await waitFor(()=>expect(mock.accept).toHaveBeenCalledWith('owner-a',{resetEpochs:{es:3},lastResetMs:100}));
    const first=JSON.parse(mock.send.mock.calls[0]![1].body),second=JSON.parse(mock.send.mock.calls[1]![1].body);
    expect(second).toEqual(first);expect(first).toMatchObject({l2:'es',kind:'measured',expectedEpoch:2});
    expect(mock.send.mock.calls[0]![2]).toBe('owner-a');
  });
});
