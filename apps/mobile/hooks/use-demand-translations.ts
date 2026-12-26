import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {TranslationSurface} from '@/lib/translation-fetch';
import {useTranslationAccess} from '@/hooks/use-translation-access';
import {useSettingsContext} from '@/contexts/SettingsContext';
import {useTranslationDemandActive} from '@/hooks/use-translation-demand-active';
import {PYTHON_API_URL} from '@/lib/api-url';
import {baseCode} from '@langplayer/utils';
import {logwarn} from '@/lib/logger';

export function useDemandTranslations(texts:string[],l1:string,l2:string,forms:(string[]|string|null|undefined)[],keys:string[],visibleKeys:string[],surface:TranslationSurface,enabled=true){
 const {ownerId,fetcher}=useTranslationAccess(surface);
 const focused=useTranslationDemandActive();
 const {getL2,loaded}=useSettingsContext();
 const active=enabled&&!!ownerId&&loaded&&focused&&getL2(baseCode(l2)).display.translation;
 // Source content and exact forms participate in identity. Retain completed
 // compatible rows as scroll/expansion changes, not by transient array index.
 const rows=keys.map((key,i)=>({key, text:texts[i]??'', forms:forms[i]??null, identity:JSON.stringify([key,texts[i],forms[i]??null])}));
 const rowKey=JSON.stringify(rows);
 const visibleKey=JSON.stringify(visibleKeys);
 const cache=useRef(new Map<string,string>());
 const attempted=useRef(new Set<string>());
 const [,update]=useState(0);
 const [loading,setLoading]=useState(false);
 const [retryCounter,retry]=useState(0);
 useLayoutEffect(()=>{
   cache.current.clear();attempted.current.clear();setLoading(false);update(x=>x+1);
 },[ownerId,l1,l2]);
 useEffect(()=>{
   if(!active||!visibleKeys.length)return;
   const byKey=new Map(rows.map(row=>[row.key,row]));
   const missing=visibleKeys.flatMap(key=>{const row=byKey.get(key);return row&&row.text.trim()&&!cache.current.has(row.identity)&&!attempted.current.has(row.identity)?[row]:[];}).slice(0,10);
   if(!missing.length)return;
   const controller=new AbortController();
   let finished=false;
   const run=async()=>{
     if(controller.signal.aborted)return;
     setLoading(true);
     missing.forEach(row=>attempted.current.add(row.identity));
     try {
       const response=await fetcher(`${PYTHON_API_URL}/translate_array`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({texts:missing.map(r=>r.text),l1,l2,forms:missing.map(r=>r.forms)}),signal:controller.signal});
       if(!response.ok)return;
       const data=await response.json();
       if(controller.signal.aborted||!Array.isArray(data?.translated_texts)||data.translated_texts.length!==missing.length)return;
       missing.forEach((row,i)=>{const tr=data.translated_texts[i];if(typeof tr==='string'&&tr.trim()){cache.current.set(row.identity,tr);attempted.current.delete(row.identity);}});
       while(cache.current.size>512)cache.current.delete(cache.current.keys().next().value!);
       while(attempted.current.size>512)attempted.current.delete(attempted.current.values().next().value!);
       update(x=>x+1);
     }catch(err){if(!controller.signal.aborted)logwarn('Visible translation failed',err);}
     finally{finished=true;if(!controller.signal.aborted)setLoading(false);}
   };
   void Promise.resolve().then(run);
   return()=>{controller.abort();setLoading(false);if(!finished)missing.forEach(row=>attempted.current.delete(row.identity));};
 },[active,rowKey,visibleKey,l1,l2,ownerId,fetcher,retryCounter]);
 return {translations:active?rows.map(row=>cache.current.get(row.identity)):[],loading:active&&loading,retry:()=>{attempted.current.clear();retry(x=>x+1);}};
}
