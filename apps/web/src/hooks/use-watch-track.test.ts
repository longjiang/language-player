// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useWatchTrack } from './use-watch-track';
import { useSubtitleTranslation, boundedVideoSubtitleLines } from './use-subtitle-translation';

const state = vi.hoisted(() => ({
  owner: '', loading: true, confirmed: false, isPro: false, paid: vi.fn(), translation:vi.fn(),
}));
vi.mock('@/lib/authenticated-fetch', () => ({ authenticatedFetch: state.paid,authenticatedTranslationFetch:state.translation }));
vi.mock('next-auth/react', () => ({ useSession: () => ({
  status: state.loading ? 'loading' : state.owner ? 'authenticated' : 'unauthenticated',
  data: state.owner ? { user: { id: state.owner,accessToken:'fixture' } } : null,
}) }));
vi.mock('@/providers/subscription-provider', () => ({ useSubscriptionContext: () => state }));

function payload(full: boolean) {
  return Response.json({
    scope: full ? 'full' : 'preview', revision: 'fixture', limited: !full,
    lines: Array.from({ length: full ? 60 : 10 }, (_, i) => ({
      starttime: i, l2Line: String(i + 1), l1Line: '',
    })),
  });
}

const preview = vi.fn();
beforeEach(() => {
  Object.assign(state, { owner: '', loading: true, confirmed: false, isPro: false });
  state.translation.mockReset().mockImplementation(async()=>Response.json({translated_texts:Array(5).fill('ok')}));
  state.paid.mockReset().mockImplementation(async () => payload(true));
  preview.mockReset().mockImplementation(async () => payload(false));
  vi.stubGlobal('fetch', preview);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('keeps the banner hidden during delayed auth, then promotes a free account', async () => {
  const { result, rerender } = renderHook(() => useWatchTrack('film', 'ja'));
  await waitFor(() => expect(result.current.lines).toHaveLength(10));
  expect(result.current.showLimit).toBe(false);
  Object.assign(state, { owner: 'A', loading: false });
  rerender();
  await waitFor(() => expect(result.current.lines).toHaveLength(10));
  expect(result.current.showLimit).toBe(false);
  state.confirmed = true;
  rerender();
  expect(result.current.showLimit).toBe(true);
  state.isPro = true;
  rerender();
  expect(result.current.showLimit).toBe(false);
  await waitFor(() => expect(result.current.lines).toHaveLength(60));
  expect(state.paid).toHaveBeenCalledTimes(1);
  expect(JSON.parse(state.paid.mock.calls[0]![1].body)).toMatchObject({ viewer: 'A', scope: 'full' });
});

it('drops a late preview even if transport ignores cancellation', async () => {
  let finish!: (response: Response) => void;
  preview.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { result, rerender } = renderHook(() => useWatchTrack('film', 'ja'));
  Object.assign(state, { owner: 'A', loading: false, confirmed: true, isPro: true });
  rerender();
  await waitFor(() => expect(result.current.lines).toHaveLength(60));
  expect(preview.mock.calls[0]![1].signal.aborted).toBe(true);
  await act(async () => finish(payload(false)));
  expect(result.current.lines).toHaveLength(60);
  expect(result.current.showLimit).toBe(false);
});

it('starts paid on refresh and drops a late full response on account switch and logout', async () => {
  Object.assign(state, { owner: 'A', loading: false, confirmed: true, isPro: true });
  let finish!: (response: Response) => void;
  state.paid.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { result, rerender } = renderHook(() => useWatchTrack('film', 'ja'));
  expect(preview).not.toHaveBeenCalled();
  Object.assign(state, { owner: 'B', isPro: false, confirmed: false });
  rerender();
  await waitFor(() => expect(result.current.lines).toHaveLength(10));
  await act(async () => finish(payload(true)));
  expect(result.current.lines).toHaveLength(10);
  expect(result.current.showLimit).toBe(false);
  state.isPro = true;
  rerender();
  await waitFor(() => expect(result.current.lines).toHaveLength(60));
  Object.assign(state, { owner: '', isPro: false });
  rerender();
  expect(result.current.lines).toHaveLength(0);
  await waitFor(() => expect(result.current.showLimit).toBe(true));
  expect(result.current.lines).toHaveLength(10);
});

it('signed-in free sends just two authenticated bounded preview batches and no hidden seek request', async () => {
  Object.assign(state,{loading:false,owner:'A',confirmed:true});
  const track = renderHook(() => useWatchTrack('film', 'ja'));
  await waitFor(() => expect(track.result.current.showLimit).toBe(true));
  const lines = track.result.current.lines.map(l => ({ line: l.l2Line, starttime: l.starttime }));

  const hook = renderHook(index => useSubtitleTranslation(lines, 'en', 'ja', true, index,
    undefined, track.result.current.track), { initialProps: 0 });
  await waitFor(() => expect(hook.result.current.progress).toBe(10));
  hook.rerender(29);
  expect(preview).toHaveBeenCalledTimes(1);
  expect(state.translation.mock.calls.map(([owner,url, init]) => {
    expect(owner).toBe('A');
    expect(url).toMatch(/\/watch\/translate$/);
    expect(init.headers['X-LP-Client']).toBe('web');
    expect(init.headers['X-LP-Version']).toMatch(/^\d+\.\d+\.\d+$/);
    const body = JSON.parse(init.body);
    expect(body).not.toHaveProperty('texts');
    return [body.offset, body.count];
  })).toEqual([[0, 5], [5, 5]]);
});

it('guest preview keeps ten original lines and sends zero translation calls',async()=>{
 state.loading=false;
 const track=renderHook(()=>useWatchTrack('film','ja'));
 await waitFor(()=>expect(track.result.current.lines).toHaveLength(10));
 const lines=track.result.current.lines.map(l=>({line:l.l2Line,starttime:l.starttime}));
 const hook=renderHook(()=>useSubtitleTranslation(lines,'en','ja',true,0,undefined,track.result.current.track));
 await act(async()=>{await Promise.resolve();});
 expect(hook.result.current.translatedLines).toEqual([]);
 expect(state.translation).not.toHaveBeenCalled();
 expect(preview).toHaveBeenCalledTimes(1);
});
it('legacy video array cap prevents hidden non-Pro translation rows',async()=>{
 Object.assign(state,{loading:false,owner:'A',confirmed:true});
 const lines=boundedVideoSubtitleLines(Array.from({length:60},(_,i)=>({line:String(i),starttime:i})),false);
 expect(lines).toHaveLength(10);
 const hook=renderHook(index=>useSubtitleTranslation(lines,'en','ja',true,index),{initialProps:0});
 await waitFor(()=>expect(hook.result.current.progress).toBe(10));
 hook.rerender(45);
 expect(state.translation.mock.calls).toHaveLength(2);
 expect(state.translation.mock.calls.flatMap(([,url,init])=>{expect(url).toMatch(/\/translate_array$/);return JSON.parse(init.body).texts;})).toEqual(lines.map(l=>l.line));
});

it('full subtitle demand stops after current and one adjacent chunk, resumes at new playhead',async()=>{
 Object.assign(state,{loading:false,owner:'A',confirmed:true,isPro:true});
 const lines=Array.from({length:60},(_,i)=>({line:`line ${i}`,starttime:i}));
 const hook=renderHook((index:number)=>useSubtitleTranslation(lines,'en','ja',true,index),{initialProps:0});
 await waitFor(()=>expect(hook.result.current.progress).toBe(10));
 expect(state.translation.mock.calls).toHaveLength(2);
 hook.rerender(30);
 await waitFor(()=>expect(hook.result.current.progress).toBe(20));
 expect(state.translation.mock.calls).toHaveLength(4);
 expect(state.translation.mock.calls.flatMap(([,url,init])=>JSON.parse(init.body).texts)).toEqual([...lines.slice(0,10),...lines.slice(30,40)].map(x=>x.line));
});

it('failed subtitle batch waits for explicit retry rather than seeking into more failures',async()=>{
 Object.assign(state,{loading:false,owner:'A',confirmed:true,isPro:true});
 state.translation.mockResolvedValueOnce(new Response(null,{status:503}));
 const lines=Array.from({length:60},(_,i)=>({line:`line ${i}`,starttime:i}));
 const hook=renderHook((index:number)=>useSubtitleTranslation(lines,'en','ja',true,index),{initialProps:0});
 await waitFor(()=>expect(hook.result.current.error).toBeTruthy());
 hook.rerender(30);
 await act(async()=>{await Promise.resolve();});
 expect(state.translation).toHaveBeenCalledTimes(1);
 act(()=>hook.result.current.retry());
 await waitFor(()=>expect(hook.result.current.progress).toBe(10));
 expect(state.translation).toHaveBeenCalledTimes(3);
});

it('subtitle search translates only actual viewport chunks, not intervening hidden rows',async()=>{
 Object.assign(state,{loading:false,owner:'A',confirmed:true,isPro:true});
 const lines=Array.from({length:60},(_,i)=>({line:`line ${i}`,starttime:0}));
 const hook=renderHook((visible:number[])=>useSubtitleTranslation(lines,'en','ja',true,visible[0],undefined,undefined,visible),{initialProps:[] as number[]});
 await act(async()=>{await Promise.resolve();});
 expect(state.translation).not.toHaveBeenCalled();
 hook.rerender([2,20]);
 await waitFor(()=>expect(hook.result.current.progress).toBe(10));
 expect(state.translation.mock.calls.flatMap(([,url,init])=>JSON.parse(init.body).texts)).toEqual([...lines.slice(0,5),...lines.slice(20,25)].map(x=>x.line));
});
