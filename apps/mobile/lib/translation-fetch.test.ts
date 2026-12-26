import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {translationFetcher} from './translation-fetch';
const mock = vi.hoisted(()=>({read:vi.fn(), refresh:vi.fn(), send:vi.fn()}));
vi.mock('@/contexts/AuthContext',()=>({readTranslationSession:mock.read,refreshAccessToken:mock.refresh}));
beforeEach(()=>{vi.resetAllMocks();vi.stubGlobal('fetch',mock.send);});
afterEach(()=>vi.unstubAllGlobals());
describe('required native translation fetch',()=>{
  it('never dispatches without an owner or matching current stored session',async()=>{
    mock.read.mockResolvedValue(null);
    expect((await translationFetcher(null)('/translate')).status).toBe(401);
    expect((await translationFetcher('old')('/translate')).status).toBe(401);
    expect(mock.send).not.toHaveBeenCalled();
  });
  it('attaches bearer and refreshes once on 401 with same session',async()=>{
    mock.read.mockResolvedValueOnce({token:'old',revision:3}).mockResolvedValue({token:'new',revision:3});
    mock.send.mockResolvedValueOnce(Response.json({}, {status:401})).mockResolvedValueOnce(Response.json({translated_text:'one'}));
    mock.refresh.mockResolvedValue('new');
    const result=await translationFetcher('A')('/translate',{method:'POST',body:'{}',headers:{'Content-Type':'application/json'}});
    expect(result.ok).toBe(true);
    expect(mock.send.mock.calls.map(c=>new Headers(c[1].headers).get('Authorization'))).toEqual(['Bearer old','Bearer new']);
    expect(mock.read).toHaveBeenLastCalledWith('A',3);
    expect(mock.refresh).toHaveBeenCalledTimes(1);
  });
  it('discards late response and does not retry after owner/session change',async()=>{
    mock.read.mockResolvedValueOnce({token:'old',revision:3}).mockResolvedValue(null);
    mock.send.mockResolvedValue(Response.json({}, {status:401}));
    mock.refresh.mockResolvedValue(null);
    expect((await translationFetcher('A')('/translate')).status).toBe(401);
    expect(mock.send).toHaveBeenCalledTimes(1);
  });
  it('discards successful result after logout',async()=>{
    mock.read.mockResolvedValueOnce({token:'old',revision:3}).mockResolvedValue(null);
    mock.send.mockResolvedValue(Response.json({translated_text:'secret'}));
    expect((await translationFetcher('A')('/translate')).status).toBe(401);
  });
});

it('coalesces exact ordered concurrent requests, with independent cancellation',async()=>{
 mock.read.mockResolvedValue({token:'token',revision:1});
 let finish!:(r:Response)=>void;
 mock.send.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
 const fetcher=translationFetcher('A','reader'),a=new AbortController(),b=new AbortController();
 const first=fetcher('/translate_array',{method:'POST',body:'{"texts":["1","2"]}',signal:a.signal}).catch(e=>e);
 const second=fetcher('/translate_array',{method:'POST',body:'{"texts":["1","2"]}',signal:b.signal});
 await vi.waitFor(()=>expect(mock.send).toHaveBeenCalledTimes(1));
 a.abort();
 expect((await first).name).toBe('AbortError');
 expect(mock.send.mock.calls[0]![1].signal.aborted).toBe(false);
 finish(Response.json({translated_texts:['one','two']}));
 expect(await (await second).json()).toEqual({translated_texts:['one','two']});
 expect(mock.send.mock.calls[0]![1].signal.aborted).toBe(false);
});
it('never coalesces different order or owner and cancels orphaned shared work',async()=>{
 mock.read.mockResolvedValue({token:'token',revision:1});
 const completions:Array<(r:Response)=>void>=[];
 mock.send.mockImplementation(()=>new Promise(resolve=>completions.push(resolve)));
 const a=new AbortController(),b=new AbortController(),c=new AbortController();
 const first=translationFetcher('A')('/translate_array',{body:'[1,2]',signal:a.signal}).catch(e=>e);
 const second=translationFetcher('A')('/translate_array',{body:'[2,1]',signal:b.signal}).catch(e=>e);
 const third=translationFetcher('B')('/translate_array',{body:'[1,2]',signal:c.signal}).catch(e=>e);
 await vi.waitFor(()=>expect(mock.send).toHaveBeenCalledTimes(3));
 a.abort();b.abort();c.abort();
 await Promise.all([first,second,third]);
 expect(mock.send.mock.calls.every(c=>c[1].signal.aborted)).toBe(true);
 completions.forEach(f=>f(Response.json({translated_texts:['done']})));
});
