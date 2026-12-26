import {useEffect,useState} from 'react';
import {authorizedFetch,getAuthState} from './auth';

/** Owner-scoped readiness. Storage events invalidate previously visible results
 * before waiting for refreshed credentials; the dispatch still verifies token. */
export function useTranslationOwner(): string|null {
  const [owner,setOwner]=useState<string|null>(null);
  useEffect(()=>{
    let alive=true, generation=0;
    const load=()=>{
      const id=++generation;
      void getAuthState().then(auth=>{
        if(alive&&id===generation)setOwner(auth?.token&&auth.userId?auth.userId:null);
      }).catch(()=>{if(alive&&id===generation)setOwner(null);});
    };
    const change=(changes:Record<string,chrome.storage.StorageChange>,area:string)=>{
      if(area!=='local'||!changes.lpv_auth)return;
      const next=changes.lpv_auth.newValue;
      setOwner(old=>next?.token&&next?.userId===old?old:null);
      load();
    };
    chrome.storage.onChanged.addListener(change);load();
    return()=>{alive=false;chrome.storage.onChanged.removeListener(change);};
  },[]);
  return owner;
}
export async function authenticatedTranslationFetch(owner:string|null,url:string,init:RequestInit,onDispatch?:()=>boolean):Promise<Response> {
  if(!owner||init.signal?.aborted)throw new DOMException('Translation session unavailable','AbortError');
  const response=await (onDispatch?authorizedFetch(url,init,owner,onDispatch):authorizedFetch(url,init,owner));
  const current=await getAuthState();
  if(!response||!current?.token||current.userId!==owner||init.signal?.aborted)throw new DOMException('Translation session unavailable','AbortError');
  return response;
}
