/** SPEC-154: current cue batch first, one directional adjacent batch, only one
 * active consumer. Keep ordered five-line batches and exact context reuse. */
import {useState,useRef,useCallback,useEffect,useMemo} from 'react';
import {translateExtensionBatch} from './translation-batch';
import {WINDOW_CHUNK_SIZE} from './lazy-window';
import {useTranslationVisibility} from './use-translation-visibility';

export interface SubCue {start:number;end:number;text:string;}
interface UseTranslateLinesResult {
  translated:Map<number,string>;loading:boolean;progress:number;error:string|null;retry:()=>void;
}
export function prioritizedTranslationChunks(activeCueIdx:number,total:number,direction:1|-1):number[]{
  if(total<=0||activeCueIdx>=total)return [];
  const current=Math.floor(Math.max(0,activeCueIdx)/WINDOW_CHUNK_SIZE);
  const adjacent=current+direction;
  return [current,...(adjacent>=0&&adjacent<Math.ceil(total/WINDOW_CHUNK_SIZE)?[adjacent]:[])];
}
export function useTranslateLines(cues:SubCue[],l1Code:string,l2Code:string,activeCueIdx:number,enabled:boolean,generation=0,ownerId:string|null=null):UseTranslateLinesResult{
  const visible=useTranslationVisibility();
  const eligible=!!ownerId&&enabled&&visible;
  const [translated,setTranslated]=useState(new Map<number,string>());
  const [error,setError]=useState<string|null>(null);
  const [loading,setLoading]=useState(false);
  const [revision,wake]=useState(0);
  const fetched=useRef(new Set<number>());
  const failed=useRef(new Set<number>());
  const request=useRef<{chunk:number;controller:AbortController;key:string}|null>(null);
  const signature=useMemo(()=>JSON.stringify([ownerId,generation,l1Code,l2Code,cues.map(c=>[c.start,c.end,c.text])]),[ownerId,generation,l1Code,l2Code,cues]);
  const [resultKey,setResultKey]=useState(signature);
  const previous=useRef({index:activeCueIdx,direction:1 as 1|-1});
  if(activeCueIdx!==previous.current.index)previous.current={index:activeCueIdx,direction:activeCueIdx>previous.current.index?1:-1};
  const desired=prioritizedTranslationChunks(activeCueIdx,cues.length,previous.current.direction);
  const desiredKey=desired.join(',');
  const live=useRef({signature,eligible,desired,cues});
  live.current={signature,eligible,desired,cues};
  useEffect(()=>{
    request.current?.controller.abort();request.current=null;
    fetched.current=new Set();failed.current=new Set();
    setTranslated(new Map());setResultKey(signature);setError(null);setLoading(false);
    return ()=>{request.current?.controller.abort();request.current=null;};
  },[signature]);
  useEffect(()=>{
    if(!eligible){
      request.current?.controller.abort();request.current=null;setLoading(false);
    }
  },[eligible]);
  useEffect(()=>{
    if(!eligible||!ownerId||request.current||resultKey!==signature)return;
    const chunk=live.current.desired.find(c=>!fetched.current.has(c)&&!failed.current.has(c));
    if(chunk===undefined)return;
    // On priority failure don't spend on speculative lookahead until retry.
    if(live.current.desired[0]!==chunk&&failed.current.has(live.current.desired[0]))return;
    const first=chunk*WINDOW_CHUNK_SIZE;
    const texts=live.current.cues.slice(first,first+WINDOW_CHUNK_SIZE).map(c=>c.text);
    if(!texts.length)return;
    const controller=new AbortController();
    const operation={chunk,controller,key:signature};
    request.current=operation;setLoading(true);
    void translateExtensionBatch(ownerId,texts,l1Code,l2Code,'watch',controller.signal)
      .then(values=>{
        if(request.current!==operation||controller.signal.aborted||live.current.signature!==signature||!live.current.eligible)return;
        fetched.current.add(chunk);
        setTranslated(old=>{const next=new Map(old);values.forEach((value,i)=>next.set(first+i,value));return next;});
      })
      .catch(err=>{
        if(request.current!==operation||controller.signal.aborted)return;
        failed.current.add(chunk);
        setError('Translation failed');
      })
      .finally(()=>{
        if(request.current!==operation)return;
        request.current=null;setLoading(false);wake(n=>n+1);
      });
  },[eligible,ownerId,l1Code,l2Code,signature,resultKey,desiredKey,revision]);
  const retry=useCallback(()=>{failed.current.clear();setError(null);wake(n=>n+1);},[]);
  return ownerId&&resultKey===signature&&eligible
    ?{translated,loading,progress:translated.size,error,retry}
    :{translated:new Map(),loading:false,progress:0,error:null,retry};
}
