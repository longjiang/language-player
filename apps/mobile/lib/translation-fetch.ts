import {PRODUCT_VERSION} from '@langplayer/shared';
import { readTranslationSession, refreshAccessToken } from '@/contexts/AuthContext';

export type TranslationSurface = 'watch'|'reader'|'dictionary-context'|'corpus'|'review'|'ui-label'|'subtitle-search'|'text-action'|'unknown';
type Flight={controller:AbortController;users:number;settled:boolean;promise:Promise<Response>};
const flights=new Map<string,Flight>();
const MAX_FLIGHTS=128;
const abortError=()=>Object.assign(new Error('Translation cancelled'),{name:'AbortError'});

/** Exact ordered, owner/session-scoped in-flight reuse only. Each caller gets
 * its own response clone. Cancellation of one follower cannot cancel others;
 * when all leave, abort the transport and remove the key immediately. */
async function joinFlight(key:string,signal:AbortSignal|undefined,work:(signal:AbortSignal)=>Promise<Response>) {
  if(signal?.aborted)throw abortError();
  let flight=flights.get(key);
  const tracked=!flight&&flights.size<MAX_FLIGHTS;
  if(!flight){
    const controller=new AbortController();
    const next:Flight={controller,users:0,settled:false,promise:Promise.resolve(null as unknown as Response)};
    const timeout=setTimeout(()=>controller.abort(),60000);
    next.promise=Promise.resolve().then(()=>work(controller.signal)).finally(()=>{
      next.settled=true;
      clearTimeout(timeout);
      if(flights.get(key)===next)flights.delete(key);
    });
    flight=next;
    if(tracked)flights.set(key,flight);
  }
  flight.users++;
  const active=flight;
  let rejectAbort:((e:Error)=>void)|undefined;
  const onAbort=()=>rejectAbort?.(abortError());
  const cancelled=new Promise<never>((_,reject)=>{rejectAbort=reject;});
  signal?.addEventListener('abort',onAbort,{once:true});
  try {
    const response=await Promise.race([active.promise,cancelled]);
    if(signal?.aborted)throw abortError();
    return response.clone();
  } finally {
    signal?.removeEventListener('abort',onAbort);
    active.users--;
    if(!active.users){
      if(flights.get(key)===active)flights.delete(key);
      // Request headers may resolve before a response clone is consumed.
      // Never abort the successful response body after delivering it.
      if(!active.settled)active.controller.abort();
    }
  }
}

/** Required-account transport for translation only. No anonymous fallthrough,
 * including on a refresh race or missing SecureStore session. */
export function translationFetcher(owner: string | null, surface:TranslationSurface='unknown') {
  return async (url: string, init?: RequestInit): Promise<Response> => {
    const unauthorized = () => new Response(null, { status: 401 });
    const session = owner && !init?.signal?.aborted ? await readTranslationSession(owner) : null;
    if (!owner || !session || init?.signal?.aborted) return unauthorized();
    const key=JSON.stringify([owner,session.revision,surface,url,init?.method??'GET',init?.body??null]);
    return joinFlight(key,init?.signal??undefined,async signal=>{
      const send = (token: string) => {
        if(signal.aborted)throw abortError();
        const headers = new Headers(init?.headers);
        headers.set('Authorization', `Bearer ${token}`);
        headers.set('X-LP-Surface',surface);
        if(!headers.has('X-LP-Demand'))headers.set('X-LP-Demand',surface==='ui-label'?'metadata':surface==='text-action'?'manual':surface==='watch'||surface==='unknown'?'unknown':'visible');
        if(!headers.has('X-LP-Client'))headers.set('X-LP-Client','mobile');
        if(!headers.has('X-LP-Version'))headers.set('X-LP-Version',PRODUCT_VERSION);
        return fetch(url, { ...init, signal, headers });
      };
      let response = await send(session.token);
      if (response.status === 401 && !signal.aborted) {
        const body = await response.clone().json().catch(() => null);
        await refreshAccessToken(session.token, body);
        const refreshed = await readTranslationSession(owner, session.revision);
        if (refreshed && refreshed.token !== session.token && !signal.aborted) response = await send(refreshed.token);
      }
      // Discard late results from an ended session (including same-account
      // logout/login); never cache or deliver them to a new owner.
      return !signal.aborted && await readTranslationSession(owner, session.revision) ? response : unauthorized();
    });
  };
}
