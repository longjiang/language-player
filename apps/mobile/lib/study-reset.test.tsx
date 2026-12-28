// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StudySummary } from '@langplayer/shared';
const mock=vi.hoisted(()=>({send:vi.fn(),accept:vi.fn()}));
vi.mock('./support-feedback-fetch',()=>({supportFeedbackFetch:mock.send}));
vi.mock('./study-time',()=>({acceptStudyResetMetadata:mock.accept}));
vi.mock('./api-url',()=>({PYTHON_API_URL:'https://example.invalid'}));
import { useStudyReset } from '../hooks/use-study-reset';

const summary:StudySummary={
  asOfMs:Date.parse('2026-12-28T00:00:00Z'),timeZone:'UTC',collectionStartMs:Date.parse('2026-12-21T00:00:00Z'),
  resetCapabilities:{measured:true,legacy:false},resetEpochs:{es:2},lastResetMs:0,
  range:{from:'2026-12-21',to:'2026-12-28',totalMs:0,byLanguage:{},byActivity:{},bySource:{},byLevel:{},days:[]},
  lifetime:{measuredMs:0,legacyEstimatedMs:1000,byLanguage:{},byLevel:{}},
};
const props={owner:'a',l2:'es',summary,cached:false,offline:false,sync:{ready:true},retry:vi.fn()};
afterEach(()=>{cleanup();mock.send.mockReset();mock.accept.mockReset();});
describe('native measured reset is an explicit bound action',()=>{
 it('requires confirmed capability, online status and confirmation; cancel never sends',()=>{
  const {result,rerender}=renderHook(useStudyReset,{initialProps:{...props,cached:true}});
  expect(result.current.canReset('measured')).toBe(false);
  act(()=>result.current.open('measured'));
  expect(result.current.intent).toBeNull();
  rerender(props);
  act(()=>result.current.open('measured'));
  expect(result.current.intent?.request).toMatchObject({kind:'measured',l2:'es',expectedEpoch:2});
  act(()=>result.current.close());
  expect(result.current.intent).toBeNull();expect(mock.send).not.toHaveBeenCalled();
 });
 it('never reuses an old confirmation after account/language changes or installs a stale response',async()=>{
  let resolve!: (response:Response)=>void;
  mock.send.mockImplementationOnce(()=>new Promise<Response>(r=>{resolve=r;}));
  const {result,rerender}=renderHook(useStudyReset,{initialProps:props});
  act(()=>result.current.open('measured'));
  const old=result.current.intent!.request;
  let request!:Promise<void>;
  act(()=>{request=result.current.confirm();});
  expect(mock.send.mock.calls[0]![0]).toBe('a');
  rerender({...props,owner:'b',l2:'ja'});
  expect(result.current.intent).toBeNull();
  await act(async()=>{resolve(new Response(JSON.stringify({...old,epoch:3,resetAtMs:100}),{status:200}));await request;});
  expect(mock.accept).not.toHaveBeenCalled();expect(result.current.pending).toBe(false);
 });
 it('uses conflict to require a fresh confirmation',async()=>{
  mock.send.mockResolvedValueOnce(new Response(null,{status:409}));
  const {result}=renderHook(useStudyReset,{initialProps:props});
  act(()=>result.current.open('measured'));
  await act(()=>result.current.confirm());
  expect(result.current.error).toBe('conflict');
  await act(()=>result.current.confirm());
  expect(mock.send).toHaveBeenCalledOnce();
  expect(mock.accept).not.toHaveBeenCalled();
 });
});
