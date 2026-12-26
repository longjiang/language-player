// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useWatchTrack } from './use-watch-track';
import { useSubtitleTranslation } from './use-subtitle-translation';

const auth = vi.hoisted(() => ({
  loading: true, owner: '', isPro: false, confirmed: false, paid: vi.fn(),
}));
vi.mock('@/hooks/use-translation-demand-active',()=>({useTranslationDemandActive:()=>true}));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('@/contexts/AuthContext', () => ({
  readTranslationSession: async (owner: string) => owner === auth.owner ? { token: "token", revision: 1 } : null,
  refreshAccessToken: async () => null,
  useAuth: () => ({ loading: auth.loading, token: auth.owner ? "token" : null, user: auth.owner ? { id: auth.owner } : null }),
}));
vi.mock('@/contexts/SubscriptionContext', () => ({ useSubscription: () => auth }));
vi.mock('@/lib/authenticated-fetch', () => ({ authenticatedFetch: auth.paid }));
vi.mock('@/lib/api-url', () => ({ PYTHON_API_URL: 'https://example.invalid' }));

function fixture(full: boolean) {
  return Response.json({
    scope: full ? 'full' : 'preview', revision: 'fixture', limited: !full,
    lines: Array.from({ length: full ? 60 : 10 }, (_, i) => ({
      starttime: i, l2Line: String(i + 1), l1Line: '',
    })),
  });
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('refetches on delayed Pro and ignores stale preview and full loads', async () => {
  let finish!: (response: Response) => void;
  const pending = () => new Promise<Response>(resolve => { finish = resolve; });
  const guest = vi.fn(async () => fixture(false)).mockImplementationOnce(pending);
  vi.stubGlobal('fetch', guest);
  auth.paid.mockImplementationOnce(async () => fixture(true)).mockImplementationOnce(pending);
  const { result, rerender } = renderHook(() => useWatchTrack('fixture', 'zh'));
  expect(result.current.showLimit).toBe(false);
  Object.assign(auth, { loading: false, owner: 'A', isPro: true, confirmed: true });
  rerender();
  await waitFor(() => expect(result.current.lines).toHaveLength(60));
  await act(async () => finish(fixture(false)));
  expect(result.current.lines).toHaveLength(60);
  expect(result.current.showLimit).toBe(false);
  auth.owner = 'B';
  rerender();
  expect(result.current.lines).toHaveLength(0);
  Object.assign(auth, { owner: '', isPro: false, confirmed: false });
  rerender();
  await waitFor(() => expect(result.current.showLimit).toBe(true));
  await act(async () => finish(fixture(true)));
  expect(result.current.lines).toHaveLength(10);
  expect(auth.paid).toHaveBeenCalledTimes(2);
  expect(auth.paid.mock.calls[0]![1].headers['X-LP-Client']).toBe('ios');
});

it('uses only permitted offsets on a late seek and ignores a stale translation', async () => {
  Object.assign(auth, { loading: false, owner: 'free', isPro: false });
  const lines = Array.from({ length: 10 }, (_, i) => ({ starttime: i, line: String(i) }));
  let finish!: (response: Response) => void;
  const batch = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockImplementation(async () => Response.json({ translated_texts: Array(5).fill('new') }));
  const track = { batch, full: false, limited: true, generated: false, lines: [] };
  const { result, rerender } = renderHook(({ source, index }) =>
    useSubtitleTranslation(source, 'en', 'zh', true, index, undefined, track),
  { initialProps: { source: lines, index: 0 } });
  await waitFor(() => expect(batch).toHaveBeenCalledTimes(1));
  const next = lines.map(line=>({...line,line:line.line+' changed'}));
  rerender({ source: next, index: 9 });
  await waitFor(() => expect(result.current.progress).toBe(10));
  await act(async () => finish(Response.json({ translated_texts: Array(5).fill('stale') })));
  rerender({ source: next, index: 29 });
  expect(result.current.translatedLines[0]?.line).toBe('new');
  expect(batch.mock.calls.map(call => call.slice(1, 3))).toEqual([[0, 5], [5, 5], [0, 5]]);
});

it('does not translate for guests or unresolved auth and resumes with a signed-in owner', async () => {
  const lines = Array.from({length: 10}, (_, i) => ({starttime:i,line:String(i)}));
  const batch = vi.fn(async () => Response.json({translated_texts:Array(5).fill('new')}));
  const track = {batch,full:false,limited:true,generated:false,lines:[]};
  Object.assign(auth,{loading:true,owner:'free',isPro:false});
  const {result,rerender}=renderHook(()=>useSubtitleTranslation(lines,'en','zh',true,0,undefined,track));
  expect(batch).not.toHaveBeenCalled();
  Object.assign(auth,{loading:false,owner:''});
  rerender();
  expect(batch).not.toHaveBeenCalled();
  expect(result.current.loading).toBe(false);
  auth.owner='free';
  rerender();
  await waitFor(()=>expect(result.current.progress).toBe(10));
  auth.owner='';
  rerender();
  expect(result.current.translatedLines).toEqual([]);
});

it('attaches bearer to a free preview translation but not the public transcript', async () => {
  Object.assign(auth,{loading:false,owner:'free',isPro:false,confirmed:true});
  const send=vi.fn(async (url:string,init?:RequestInit)=>url.endsWith('/translate')
    ? Response.json({translated_texts:Array(5).fill('translated')}) : fixture(false));
  vi.stubGlobal('fetch',send);
  const {result}=renderHook(()=>useWatchTrack('fixture','zh'));
  await waitFor(()=>expect(result.current.track).toBeDefined());
  const controller=new AbortController();
  await result.current.track!.batch('translate',0,5,controller.signal,'en');
  expect(send.mock.calls[0]![1]?.headers).not.toHaveProperty('Authorization');
  expect(new Headers(send.mock.calls[1]![1]?.headers).get('Authorization')).toBe('Bearer token');
});

it('keeps current five first, at most one neighbor each way, and reuses identity-only changes',async()=>{
 Object.assign(auth,{loading:false,owner:'free',isPro:false});
 const lines=Array.from({length:50},(_,i)=>({starttime:i,line:String(i)}));
 const batch=vi.fn(async()=>Response.json({translated_texts:Array(5).fill('translated')}));
 const track={batch,full:false,limited:true,generated:false,lines:[]};
 const {result,rerender}=renderHook(({source,index})=>useSubtitleTranslation(source,'en','zh',true,index,undefined,track),{initialProps:{source:lines,index:22}});
 await waitFor(()=>expect(result.current.progress).toBe(15));
 expect(batch.mock.calls.map(c=>c.slice(1,3))).toEqual([[20,5],[25,5],[15,5]]);
 rerender({source:[...lines],index:22});
 expect(batch).toHaveBeenCalledTimes(3);
});
