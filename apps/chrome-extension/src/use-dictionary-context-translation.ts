/** Dictionary context follows the same Settings translation preference as
 * transcript/page display, after local settings hydrate. Dictionary
 * definitions and lexical lookup remain independent of that preference. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { baseCode } from '@langplayer/utils';
import { authenticatedTranslationFetch, useTranslationOwner } from './translation-auth';
import { API_BASE } from './api-config';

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
  const enabled=useTranslationSetting()===true&&!!owner&&baseCode(l1)!==baseCode(l2)&&!!text.trim();
  const key=JSON.stringify([owner,l1,l2,text]);
  const [result,setResult]=useState<Result|null>(null);
  const results=useRef(new Map<string,Result>());
  const ownerState=useRef({owner,generation:0});
  if(ownerState.current.owner!==owner){ownerState.current={owner,generation:ownerState.current.generation+1};results.current.clear();}
  const mounted=useRef(true);
  const currentKey=useRef(key);currentKey.current=key;
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const fetchTranslation=useCallback((retry=false)=>{
    if(!enabled)return;
    const existing=results.current.get(key);
    if(existing&&(!existing.failed||!retry)){setResult(existing);return;}
    const generation=ownerState.current.generation;
    const pending={key,translation:null,pending:true};
    results.current.set(key,pending);setResult(pending);
    const finish=(next:Result)=>{
      if(ownerState.current.generation!==generation)return;
      results.current.set(key,next);
      if(mounted.current&&currentKey.current===key)setResult(next);
    };
    void authenticatedTranslationFetch(owner,API_BASE+'/translate_array',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({texts:[text],l1,l2}),
    }).then(async res=>{
      if(!res.ok)throw new Error('Translation failed');
      const data=await res.json(),value=Array.isArray(data.translated_texts)?data.translated_texts[0]:undefined;
      finish({key,translation:typeof value==='string'&&value!==text?value:null,pending:false});
    }).catch(()=>finish({key,translation:null,pending:false,failed:true}));
  },[enabled,key,text,l1,l2,owner]);
  useEffect(()=>{fetchTranslation();},[fetchTranslation]);
  return {
    enabled,
    translation:enabled&&result?.key===key?result.translation:null,
    translating:enabled&&result?.key===key&&result.pending,
    retry:()=>fetchTranslation(true),
  };
}
