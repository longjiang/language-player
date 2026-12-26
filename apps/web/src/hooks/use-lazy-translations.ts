'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { PYTHON_API_URL } from '@/lib/api-url';
import { useTranslationOwner } from '@/hooks/use-translation-owner';
import { authenticatedTranslationFetch } from '@/lib/authenticated-fetch';
import { logwarn } from '@/lib/logger';

const CHUNK_SIZE = 10;
const ROW_SELECTOR = '[data-translation-index]';

interface UseLazyTranslationsOptions {
  texts: string[];
  l1: string;
  l2: string;
  enabled?: boolean;
  forms?: (string | string[] | null | undefined)[];
}

/** SPEC-154: translate only visible corpus rows (small viewport prefetch),
 * one batch at a time. A scroll/hidden tab drops queued rows; completed
 * results remain available for the same authenticated form/source scope. */
export function useLazyTranslations({texts,l1,l2,enabled=true,forms}:UseLazyTranslationsOptions) {
  const owner=useTranslationOwner();
  enabled=enabled&&!!owner&&l1!==l2;
  const scope=JSON.stringify([owner,l1,l2,texts,forms]);
  const [results,setResults]=useState<{scope:string;values:(string|undefined)[]}>({scope:'',values:[]});
  const [loading,setLoading]=useState(false);
  const [retryCounter,setRetryCounter]=useState(0);
  const containerRef=useRef<HTMLDivElement|null>(null);
  const identityRef=useRef(scope);
  identityRef.current=scope;
  const resultRef=useRef<{scope:string;values:(string|undefined)[];done:Set<number>}>({
    scope:'',values:[],done:new Set(),
  });
  // Avoid resetting for an equivalent array identity, but include highlight
  // forms and language/owner so result indexes cannot be reused incorrectly.
  const requestData=useRef({texts,forms,l1,l2});
  requestData.current={texts,forms,l1,l2};

  useEffect(()=>{
    const el=containerRef.current;
    if(resultRef.current.scope!==scope){
      resultRef.current={scope,values:new Array(requestData.current.texts.length),done:new Set()};
      setResults({scope,values:[]});
    }
    setLoading(false);
    if(!enabled||!el||!requestData.current.texts.length||typeof IntersectionObserver==='undefined')return;
    const controller=new AbortController();
    const visible=new Set<number>();
    let running=false, failed=false;
    const valid=()=>!controller.signal.aborted&&identityRef.current===scope;
    const tabVisible=()=>document.visibilityState!=='hidden';
    const drain=async()=>{
      if(running||failed||!valid()||!tabVisible())return;
      running=true;
      try{
        while(valid()&&tabVisible()){
          const {texts,forms,l1,l2}=requestData.current;
          const current=resultRef.current;
          const indexes=[...visible].filter(i=>i>=0&&i<texts.length&&!current.done.has(i)&&texts[i]?.trim()).sort((a,b)=>a-b).slice(0,CHUNK_SIZE);
          if(!indexes.length)break;
          setLoading(true);
          const chunk=indexes.map(i=>texts[i]!);
          try{
            const res=await authenticatedTranslationFetch(owner,`${PYTHON_API_URL}/translate_array`,{
              method:'POST',headers:{'Content-Type':'application/json','X-LP-Surface':'corpus'},
              body:JSON.stringify({texts:chunk,l1,l2,...(forms?{forms:indexes.map(i=>forms[i]??null)}:{})}),
              signal:controller.signal,
            });
            if(!res.ok)throw new Error(`HTTP ${res.status}`);
            const data=await res.json();
            const translated=data.translated_texts;
            if(!valid())return;
            if(!Array.isArray(translated)||translated.length!==indexes.length||!translated.every((x:unknown)=>typeof x==='string'))throw new Error('Translation alignment mismatch');
            indexes.forEach((idx,i)=>{
              const value=translated[i]!.trim();
              if(value){
                if(value!==chunk[i]!.trim())current.values[idx]=value;
                current.done.add(idx);
              }
            });
            setResults({scope,values:[...current.values]});
            // A partial response must not spin on the remaining indexes.
            if(indexes.some(i=>!current.done.has(i))){failed=true;break;}
          }catch(err){
            if(valid()) {failed=true;logwarn('[LP Web] Corpus translation batch failed',err);}
            break;
          }
        }
      }finally{running=false;if(valid())setLoading(false);}
    };
    // Observe actual list rows, not the entire potentially very long corpus.
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        const index=Number((entry.target as HTMLElement).dataset.translationIndex);
        if(!Number.isInteger(index))continue;
        if(entry.isIntersecting)visible.add(index);else visible.delete(index);
      }
      void drain();
    },{rootMargin:'160px 0px'});
    el.querySelectorAll(ROW_SELECTOR).forEach(row=>observer.observe(row));
    const visibility=()=>{if(document.visibilityState!=='hidden')void drain();};
    document.addEventListener('visibilitychange',visibility);
    return()=>{controller.abort();observer.disconnect();document.removeEventListener('visibilitychange',visibility);};
  },[enabled,owner,scope,retryCounter]);

  const retry=useCallback(()=>setRetryCounter(c=>c+1),[]);
  return {translations:enabled&&results.scope===scope?results.values:[],loading:enabled&&loading,containerRef,retry};
}
