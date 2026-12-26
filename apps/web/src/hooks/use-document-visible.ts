'use client';
import {useSyncExternalStore} from 'react';

function subscribe(onChange:()=>void){
  if(typeof document==='undefined')return()=>{};
  document.addEventListener('visibilitychange',onChange);
  return()=>document.removeEventListener('visibilitychange',onChange);
}
function snapshot(){return typeof document!=='undefined'&&document.visibilityState!=='hidden';}
/** Pause demand while hidden without discarding completed authorized results. */
export function useDocumentVisible(){return useSyncExternalStore(subscribe,snapshot,()=>false);}
