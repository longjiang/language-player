import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

export type LocalSourceHandle={localId:string;deviceScope:string};
type Kind='image'|'epub'|'pdf';
const scopeKey='lp_saved_source_device_scope_v1';
const inflight=new Map<string,Promise<string|null>>();
const freshId=()=>[Date.now().toString(36),Math.random().toString(36).slice(2),Math.random().toString(36).slice(2)].join('-');
function read(key:string,create:boolean):Promise<string|null>{
  const pending=inflight.get(key);if(pending)return pending;
  const task=(async()=>{let value=await AsyncStorage.getItem(key);if(!value&&create){value=freshId();await AsyncStorage.setItem(key,value);}return value;})();
  inflight.set(key,task);void task.finally(()=>{if(inflight.get(key)===task)inflight.delete(key);}).catch(()=>{});
  return task;
}
export async function mobileLocalHandle(owner:string,kind:Kind,id:string,addedAt:number,create=false):Promise<LocalSourceHandle|undefined>{
  if(!owner||!id||!Number.isFinite(addedAt)||addedAt<=0)return undefined;
  const key='lp_saved_source_resource_v1:'+JSON.stringify([owner,kind,id,addedAt]);
  const [deviceScope,localId]=await Promise.all([read(scopeKey,create),read(key,create)]);
  return deviceScope&&localId?{deviceScope,localId}:undefined;
}
export function useMobileLocalHandle(owner:string|undefined,kind:Kind,id:string|undefined,addedAt:number|undefined,sha?:string):LocalSourceHandle|undefined{
  const key=JSON.stringify([owner,kind,id,addedAt]);
  const [state,setState]=useState<{key:string;handle?:LocalSourceHandle}|null>(null);
  useEffect(()=>{
    let alive=true;
    if(owner&&id&&addedAt)void mobileLocalHandle(owner,kind,id,addedAt,true).then(handle=>{if(alive)setState({key,handle});}).catch(()=>{});
    return()=>{alive=false;};
  },[key,sha]);
  return state?.key===key?state.handle:undefined;
}
