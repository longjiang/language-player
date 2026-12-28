import React,{useCallback,useEffect,useRef} from 'react';
import {AppState,Platform,View} from 'react-native';
import * as SQLite from 'expo-sqlite';
import {useFocusEffect} from 'expo-router';
import {StudyTimeCoordinator,StudySurfaceRuntime,StudyTimeDisabledError,canonicalStudyLevel,makeSupportRequestId,type StudyActivity,type StudyQueueRecord,type StudyQueueStorage,type StudyStatus,type StudyOutcome,type StudyResetMetadata,type StudySyncState} from '@langplayer/shared';
import {useAuth} from '@/contexts/AuthContext';
import {supportFeedbackFetch} from '@/lib/support-feedback-fetch';
import {PYTHON_API_URL} from '@/lib/api-url';
import {isOfflineModeEnabled} from '@/lib/offline-mode';
import * as SecureStore from 'expo-secure-store';
import {getConnectivity,subscribeConnectivity} from '@/lib/connectivity';
const clock=()=>({wallMs:Date.now(),monoMs:performance.now()});
let state:StudySyncState={ready:false,pending:0,error:false,changedAt:0};
let ownerId:string|null=null;
const listeners=new Set<()=>void>();
export function getStudyTimeSyncState(){return state;}
export function subscribeStudyTimeSync(callback:()=>void){listeners.add(callback);return()=>{listeners.delete(callback);};}
function publish(next:StudySyncState){
 if(next.ready===state.ready&&next.pending===state.pending&&next.error===state.error&&next.changedAt===state.changedAt&&next.lastResetMs===state.lastResetMs)return;
 state=next;for(const cb of listeners)cb();
}
let dbPromise:Promise<SQLite.SQLiteDatabase>|undefined;
function db(){
 if(!dbPromise)dbPromise=(async()=>{
  const d=await SQLite.openDatabaseAsync('lp-study-time.db');
  await d.execAsync(`PRAGMA journal_mode=WAL;
   CREATE TABLE IF NOT EXISTS study_queue(owner TEXT NOT NULL,session_id TEXT NOT NULL,revision INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(owner,session_id));
   CREATE TABLE IF NOT EXISTS study_status(owner TEXT PRIMARY KEY,payload TEXT NOT NULL);`);
  return d;
 })().catch(e=>{dbPromise=undefined;throw e;});
 return dbPromise;
}
const storage:StudyQueueStorage={
 async list(owner){const d=await db();return (await d.getAllAsync<{payload:string}>('SELECT payload FROM study_queue WHERE owner=?',owner)).map(r=>JSON.parse(r.payload) as StudyQueueRecord);},
 async put(record){const d=await db();await d.runAsync('INSERT INTO study_queue(owner,session_id,revision,payload) VALUES(?,?,?,?) ON CONFLICT(owner,session_id) DO UPDATE SET revision=excluded.revision,payload=excluded.payload WHERE excluded.revision>=study_queue.revision',record.owner,record.interval.sessionId,record.interval.revision,JSON.stringify(record));},
 async remove(owner,id,rev){const d=await db();await d.runAsync('DELETE FROM study_queue WHERE owner=? AND session_id=? AND revision<=?',owner,id,rev);},
 async clear(owner){const d=await db();await d.runAsync('DELETE FROM study_queue WHERE owner=?',owner);await d.runAsync('DELETE FROM study_status WHERE owner=?',owner);},
 async loadStatus(owner){const d=await db(),r=await d.getFirstAsync<{payload:string}>('SELECT payload FROM study_status WHERE owner=?',owner);return r?JSON.parse(r.payload) as StudyStatus:undefined;},
 async clearStatus(owner){const d=await db();await d.runAsync('DELETE FROM study_status WHERE owner=?',owner);},
 async saveStatus(owner,status){const d=await db();await d.runAsync('INSERT INTO study_status(owner,payload) VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload',owner,JSON.stringify(status));}
};
const online=()=>!isOfflineModeEnabled()&&getConnectivity()!=='offline';
const coordinator=new StudyTimeCoordinator(storage,{
 async status(owner){const r=await supportFeedbackFetch(owner,PYTHON_API_URL+'/study-time/status',{});if(r.status===503&&(await r.clone().json().catch(()=>null))?.error==='study_time_disabled')throw new StudyTimeDisabledError();if(!r.ok)throw Error('study_status');return r.json() as Promise<StudyStatus>;},
 async send(owner,intervals){const r=await supportFeedbackFetch(owner,PYTHON_API_URL+'/study-time/intervals',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({owner,intervals})});if(r.status===503&&(await r.clone().json().catch(()=>null))?.error==='study_time_disabled')throw new StudyTimeDisabledError();if(!r.ok)throw Error('study_sync');return(await r.json() as {outcomes:StudyOutcome[]}).outcomes;}
},clock,makeSupportRequestId,()=>ownerId,online,publish);
const runtime=new StudySurfaceRuntime(coordinator,clock);
async function refreshLevel(){
 const l2=runtime.activeL2,owner=ownerId;if(!l2||!owner)return;
 try{const raw=await SecureStore.getItemAsync('zthProgress');if(ownerId===owner&&runtime.activeL2===l2)runtime.setLevel(l2,raw?JSON.parse(raw)?.[l2]?.level:null);}catch{/* preserve verified snapshot on transient read failure */}
}
export async function purgeStudyTime(){
 ownerId=null;runtime.stop();await coordinator.setOwner(null);
}
export function acceptStudyResetMetadata(owner:string,meta:StudyResetMetadata){return coordinator.acceptResetMetadata(owner,meta);}
export function studyDirectInteraction(){runtime.direct();}
export function useStudySurface(activity:StudyActivity,l2:string,enabled=true,entry=true,media?:{position:number;playing:boolean}){
 const token=useRef<object>({});
 const {user,loading}=useAuth();
 const owner=!loading&&user?.id?String(user.id):null;
 useFocusEffect(useCallback(()=>{
  const id=token.current;let cancelled=false;
  // Hydration must precede the first eligible observation, otherwise an
  // unknown-to-known level change consumes the initial study-entry lease.
  if(enabled&&owner)void (async()=>{
   let level:unknown=null;
   try{const raw=await SecureStore.getItemAsync('zthProgress');if(raw)level=JSON.parse(raw)?.[l2]?.level;}catch{/* unavailable remains unknown */}
   if(cancelled||ownerId!==owner)return;
   runtime.enter(id,{activity,l2,source:Platform.OS==='android'?'android':'ios',level:canonicalStudyLevel(level)},entry);
  })();
  return()=>{cancelled=true;runtime.leave(id);};
 },[activity,l2,enabled,entry,owner]));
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
export function StudyTimeRoot({children}:{children:React.ReactNode}){
 const {user,loading}=useAuth();
 if(!loading)ownerId=user?.id?String(user.id):null;
 useEffect(()=>{if(!loading)void coordinator.setOwner(ownerId);},[user?.id,loading]);
 useEffect(()=>{
  runtime.setVisible(AppState.currentState==='active');
  const sub=AppState.addEventListener('change',next=>runtime.setVisible(next==='active'));
  const unsub=subscribeConnectivity(()=>{if(online())void coordinator.flush();});
  const tick=setInterval(()=>runtime.tick(),1000),flush=setInterval(()=>void coordinator.flush(),60_000),levels=setInterval(()=>void refreshLevel(),5000);
  return()=>{clearInterval(tick);clearInterval(flush);clearInterval(levels);sub.remove();unsub();runtime.stop();};
 },[]);
 return <View style={{flex:1}} onStartShouldSetResponderCapture={()=>{runtime.direct();return false;}} onTouchStart={()=>runtime.direct()}>{children}</View>;
}
