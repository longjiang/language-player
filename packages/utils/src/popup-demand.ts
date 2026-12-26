/** SPEC-154: only coalesce exact compatible lexical requests. No persistent
 * result cache: existing dictionary/phrase caches remain authoritative. */
type Pending={controller:AbortController;promise:Promise<unknown>;consumers:number};
const requests=new Map<string,Pending>();
const MAX_PENDING=32;
function aborted(){const error=new Error('Popup request no longer needed');error.name='AbortError';return error;}
export function uniquePopupPhrases(value:unknown):string[]{
  return Array.isArray(value)?[...new Set(value.filter((phrase):phrase is string=>typeof phrase==='string').map(phrase=>phrase.trim()).filter(Boolean))]:[];
}
export function popupDemandKey(operation:'phrases'|'lookup'|'entry',l2:string,text:string,l1?:string,surface?:string,context?:string){
  // Contextual surface permits recovery of the proposed lemma, so it must
  // not coalesce with the same spelling's ordinary dictionary lookup.
  return JSON.stringify([operation,l2,text,l1??'',surface??'',context??null]);
}
export async function coalescedPopupRequest<T>(key:string,signal:AbortSignal,load:(signal:AbortSignal)=>Promise<T>):Promise<T>{
  if(signal.aborted)throw aborted();
  let entry=requests.get(key);
  if(!entry||entry.controller.signal.aborted){
    if(requests.size>=MAX_PENDING&&!entry)throw new Error('Popup lookup queue busy');
    const controller=new AbortController();
    const item:Pending={controller,consumers:0,promise:Promise.resolve(undefined)};
    item.promise=Promise.resolve().then(()=>{
      if(controller.signal.aborted||!item.consumers)throw aborted();
      return load(controller.signal);
    }).finally(()=>{if(requests.get(key)===item)requests.delete(key);});
    void item.promise.catch(()=>{});
    requests.set(key,item);entry=item;
  }
  const target=entry;
  target.consumers++;
  return new Promise<T>((resolve,reject)=>{
    let done=false;
    const finish=(value:unknown,error?:unknown)=>{
      if(done)return;done=true;signal.removeEventListener('abort',cancel);
      target.consumers--;
      if(!target.consumers)target.controller.abort();
      if(error!==undefined)reject(error);else resolve(value as T);
    };
    const cancel=()=>finish(undefined,aborted());
    signal.addEventListener('abort',cancel,{once:true});
    if(signal.aborted){cancel();return;}
    target.promise.then(value=>finish(value),error=>finish(undefined,error));
  });
}

/** Ordered phrase results: prime all exact misses once, localize known
 * entries by identity, and reserve rich fallback for actual remaining misses.
 * A failed independent lookup never discards earlier valid entries. */
export async function resolvePopupPhraseEntries<T>(rawPhrases:unknown,options:{
  signal:AbortSignal;
  read:(phrase:string)=>T[]|undefined;
  primeExact:(phrases:string[])=>Promise<void>;
  localizeExact:(entries:T[])=>Promise<T[]>;
  lookupMissing:(phrase:string)=>Promise<T[]>;
}):Promise<T[]>{
  const phrases=uniquePopupPhrases(rawPhrases);
  if(options.signal.aborted)throw aborted();
  const missing=phrases.filter(phrase=>!options.read(phrase)?.length);
  if(missing.length)await options.primeExact(missing);
  if(options.signal.aborted)throw aborted();
  const results:T[]=[];
  for(const phrase of phrases){
    if(options.signal.aborted)throw aborted();
    const exact=options.read(phrase);
    // undefined means the SQL leg failed or was incomplete, not a confirmed miss.
    if(exact===undefined)continue;
    if(exact.length){
      let localized=exact;
      try{localized=await options.localizeExact(exact);}catch{if(options.signal.aborted)throw aborted();}
      if(options.signal.aborted)throw aborted();
      results.push(...localized);
    }else{
      try{const found=await options.lookupMissing(phrase);if(options.signal.aborted)throw aborted();results.push(...found);}
      catch{if(options.signal.aborted)throw aborted();}
    }
  }
  return results;
}
