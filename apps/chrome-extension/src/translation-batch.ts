/** SPEC-154: bounded exact ordered-batch reuse. A neighboring line or changed
 * request order can change translation meaning; never cache individual rows
 * from a context-rich batch under an independent text key. */
import {getAuthState} from './auth';
import {authenticatedTranslationFetch} from './translation-auth';
import {API_BASE} from './api-config';

export type TranslationSurface='watch'|'reader'|'dictionary-context'|'ui-label'|'text-action';
const allowedSurfaces=new Set<TranslationSurface>(['watch','reader','dictionary-context','ui-label','text-action']);
const MAX_ENTRIES=128;
const MAX_CACHE_CHARS=500_000;
const MAX_IN_FLIGHT=24;
const TTL=15*60_000;
type Entry={promise:Promise<string[]>;controller:AbortController;consumers:number;started:boolean};
const pending=new Map<string,Entry>();
const cached=new Map<string,{values:string[];expires:number;chars:number}>();
let totalChars=0;
let generation=0;
let installed=false;
function abortError(){return new DOMException('Translation no longer needed','AbortError');}
function prune(key:string){
  const old=cached.get(key);if(old){totalChars-=old.chars;cached.delete(key);}
}
export function clearExtensionTranslationCache(){
  ++generation;cached.clear();totalChars=0;
  for(const entry of pending.values())entry.controller.abort();
  pending.clear();
}
function installInvalidation(){
  if(installed)return;
  chrome.storage?.onChanged?.addListener((changes,area)=>{
    if(area!=='local'||!changes.lpv_auth)return;
    const old=changes.lpv_auth.oldValue,next=changes.lpv_auth.newValue;
    if(!next?.token||old?.userId!==next?.userId)clearExtensionTranslationCache();
  });
  installed=true;
}
async function verify(owner:string,signal?:AbortSignal){
  if(signal?.aborted)throw abortError();
  const auth=await getAuthState();
  if(signal?.aborted||!auth?.token||auth.userId!==owner)throw abortError();
}
function save(key:string,values:string[]){
  const chars=key.length+values.reduce((n,v)=>n+v.length,0);
  if(chars>MAX_CACHE_CHARS)return;
  prune(key);
  while(cached.size>=MAX_ENTRIES||totalChars+chars>MAX_CACHE_CHARS){
    const first=cached.keys().next().value;if(first===undefined)break;
    prune(first);
  }
  cached.set(key,{values:[...values],expires:Date.now()+TTL,chars});
  totalChars+=chars;
}
function follow(entry:Entry,signal?:AbortSignal):Promise<string[]>{
  entry.consumers++;
  return new Promise((resolve,reject)=>{
    let done=false;
    const finish=(value?:string[],error?:unknown)=>{
      if(done)return;done=true;signal?.removeEventListener('abort',cancel);
      entry.consumers--;
      // Do not cancel a dispatched relay: doing so cannot guarantee that Flask
      // stops billing. A valid response can still serve a later remount.
      if(!entry.started&&entry.consumers===0)entry.controller.abort();
      if(error!==undefined)reject(error);else resolve([...(value??[])]);
    };
    const cancel=()=>finish(undefined,abortError());
    signal?.addEventListener('abort',cancel,{once:true});
    if(signal?.aborted){cancel();return;}
    entry.promise.then(values=>finish(values),error=>finish(undefined,error));
  });
}
/** Only active authenticated owners can reuse local/app cache data. The
 * server independently checks the bearer before serving a cache or provider. */
export async function translateExtensionBatch(owner:string|null,texts:string[],l1:string,l2:string,surface:TranslationSurface,signal?:AbortSignal):Promise<string[]>{
  if(!owner||signal?.aborted||!allowedSurfaces.has(surface))throw abortError();
  installInvalidation();
  const ownGeneration=generation;
  await verify(owner,signal);
  if(ownGeneration!==generation)throw abortError();
  if(!texts.length)return [];
  const key=JSON.stringify([owner,l1,l2,surface,texts]);
  const hit=cached.get(key);
  if(hit&&hit.expires>Date.now()){
    // LRU without changing expiry.
    cached.delete(key);cached.set(key,hit);
    return [...hit.values];
  }
  prune(key);
  let entry=pending.get(key);
  if(!entry||entry.controller.signal.aborted){
    if(pending.size>=MAX_IN_FLIGHT&&!entry)throw new Error('Translation queue busy');
    const controller=new AbortController();
    const item:Entry={controller,consumers:0,started:false,promise:Promise.resolve([])};
    item.promise=Promise.resolve().then(async()=>{
      if(controller.signal.aborted||!item.consumers||generation!==ownGeneration)throw abortError();
      const response=await authenticatedTranslationFetch(owner,API_BASE+'/translate_array',{
        method:'POST',
        headers:{'Content-Type':'application/json','X-LP-Client':'extension','X-LP-Surface':surface,
          'X-LP-Version':chrome.runtime.getManifest().version.split('.').slice(0,3).join('.')},
        body:JSON.stringify({texts,l1,l2}),signal:controller.signal,
      },()=>{if(!item.consumers)return false;item.started=true;return true;});
      if(!response.ok)throw new Error(`Translation HTTP ${response.status}`);
      const data=await response.json();
      const values=data?.translated_texts;
      if(!Array.isArray(values)||values.length!==texts.length||values.some((v,i)=>typeof v!=='string'||(texts[i].trim()&&!v.trim())))throw new Error('Incomplete translation');
      await verify(owner,controller.signal);
      if(generation!==ownGeneration)throw abortError();
      save(key,values);
      return values as string[];
    }).finally(()=>{if(pending.get(key)===item)pending.delete(key);});
    // Keep no unhandled rejection if the final consumer cancels pre-dispatch.
    void item.promise.catch(()=>{});
    pending.set(key,item);entry=item;
  }
  const values=await follow(entry,signal);
  await verify(owner,signal);
  if(generation!==ownGeneration)throw abortError();
  return values;
}
