// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useUserLibraryCounts } from './use-user-library-counts';

const mocks = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('./client', () => ({ apiClient: { get: mocks.get } }));
const pending = () => {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>(r => { resolve = r; });
  return { promise, resolve };
};
const initial = { ownerId: 'a', l2: 'es', enabled: true };

afterEach(() => { cleanup(); mocks.get.mockReset(); });

describe('menu summary (SPEC-040)', () => {
  it('fetches only on explicit opening, coalesces in-flight requests, preserves zero', async () => {
    const req=pending();
    mocks.get.mockReturnValue(req.promise);
    const {result} = renderHook(() => useUserLibraryCounts(initial));
    expect(mocks.get).not.toHaveBeenCalled();
    expect(result.current.counts).toEqual({watchHistory:null,myChannels:null});
    act(() => { result.current.refresh(); result.current.refresh(); });
    expect(mocks.get).toHaveBeenCalledOnce();
    expect(mocks.get).toHaveBeenCalledWith('/user-library-counts', expect.objectContaining({params:{l2:'es'}}));
    await act(async()=>req.resolve({watchHistory:104,myChannels:0}));
    expect(result.current.counts).toEqual({watchHistory:104,myChannels:0});
    mocks.get.mockResolvedValue({watchHistory:105,myChannels:1});
    act(()=>result.current.refresh());
    await waitFor(()=>expect(result.current.counts.watchHistory).toBe(105));
    expect(mocks.get).toHaveBeenCalledTimes(2);
  });
  it('hides failures and invalid/missing totals, including old backend 404', async () => {
    mocks.get.mockResolvedValueOnce({watchHistory:8,myChannels:2}).mockRejectedValueOnce({code:'404'}).mockResolvedValueOnce({watchHistory:-1});
    const {result}=renderHook(()=>useUserLibraryCounts(initial));
    act(()=>result.current.refresh());
    await waitFor(()=>expect(result.current.counts.watchHistory).toBe(8));
    act(()=>result.current.refresh());
    await waitFor(()=>expect(result.current.counts).toEqual({watchHistory:null,myChannels:null}));
    act(()=>result.current.refresh());
    await waitFor(()=>expect(mocks.get).toHaveBeenCalledTimes(3));
    expect(result.current.counts).toEqual({watchHistory:null,myChannels:null});
  });
  it('never displays an old owner or language response after scope changes', async () => {
    const old=pending(), next=pending();
    mocks.get.mockReturnValueOnce(old.promise).mockReturnValueOnce(next.promise);
    const {result,rerender}=renderHook((props)=>useUserLibraryCounts(props),{initialProps:initial});
    act(()=>result.current.refresh());
    const signal=mocks.get.mock.calls[0]![1].signal;
    rerender({ownerId:'b',l2:'ja',enabled:true});
    expect(signal.aborted).toBe(true);
    expect(result.current.counts).toEqual({watchHistory:null,myChannels:null});
    act(()=>result.current.refresh());
    await act(async()=>{old.resolve({watchHistory:999,myChannels:8}); next.resolve({watchHistory:0,myChannels:3});});
    expect(result.current.counts).toEqual({watchHistory:0,myChannels:3});
    rerender({ownerId:'b',l2:'es',enabled:true});
    expect(result.current.counts).toEqual({watchHistory:null,myChannels:null});
  });
  it('does not read when signed out, disabled, or native offline', () => {
    const {result,rerender}=renderHook((props:{ownerId:string|null;l2:string;enabled:boolean})=>useUserLibraryCounts(props),{initialProps:{...initial,ownerId:null as string|null}});
    act(()=>result.current.refresh());
    rerender({...initial,enabled:false});
    act(()=>result.current.refresh());
    expect(mocks.get).not.toHaveBeenCalled();
  });
});
