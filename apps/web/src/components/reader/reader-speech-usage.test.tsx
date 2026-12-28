// @vitest-environment jsdom
import {fireEvent,render,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {ReaderSpeechUsagePanel} from './reader-speech-usage';
const state=vi.hoisted(()=>({owner:'fixture-owner' as string|null,fetch:vi.fn()}));
vi.mock('@/hooks/use-translation-owner',()=>({useTranslationOwner:()=>state.owner}));
vi.mock('@/lib/authenticated-fetch',()=>({authenticatedFetch:state.fetch}));
vi.mock('@/hooks/use-t',()=>({useT:()=> (key:string,values?:Record<string,string|number>)=>key+' '+Object.values(values??{}).join(' ')}));
afterEach(()=>{state.fetch.mockReset();state.owner='fixture-owner';});
const usage={used:19000,limit:20000,remaining:1000,next_release_at:'2026-12-29T12:00:00Z',next_release_credits:25};
it('renders real credits and next release, and refreshes only the authenticated owner',async()=>{
 state.fetch.mockResolvedValue({ok:true,json:async()=>usage});
 const view=render(<ReaderSpeechUsagePanel locale="en-US"/>);
 await waitFor(()=>expect(view.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('19000'));
 expect(view.getByText(/19,000 20,000/)).toBeTruthy();
 expect(view.getByText(/quota_remaining 1,000/)).toBeTruthy();
 expect(view.getByText(/quota_next 25/)).toBeTruthy();
 fireEvent.click(view.getByRole('button',{name:/action.refresh/}));
 await waitFor(()=>expect(state.fetch).toHaveBeenCalledTimes(2));
 expect(state.fetch).toHaveBeenLastCalledWith(expect.stringContaining('/reader-speech/usage'),expect.objectContaining({cache:'no-store'}),'fixture-owner');
 view.unmount();
});
it('never displays another owner’s data after account switches',async()=>{
 state.fetch.mockResolvedValueOnce({ok:true,json:async()=>usage}).mockImplementation(()=>new Promise(()=>{}));
 const view=render(<ReaderSpeechUsagePanel locale="en"/>);
 await waitFor(()=>expect(view.getByRole('progressbar')).toBeTruthy());
 state.owner='different-owner';view.rerender(<ReaderSpeechUsagePanel locale="en"/>);
 expect(view.queryByRole('progressbar')).toBeNull();
 state.owner=null;view.rerender(<ReaderSpeechUsagePanel locale="en"/>);
 expect(view.container.textContent).toBe('');
 view.unmount();
});
