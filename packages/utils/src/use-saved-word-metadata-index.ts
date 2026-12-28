'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { matchSavedWordFilters, projectSavedWordFilterPage, SAVED_WORD_FILTER_PAGE, type SavedWordFilterMetadata, type SavedWordFilters } from '@langplayer/shared';
import { compactSavedWordMetadata, SavedWordMetadataVersionChanged, type SavedWordMetadataMap, type SavedWordMetadataStore, type SavedWordMetadataVersion } from './saved-word-metadata-index';
import type { SavedWordFilterCandidate } from './saved-word-filter-metadata';

interface Options<W extends {id:string}> {
  roster:readonly W[]; candidates:readonly W[]; owner:string|null; l2:string; search:string; filters:SavedWordFilters;
  toCandidate:(word:W)=>SavedWordFilterCandidate; getDate:(word:W)=>number|undefined;
  seed:(word:W)=>SavedWordFilterMetadata|undefined;
  loadVersion:(signal:AbortSignal,force:boolean)=>Promise<SavedWordMetadataVersion>;
  resolveBatch:(batch:readonly SavedWordFilterCandidate[],version:SavedWordMetadataVersion,signal:AbortSignal)=>Promise<SavedWordMetadataMap>;
  store:SavedWordMetadataStore;
}
type Snapshot={key:string,values:SavedWordMetadataMap};
const EMPTY:SavedWordMetadataMap=Object.freeze(Object.create(null));
/** Scoped derived index: one validated version per L2, complete prefix before
 * mounting selected cards, bounded background reconciliation. */
export function useSavedWordMetadataIndex<W extends {id:string}>(opts:Options<W>) {
  const {roster,candidates,owner,l2,search,filters,toCandidate,getDate,seed,loadVersion,resolveBatch,store}=opts;
  const scope=JSON.stringify([owner,l2]);
  const selection=JSON.stringify([scope,search,filters]);
  const active=Boolean(filters.pos||filters.level);
  const hasRoster=roster.length>0;
  const [version,setVersion]=useState<{scope:string,value:SavedWordMetadataVersion}|null>(null);
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const liveSnapshot=useRef<Snapshot|null>(null);
  const [error,setError]=useState<string|null>(null);
  const [retryNo,setRetryNo]=useState(0);
  const [page,setPage]=useState({selection,limit:SAVED_WORD_FILTER_PAGE});
  const currentVersion=version?.scope===scope?version.value:null;
  const key=JSON.stringify([scope,currentVersion?.key]);
  const resolved=liveSnapshot.current?.key===key?liveSnapshot.current.values:snapshot?.key===key?snapshot.values:EMPTY;
  const limit=page.selection===selection?page.limit:SAVED_WORD_FILTER_PAGE;
  const ownerRef=useRef(owner);
  useEffect(()=>{
    if(ownerRef.current!==owner){
      const previous=ownerRef.current;ownerRef.current=owner;
      // Initial auth hydration null -> current owner is not logout.
      // Clearing here would destroy a valid durable index on every reopen.
      if(previous!==null)void store.clear().catch(()=>undefined);
    }
  },[owner,store]);

  useEffect(()=>{
    if(!owner||(!hasRoster&&!active))return;
    const controller=new AbortController();
    setError(null);
    const timer=setTimeout(()=>{controller.abort();setError(scope);},15_000);
    void loadVersion(controller.signal,retryNo>0).then(value=>{
      if(!controller.signal.aborted)setVersion(previous=>previous?.scope===scope&&previous.value.key===value.key?previous:{scope,value});
    }).catch(()=>{if(!controller.signal.aborted)setError(scope);}).finally(()=>clearTimeout(timer));
    return()=>{clearTimeout(timer);controller.abort();};
  },[scope,owner,loadVersion,retryNo,hasRoster,active]);
  // Long-lived screens revalidate the opaque dataset token occasionally;
  // a warm query never fetches classifications again while it remains valid.
  useEffect(()=>{
    if(!owner||!hasRoster)return;
    const timer=setInterval(()=>setRetryNo(n=>n+1),5*60_000);
    return()=>clearInterval(timer);
  },[owner,hasRoster]);
  // Read the persisted projection only after obtaining a verified version.
  useEffect(()=>{
    if(!owner||!currentVersion)return;
    let cancelled=false;
    const metadataScope={owner,l2,version:currentVersion.key};
    void (currentVersion.durable?store.read(metadataScope):Promise.resolve({})).catch(()=>({})).then(values=>{
      if(cancelled)return;
      const compact:SavedWordMetadataMap=Object.create(null);
      for(const [id,value] of Object.entries(values)){
        const valid=compactSavedWordMetadata(value);if(valid)compact[id]=valid;
      }
      const previous=liveSnapshot.current?.key===key?liveSnapshot.current.values:EMPTY;
      const next={key,values:Object.assign(Object.create(null),compact,previous)};
      liveSnapshot.current=next;setSnapshot(next);
    });
    return()=>{cancelled=true;};
  },[key,owner,l2,currentVersion,store]);

  const seedMap=useMemo(()=>{
    const values:SavedWordMetadataMap=Object.create(null);
    for(const word of roster){const value=seed(word);if(value)values[word.id]=compactSavedWordMetadata(value);}
    return values;
  },[roster,seed]);
  const lookup=(w:W)=>seedMap[w.id] ?? resolved[w.id];
  const prioritized=useMemo(()=>{
    const ids=new Set<string>();
    const selected=active?candidates.filter(w=>matchSavedWordFilters({...filters,pos:'',level:''},l2,getDate(w)).matches):[];
    return [...selected,...roster].filter(w=>{if(ids.has(w.id))return false;ids.add(w.id);return true;});
  },[active,candidates,roster,filters,l2,getDate]);
  // Request plan keyed by scoped roster/candidates rather than each result
  // update. Two workers at most; preserve completed chunks on demand change.
  const planKey=useMemo(()=>JSON.stringify(prioritized.map(toCandidate)),[prioritized,toCandidate]);
  const latest=useRef({key,resolved,seedMap});latest.current={key,resolved,seedMap};
  useEffect(()=>{
    if(!owner||!currentVersion||snapshot?.key!==key||error===scope||error===selection)return;
    if(currentVersion.fallback)return;
    const controller=new AbortController();
    let cancelled=false;
    const metadataScope={owner,l2,version:currentVersion.key};
    const planned:SavedWordFilterCandidate[]=JSON.parse(planKey);
    // Legacy fallback only demand-resolves selected candidates, never
    // prefetches full dictionary entries for an unfiltered roster.
    const missing=planned.filter(w=>latest.current.seedMap[w.id]==null&&latest.current.resolved[w.id]===undefined);
    const rosterIds=roster.map(w=>w.id);
    const seeds:Record<string,SavedWordFilterMetadata>=Object.fromEntries(Object.entries(latest.current.seedMap).filter((entry):entry is [string,SavedWordFilterMetadata]=>!!entry[1]));
    if(currentVersion.durable)void store.write(metadataScope,seeds,rosterIds).catch(()=>undefined);
    let offset=0;
    const worker=async()=>{
      while(!cancelled){
        const batch=missing.slice(offset,offset+currentVersion.batchSize);offset+=currentVersion.batchSize;
        if(!batch.length)return;
        const timer=setTimeout(()=>{controller.abort();setError(selection);cancelled=true;},15_000);
        const found=await resolveBatch(batch,currentVersion,controller.signal).finally(()=>clearTimeout(timer));
        if(cancelled||controller.signal.aborted||latest.current.key!==key)return;
        const compact:SavedWordMetadataMap=Object.create(null);
        const durable:Record<string,SavedWordFilterMetadata>=Object.create(null);
        for(const candidate of batch){
          const raw=found[candidate.id];
          const valid=compactSavedWordMetadata(raw);
          compact[candidate.id]=valid;
          if(valid&&(valid.posAvailable!==false||valid.levelAvailable!==false))durable[candidate.id]=valid;
        }
        const previous=liveSnapshot.current?.key===key?liveSnapshot.current.values:EMPTY;
        const next={key,values:Object.assign(Object.create(null),previous,compact)};
        liveSnapshot.current=next;
        // Unfiltered metadata backfill must not cause a 4k-card list
        // rerender for every batch. A newly selected filter reads the ref
        // immediately; otherwise publish once at background completion.
        if(active)setSnapshot(next);
        if(currentVersion.durable)await store.write(metadataScope,durable,rosterIds).catch(()=>undefined);
        // A previous 16-ID full-entry fallback retains its bounded demand
        // behavior rather than scanning every rich entry in the background.
        if(currentVersion.fallback)return;
      }
    };
    const count=currentVersion.fallback?1:2;
    void Promise.all(Array.from({length:count},worker)).then(()=>{
      if(!cancelled&&!active&&liveSnapshot.current?.key===key)setSnapshot(liveSnapshot.current);
    }).catch(err=>{
      if(cancelled)return;
      cancelled=true;controller.abort();
      if(err instanceof SavedWordMetadataVersionChanged){liveSnapshot.current=null;setVersion(null);setSnapshot(null);setRetryNo(n=>n+1);}
      else setError(selection);
    });
    return()=>{cancelled=true;controller.abort();};
  // Deliberately not dependent on resolved map: workers consume their own
  // stable queue to avoid cancelling one another after each successful batch.
  },[scope,key,owner,l2,currentVersion,snapshot?.key,selection,planKey,active,error,retryNo,resolveBatch,store]);

  const projected=projectSavedWordFilterPage(candidates,filters,l2,lookup,getDate,limit,
    currentVersion?.fallback?16:Number.MAX_SAFE_INTEGER);
  // Continue original fallback one bounded batch at a time on successful
  // resolution. This separate trigger is only used for an older backend.
  const fallbackPending=currentVersion?.fallback&&active?JSON.stringify(projected.pending.map(toCandidate)):'[]';
  useEffect(()=>{
    if(!currentVersion?.fallback||!active||snapshot?.key!==key||error===scope||error===selection)return;
    const batch:SavedWordFilterCandidate[]=JSON.parse(fallbackPending);
    if(!batch.length)return;
    const controller=new AbortController();
    const timer=setTimeout(()=>{controller.abort();setError(selection);},15_000);
    void resolveBatch(batch,currentVersion,controller.signal).then(found=>{
      if(!controller.signal.aborted&&liveSnapshot.current?.key===key){
        const next={key,values:Object.assign(Object.create(null),liveSnapshot.current.values,found)};
        liveSnapshot.current=next;setSnapshot(next);
      }
    }).catch(()=>{if(!controller.signal.aborted)setError(selection);}).finally(()=>clearTimeout(timer));
    return()=>{clearTimeout(timer);controller.abort();};
  },[fallbackPending,key,currentVersion,active,snapshot?.key,error,selection,resolveBatch]);

  const failed=active&&(error===scope||error===selection);
  const incomplete=active&&candidates.length>0&&(!currentVersion||snapshot?.key!==key||projected.pending.length>0);
  const loading=incomplete&&!failed;
  // Resolved prefix is not complete while earlier candidates remain pending.
  const words=incomplete?[]:projected.words;
  const classified=candidates.filter(w=>lookup(w)!==undefined).length;
  return {...projected,words,loading,error:failed,
    classified,total:candidates.length,
    retry:()=>{setError(null);setRetryNo(n=>n+1);},
    loadMore:()=>{if(!loading&&!failed&&projected.hasMore)setPage(p=>
      (p.selection===selection?p.limit:limit)===limit?{selection,limit:limit+SAVED_WORD_FILTER_PAGE}:p);},
  };
}
