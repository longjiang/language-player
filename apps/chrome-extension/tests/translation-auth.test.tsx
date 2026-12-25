// @vitest-environment jsdom
import {describe,it,expect,vi,beforeEach} from 'vitest';
import {authenticatedTranslationFetch} from '../src/translation-auth';
const auth=vi.hoisted(()=>({authorizedFetch:vi.fn(),getAuthState:vi.fn()}));
vi.mock('../src/auth',()=>auth);
beforeEach(()=>{auth.authorizedFetch.mockReset();auth.getAuthState.mockReset();});
describe('translation authorization transport',()=>{
  it('does not call transport while owner unavailable',async()=>{
    await expect(authenticatedTranslationFetch(null,'https://test/translate_array',{})).rejects.toMatchObject({name:'AbortError'});
    expect(auth.authorizedFetch).not.toHaveBeenCalled();
  });
  it('passes expected owner and rejects response after logout',async()=>{
    auth.authorizedFetch.mockResolvedValue({ok:true});auth.getAuthState.mockResolvedValue(null);
    await expect(authenticatedTranslationFetch('a','https://test/translate_array',{})).rejects.toMatchObject({name:'AbortError'});
    expect(auth.authorizedFetch).toHaveBeenCalledWith('https://test/translate_array',{},'a');
  });
  it('returns matching owner response',async()=>{
    const response={ok:true};auth.authorizedFetch.mockResolvedValue(response);auth.getAuthState.mockResolvedValue({token:'fake',userId:'a'});
    expect(await authenticatedTranslationFetch('a','https://test/translate_array',{})).toBe(response);
  });
});
