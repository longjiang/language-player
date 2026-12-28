import {useEffect,useRef} from 'react';
import {StudyTimeCoordinator,StudySurfaceRuntime,StudyTimeDisabledError,canonicalStudyL2,makeSupportRequestId,type StudyActivity,type StudyQueueRecord,type StudyQueueStorage,type StudyStatus,type StudyOutcome} from '@langplayer/shared';
import {authorizedFetch} from './auth';
import {API_BASE} from './api-config';
const clock=()=>({wallMs:Date.now(),monoMs:performance.now()});
let ownerId:string|null=null;
let levels:Record<string,unknown>={};
let levelsEpoch=0;
export function extensionStudySetLevel(owner:string,l2:string,level:number){if(ownerId===owner){levelsEpoch++;levels={...levels,[l2]:level};runtime.setLevel(l2,level);}}
type Stored=StudyQueueRecord&{key:string};
let dbPromise:Promise<IDBDatabase>|undefined;
function db(){
  if(dbPromise)return dbPromise;
  dbPromise=new Promise((resolve,reject)=>{
    const request=indexedDB.open('lp-extension-study-time-v1',2);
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

const online=()=>navigator.onLine!==false;
const coordinator=new StudyTimeCoordinator(storage,{
 async status(owner){const r=await authorizedFetch(API_BASE+'/study-time/status',{},owner);if(r?.status===503&&(await r.clone().json().catch(()=>null))?.error==='study_time_disabled')throw new StudyTimeDisabledError();if(!r?.ok)throw Error('study_status');return r.json() as Promise<StudyStatus>;},
 async send(owner,intervals){const r=await authorizedFetch(API_BASE+'/study-time/intervals',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({owner,intervals})},owner,()=>ownerId===owner);if(r?.status===503&&(await r.clone().json().catch(()=>null))?.error==='study_time_disabled')throw new StudyTimeDisabledError();if(!r?.ok)throw Error('study_sync');return (await r.json() as {outcomes:StudyOutcome[]}).outcomes;}
},clock,makeSupportRequestId,()=>ownerId,online,()=>{});
const runtime=new StudySurfaceRuntime(coordinator,clock);
export function extensionStudyDirect(){runtime.direct();}
export function extensionStudyMedia(position:number,playing:boolean){if(activeToken)runtime.media(activeToken,position,playing);}
let activeToken:object|null=null;
export function useExtensionStudy(activity:StudyActivity|null,l2:string,tabId:number|null){
 const token=useRef<object>({});
 useEffect(()=>{
   let disposed=false,generation=0;
   const read=async()=>{const g=++generation;const data=await chrome.storage.local.get('lpv_auth');if(disposed||g!==generation)return;
     const next=typeof data.lpv_auth?.userId==='string'?data.lpv_auth.userId:null;
     if(next!==ownerId){coordinator.stopActivity();ownerId=next;levels={};levelsEpoch++;}
     void coordinator.setOwner(next);
     if(next){const epoch=levelsEpoch;const response=await authorizedFetch(API_BASE+'/progress',{},next,()=>ownerId===next);
       if(response?.ok){const payload=await response.json();if(!disposed&&ownerId===next&&epoch===levelsEpoch){
         levels=Object.fromEntries(Object.entries(payload.progress??{}).map(([code,value])=>[code,(value as {level?:unknown})?.level]));
       }}}

   };
   void read().catch(()=>{});
   const changed=(changes:Record<string,chrome.storage.StorageChange>,area:string)=>{
     if(area==='local'&&changes.lpv_auth?.oldValue?.userId!==changes.lpv_auth?.newValue?.userId)void read().catch(()=>{});
   };
   chrome.storage.onChanged.addListener(changed);
   const visible=()=>runtime.setVisible(document.visibilityState==='visible');
   const interaction=(e:Event)=>{const target=e.target instanceof Element?e.target:null;if(e.isTrusted&&target?.closest('.lpv-app-main')&&!target.closest('[data-study-ignore]'))runtime.direct();};
   const tick=setInterval(()=>{const code=runtime.activeL2;if(code)runtime.setLevel(code,levels[code]??levels[canonicalStudyL2(code)??code]);runtime.tick();},1000);
   const flush=setInterval(()=>void coordinator.flush(),60000),levelSync=setInterval(()=>void read().catch(()=>{}),60000);
   document.addEventListener('visibilitychange',visible);visible();
   for(const name of ['pointerdown','keydown','wheel'])document.addEventListener(name,interaction,{capture:true,passive:true});
   const sync=()=>void coordinator.flush();window.addEventListener('online',sync);
   const hide=()=>coordinator.stopActivity();window.addEventListener('pagehide',hide);
   return()=>{disposed=true;clearInterval(tick);clearInterval(flush);clearInterval(levelSync);runtime.stop();chrome.storage.onChanged.removeListener(changed);document.removeEventListener('visibilitychange',visible);for(const name of ['pointerdown','keydown','wheel'])document.removeEventListener(name,interaction,true);window.removeEventListener('online',sync);window.removeEventListener('pagehide',hide);};
 },[]);
 useEffect(()=>{
   const id=token.current;
   if(activity&&tabId!==null){activeToken=id;runtime.enter(id,{activity,l2,source:'extension',level:typeof (levels[l2]??levels[canonicalStudyL2(l2)??l2])==='number'?(levels[l2]??levels[canonicalStudyL2(l2)??l2]) as number:null},false);}
   return()=>{if(activeToken===id)activeToken=null;runtime.leave(id);};
 },[activity,l2,tabId]);
}
