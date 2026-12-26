import {useEffect,useState} from 'react';
import {baseCode} from '@langplayer/utils';
import {useTranslationOwner} from './translation-auth';
import {useTranslationVisibility} from './use-translation-visibility';
import {translateExtensionBatch} from './translation-batch';

/** Settings preview belongs only to the visible Display category. */
export function useSettingsPreviewTranslation(open:boolean,category:string,show:boolean,text:string,l2:string,localeVersion:number):string{
  const owner=useTranslationOwner(),visible=useTranslationVisibility();
  const enabled=!!owner&&open&&category==='display'&&visible&&show&&!!text.trim();
  const key=JSON.stringify([owner,text,l2,localeVersion]);
  const [result,setResult]=useState<{key:string;value:string}|null>(null);
  useEffect(()=>{
    if(!enabled){setResult(null);return;}
    const control=new AbortController();
    void chrome.storage.local.get('l1Language').then(async({l1Language})=>{
      const l1=typeof l1Language==='string'&&l1Language?l1Language:'en';
      if(control.signal.aborted||baseCode(l1)===baseCode(l2))return;
      const values=await translateExtensionBatch(owner,[text],l1,l2,'ui-label',control.signal);
      if(!control.signal.aborted)setResult({key,value:values[0]??''});
    }).catch(()=>{if(!control.signal.aborted)setResult(null);});
    return ()=>control.abort();
  },[enabled,owner,key,text,l2]);
  return enabled&&result?.key===key?result.value:'';
}
