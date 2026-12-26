/** Dictionary context follows the same Settings translation preference as
 * transcript/page display, after local settings hydrate. Dictionary
 * definitions and lexical lookup remain independent of that preference. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { baseCode } from '@langplayer/utils';
import {useTranslationOwner} from './translation-auth';
import {translateExtensionBatch} from './translation-batch';
import {useTranslationVisibility} from './use-translation-visibility';

function useTranslationSetting(): boolean | null {
  const [enabled,setEnabled]=useState<boolean|null>(null);
  useEffect(()=>{
    let active=true, changed=false;
    const listener=(changes:Record<string,chrome.storage.StorageChange>,area:string)=>{
      if(area==='local' && changes.showTranslation){
        changed=true;
        if(active)setEnabled(changes.showTranslation.newValue!==false);
      }
    };
    chrome.storage.onChanged.addListener(listener);
    void chrome.storage.local.get('showTranslation').then(values=>{
      if(active&&!changed)setEnabled(values.showTranslation!==false);
    }).catch(()=>{if(active&&!changed)setEnabled(false);});
    return()=>{active=false;chrome.storage.onChanged.removeListener(listener);};
  },[]);
  return enabled;
}
type Result={key:string;translation:string|null;pending:boolean;failed?:boolean};
export function useDictionaryContextTranslation(text:string,l1:string,l2:string){
  const owner=useTranslationOwner();
  const visible=useTranslationVisibility();
  const enabled=useTranslationSetting()===true&&!!owner&&visible&&baseCode(l1)!==baseCode(l2)&&!!text.trim();
  const key=JSON.stringify([owner,l1,l2,text]);
  const [result,setResult]=useState<Result|null>(null);
  const results=useRef(new Map<string,Result>());
  const controllers=useRef(new Map<string,AbortController>());
  const ownerState=useRef({owner,generation:0});
  if(ownerState.current.owner!==owner){ownerState.current={owner,generation:ownerState.current.generation+1};results.current.clear();for(const controller of controllers.current.values())controller.abort();controllers.current.clear();}
  const mounted=useRef(true);
  const currentKey=useRef(key);currentKey.current=key;
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const fetchTranslation=useCallback((retry=false)=>{
    if(!enabled)return;
    const existing=results.current.get(key);
    if(existing&&(!existing.failed||!retry)){setResult(existing);return;}
    const generation=ownerState.current.generation;
    const controller=new AbortController();controllers.current.set(key,controller);
    const pending={key,translation:null,pending:true};
    if(results.current.size>=64&&!results.current.has(key)){const oldest=results.current.keys().next().value;if(oldest!==undefined)results.current.delete(oldest);}
    results.current.set(key,pending);setResult(pending);
    const finish=(next:Result)=>{
      if(ownerState.current.generation!==generation||controller.signal.aborted||controllers.current.get(key)!==controller)return;
      controllers.current.delete(key);
      results.current.set(key,next);
      if(mounted.current&&currentKey.current===key)setResult(next);
    };
    void translateExtensionBatch(owner,[text],l1,l2,'dictionary-context',controller.signal).then(values=>{
      const value=values[0];
      finish({key,translation:typeof value==='string'&&value!==text?value:null,pending:false});
    }).catch(()=>finish({key,translation:null,pending:false,failed:true}));
  },[enabled,key,text,l1,l2,owner]);
  useEffect(()=>{
    fetchTranslation();
    return ()=>{
      const active=controllers.current.get(key);
      if(active){active.abort();controllers.current.delete(key);if(results.current.get(key)?.pending)results.current.delete(key);}
    };
  },[fetchTranslation,key]);
  return {
    enabled,
    translation:enabled&&result?.key===key?result.translation:null,
    translating:enabled&&result?.key===key&&result.pending,
    retry:()=>fetchTranslation(true),
  };
}
