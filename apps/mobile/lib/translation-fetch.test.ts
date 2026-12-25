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
