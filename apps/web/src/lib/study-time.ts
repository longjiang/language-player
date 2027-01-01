'use client';
import { reviewPilot, ownerStudy } from "./review-pilot";
import {useEffect,useRef} from 'react';
import {useSession} from 'next-auth/react';
import {StudyTimeCoordinator,StudySurfaceRuntime,StudyTimeDisabledError,type StudyActivity,type StudyQueueRecord,type StudyQueueStorage,type StudyStatus,type StudyOutcome,type StudyResetMetadata,type StudySyncState} from '../../../../packages/shared/src/study-time';
import { makeSupportRequestId } from '@langplayer/shared';
import {getTranslationOwner} from '@/lib/auth-tokens';
import {authenticatedFetch} from '@/lib/authenticated-fetch';
import {readStoredLevel} from '@/hooks/use-progress';
import {PYTHON_API_URL} from '@/lib/api-url';

const clock=()=>({wallMs:Date.now(),monoMs:performance.now()});
const initial:StudySyncState={ready:false,pending:0,error:false,changedAt:0};
let state=initial;
const listeners=new Set<()=>void>();
export function getStudyTimeSyncState(){return state;}
export function subscribeStudyTimeSync(callback:()=>void){listeners.add(callback);return()=>{listeners.delete(callback);};}
function publish(next:StudySyncState){
  if(next.ready===state.ready&&next.pending===state.pending&&next.error===state.error&&next.changedAt===state.changedAt&&next.lastResetMs===state.lastResetMs)return;
  state=next;for(const cb of listeners)cb();
}
type Stored=StudyQueueRecord&{key:string};
let dbPromise:Promise<IDBDatabase>|undefined;
function db(){
  if(dbPromise)return dbPromise;
  dbPromise=new Promise((resolve,reject)=>{
    const request=indexedDB.open('lp-study-time-v1',2);
    request.onupgradeneeded=()=>{
      const database=request.result;
      if(!database.objectStoreNames.contains('queue')){
        const store=database.createObjectStore('queue',{keyPath:'key'});
        store.createIndex('owner','owner');
      }
      if(!database.objectStoreNames.contains('status'))database.createObjectStore('status');
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>{dbPromise=undefined;reject(request.error);};
  });
  return dbPromise;
}
function req<T>(r:IDBRequest<T>){return new Promise<T>((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
function done(tx:IDBTransaction){return new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}
const key=(owner:string,id:string)=>owner+':'+id;
const storage:StudyQueueStorage={
  async list(owner){const d=await db();return req<Stored[]>(d.transaction('queue').objectStore('queue').index('owner').getAll(owner));},
  async put(record){
    const d=await db(),tx=d.transaction('queue','readwrite'),complete=done(tx),s=tx.objectStore('queue'),id=key(record.owner,record.interval.sessionId);
    const prior=await req<Stored|undefined>(s.get(id));
    if(!prior||prior.interval.revision<=record.interval.revision)s.put({...record,key:id});
    await complete;
  },
  async remove(owner,id,rev){
    const d=await db(),tx=d.transaction('queue','readwrite'),complete=done(tx),s=tx.objectStore('queue'),k=key(owner,id);
    const prior=await req<Stored|undefined>(s.get(k));
    if(prior&&prior.interval.revision<=rev)s.delete(k);
    await complete;
  },
  async clear(owner){
    const d=await db(),tx=d.transaction(['queue','status'],'readwrite'),complete=done(tx),s=tx.objectStore('queue');
    const keys=await req<IDBValidKey[]>(s.index('owner').getAllKeys(owner));for(const k of keys)s.delete(k);
    tx.objectStore('status').delete(owner);await complete;
  },
  async loadStatus(owner){const d=await db();return req<StudyStatus|undefined>(d.transaction('status').objectStore('status').get(owner));},
  async clearStatus(owner){const d=await db(),tx=d.transaction('status','readwrite'),complete=done(tx);tx.objectStore('status').delete(owner);await complete;},
  async saveStatus(owner,status){const d=await db(),tx=d.transaction('status','readwrite'),complete=done(tx);tx.objectStore('status').put(status,owner);await complete;},
};
const online=()=>typeof navigator!=='undefined'&&navigator.onLine!==false;
const coordinator=new StudyTimeCoordinator(storage,{
  async status(owner){const r=await authenticatedFetch(PYTHON_API_URL+'/study-time/status',undefined,owner);if(r.status===503&&(await r.clone().json().catch(()=>null))?.error==='study_time_disabled')throw new StudyTimeDisabledError();if(!r.ok)throw Error('study_status');return r.json() as Promise<StudyStatus>;},
  async send(owner,intervals){
    const r=await authenticatedFetch(PYTHON_API_URL+'/study-time/intervals',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({owner,intervals})},owner);
    if(r.status===503&&(await r.clone().json().catch(()=>null))?.error==='study_time_disabled')throw new StudyTimeDisabledError();if(!r.ok)throw Error('study_sync');
    return (await r.json() as {outcomes:StudyOutcome[]}).outcomes;
  },
},clock,makeSupportRequestId,getTranslationOwner,online,publish);
const runtime=new StudySurfaceRuntime(coordinator,clock);
export async function purgeStudyTime(){
 runtime.stop();await coordinator.setOwner(null);
}
export function acceptStudyResetMetadata(owner:string,meta:StudyResetMetadata){return coordinator.acceptResetMetadata(owner,meta);}
export function pairedReviewInteraction(key:object, pause:boolean) {
  if (!reviewPilot || ownerStudy) runtime.reviewInteraction(key,pause);
}
export function studyDirectInteraction(){runtime.direct();}
export function useStudySurface(activity:StudyActivity,l2:string,enabled=true,entry=true,media?:{position:number;playing:boolean}){
  const token=useRef<object>({});
  useEffect(()=>{
    const id=token.current;
    if(enabled)runtime.enter(id,{activity,l2,source:'web',level:readStoredLevel(l2)},entry);
    return()=>runtime.leave(id);
  },[activity,l2,enabled,entry]);
  const position=media?.position,playing=media?.playing;
  useEffect(()=>{if(enabled&&position!==undefined&&playing!==undefined)runtime.media(token.current,position,playing);},[enabled,position,playing]);
  return token.current;
}
export function useStudyListening(l2:string,active:boolean){
  const token=useRef<object>({});
  useEffect(()=>{const key=token.current;runtime.listen(key,l2,active);return()=>runtime.listen(key,l2,false);},[l2,active]);
}
export function useStudyAudioProgress(position:number,playing:boolean){
 const token=useRef<object>({});
 useEffect(()=>{runtime.audioSample(token.current,position,playing);},[position,playing]);
 useEffect(()=>{const key=token.current;return()=>runtime.audioSample(key,0,false);},[]);
}
export function studyMediaSample(token:object,position:number,playing:boolean){runtime.media(token,position,playing);}
export function StudyTimeRuntimeBridge(){
  const {status,data}=useSession();
  const owner=(!reviewPilot||ownerStudy)&&status==='authenticated'&&data?.user?.id?String(data.user.id):null;
  useEffect(()=>{if(status!=='loading')void coordinator.setOwner(owner);},[owner,status]);
  useEffect(()=>{
    const sync=()=>void coordinator.flush();
    const visible=()=>runtime.setVisible(document.visibilityState==='visible'&&document.hasFocus());
    visible();
    const onInput=(event:Event)=>{
      // Study page component must have elected an eligible surface. Ignore
      // app header/settings and generic modal controls; never read key/text.
      const node=event.target instanceof Element?event.target:null;
      if(event.isTrusted&&node?.closest('main,[data-study-interaction]')&&!node.closest('[data-study-ignore]'))runtime.direct();
    };
    for(const name of ['pointerdown','keydown','wheel'])document.addEventListener(name,onInput,{capture:true,passive:true});
    document.addEventListener('visibilitychange',visible);window.addEventListener('blur',visible);window.addEventListener('focus',visible);
    window.addEventListener('online',sync);
    const pagehide=()=>coordinator.stopActivity();
    window.addEventListener('pagehide',pagehide);
    const tick=setInterval(()=>{const l2=runtime.activeL2;if(l2)runtime.setLevel(l2,readStoredLevel(l2));runtime.tick();},1000),flush=setInterval(sync,60_000);
    return()=>{
      clearInterval(tick);clearInterval(flush);
      for(const name of ['pointerdown','keydown','wheel'])document.removeEventListener(name,onInput,true);
      document.removeEventListener('visibilitychange',visible);window.removeEventListener('blur',visible);window.removeEventListener('focus',visible);
      window.removeEventListener('online',sync);window.removeEventListener('pagehide',pagehide);
      runtime.stop();
    };
  },[]);
  return null;
}
