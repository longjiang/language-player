import {configureSpeechAudio} from '@/lib/reader-media-audio';
import { useEffect, useState } from 'react';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { blockedReaderVoice, READER_SPEECH_LOOKAHEAD, ReaderSpeechRequestError, readerSpeechRequestError, type ReaderSpeechCallbacks, type ReaderSpeechSession } from '@langplayer/utils';
import { GIGGY_READER_PREVIEWS, isGiggyPilotLanguage } from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';
import { authenticatedFetch } from '@/lib/authenticated-fetch';

export interface GiggyVoice {
  id: string; name: string; accent: string; gender: string; useCase: string; energy?: string; ticket: string; recommended?: boolean;
}
export type VoiceFilters = { accent: string; gender: string; useCase: string; energy: string };
export type VoiceFacets = { [K in keyof VoiceFilters]: string[] };
export const EMPTY_FILTERS: VoiceFilters = { accent:'', gender:'', useCase:'', energy:'' };
export const EMPTY_FACETS: VoiceFacets = { accent:[], gender:[], useCase:[], energy:[] };
const keys = ['accent','gender','useCase','energy'] as const;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Release builds use only the canonical HTTPS API. Local dev retains LAN testing. */
export function isProductionReaderApi(url: string) {
  return /^https:\/\/pythonvps\.zerotohero\.ca\/?$/.test(url);
}
export function giggyReaderPilot(language: string) {
  return isGiggyPilotLanguage(language) && (
    isProductionReaderApi(PYTHON_API_URL) ||
    (typeof __DEV__ !== 'undefined' && __DEV__ &&
    /^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.\d{1,3}\.\d{1,3})(:\d+)?\/?$/.test(PYTHON_API_URL))
  );
}
export function eligibleGiggyText(text: string) {
  return Array.from(text).length <= 500 && /[\p{L}\p{N}]/u.test(text);
}
export function validVoice(v: unknown): v is GiggyVoice {
  if (!v || typeof v !== 'object') return false;
  const x = v as Partial<GiggyVoice>;
  return typeof x.id === 'string' && UUID.test(x.id) && !blockedReaderVoice(x.id,typeof x.name==='string'?x.name:undefined) && typeof x.name === 'string' &&
    typeof x.accent === 'string' && typeof x.gender === 'string' && typeof x.useCase === 'string' &&
    typeof x.ticket === 'string' && /^[a-f0-9]{64}$/.test(x.ticket);
}
const selected = new Map<string,GiggyVoice|null>();
const unavailableUntil = new Map<string,number>();
const transientUnavailable = new Set<string>();
const usageLimited = new Set<string>();
const limitErrors = new Map<string,ReaderSpeechRequestError>();
const catalogUnavailableUntil = new Map<string,number>();
const hydration = new Map<string,Promise<void>>();
const hydrated = new Set<string>();
const selectionKey = (owner:string,language:string)=>JSON.stringify([owner,language]);
const storageKey = (owner:string,language:string)=>`lp-reader-voice-v1.${owner}.${language}`;
const listeners = new Set<() => void>();
const syncedPreferences = new Map<string, string | null>();
const preference = (owner: string, language: string) => syncedPreferences.get(selectionKey(owner, language));
export function applyReaderVoiceSettings(owner: string, preferences: Record<string, string | null>) {
  let changed = false;
  for (const key of syncedPreferences.keys()) {
    const [account, language] = JSON.parse(key) as [string, string];
    if (account === owner && !(language in preferences)) { syncedPreferences.delete(key); changed = true; }
  }
  for (const [language, value] of Object.entries(preferences)) {
    const key = selectionKey(owner, language);
    if (syncedPreferences.get(key) === value) continue;
    syncedPreferences.set(key, value);
    retryReaderCatalog(owner, language);
    changed = true;
  }
  if (changed) listeners.forEach(fn => fn());
}
export function chooseReaderVoice(owner: string, language: string, voice: GiggyVoice | null) {
  syncedPreferences.set(selectionKey(owner, language), voice?.id ?? null);
  setReaderVoice(owner, language, voice);
}

export function getReaderVoice(owner: string | null | undefined, language: string) {
  const voice=owner?selected.get(selectionKey(owner,language)):null;
  const desired = owner ? preference(owner, language) : undefined;
  return voice && desired !== null && (desired === undefined || voice.id === desired) && !blockedReaderVoice(voice.id,voice.name) ? voice : null;
}
export function setReaderVoice(owner: string, language: string, voice: GiggyVoice | null) {
  const desired = preference(owner,language);
  if((voice&&blockedReaderVoice(voice.id,voice.name)) || (desired !== undefined && desired !== (voice?.id ?? null)))return;
  const key=selectionKey(owner,language);
  selected.set(key,voice);
  hydrated.add(key);
  unavailableUntil.delete(key);
  transientUnavailable.delete(key);
  usageLimited.delete(key);limitErrors.delete(key);
  catalogUnavailableUntil.delete(key);
  // Native choice persists across debug reloads, scoped to the signed-in owner and language.
  void SecureStore.setItemAsync(storageKey(owner,language),JSON.stringify(voice)).catch(()=>{});
  listeners.forEach(fn => fn());
}
export async function hydrateReaderVoice(owner:string,language:string) {
  const key=selectionKey(owner,language);
  if(hydrated.has(key))return;
  const inflight=hydration.get(key);if(inflight)return inflight;
  const pending=(async()=>{
    try{
      const raw=await SecureStore.getItemAsync(storageKey(owner,language));
      if(!selected.has(key)&&raw!==null){
        const value:unknown=JSON.parse(raw);
        if(value===null||validVoice(value)){selected.set(key,value);listeners.forEach(fn=>fn());}
      }
    }catch{/* Local storage unavailable; keep the current in-memory preference. */}
    finally{hydrated.add(key);hydration.delete(key);}
  })();
  hydration.set(key,pending);
  return pending;
}
export function readerVoiceIsExplicit(owner:string|null|undefined,language:string) {
  if(!owner)return false;
  const key=selectionKey(owner,language),saved=selected.get(key);
  const desired = preference(owner, language);
  if (desired === null) return true;
  if(saved&&blockedReaderVoice(saved.id,saved.name)){selected.delete(key);return false;}
  return desired !== undefined ? !!getReaderVoice(owner,language) : selected.has(key);
}
export function readerUsesCloud(owner:string|null|undefined,language:string) {
  return !!owner && (!readerVoiceIsExplicit(owner,language)||!!getReaderVoice(owner,language));
}
export function readerAvailability(owner:string|null|undefined,language:string){
  const key=owner?selectionKey(owner,language):'';
  const now=Date.now();
  const catalogAvailable=!!owner&&now>=(catalogUnavailableUntil.get(key)??0);
  return {catalogAvailable,usageLimited:usageLimited.has(key)&&now<(unavailableUntil.get(key)??0),cloudAvailable:catalogAvailable&&!transientUnavailable.has(key)&&(now>=(unavailableUntil.get(key)??0)||!!limitErrors.get(key)?.generationLimited)};
}
export function readerCanAttemptCloud(owner:string|null|undefined,language:string){
  return !!owner && readerUsesCloud(owner,language)&&readerAvailability(owner,language).catalogAvailable&&(Date.now()>=(unavailableUntil.get(selectionKey(owner,language))??0)||!!limitErrors.get(selectionKey(owner,language))?.generationLimited);
}
export function getReaderLimitError(owner:string|null|undefined,language:string){return owner?limitErrors.get(selectionKey(owner,language)):undefined;}
export function readerGenerationLimited(owner:string|null|undefined,language:string){return !!owner&&!!limitErrors.get(selectionKey(owner,language))?.generationLimited&&Date.now()<(unavailableUntil.get(selectionKey(owner,language))??0);}
function markCloudUnavailable(owner:string,language:string,catalog=false,throttle=false,limited=false,error?:ReaderSpeechRequestError){
  const key=selectionKey(owner,language), until=Date.now()+60000;
  if(limited)usageLimited.add(key);else usageLimited.delete(key);
  if(limited&&error)limitErrors.set(key,error);else limitErrors.delete(key);
  if(catalog||throttle)unavailableUntil.set(key,until);
  else transientUnavailable.add(key);
  if(catalog)catalogUnavailableUntil.set(key,until);
  listeners.forEach(fn=>fn());
}
export function markReaderCatalogUnavailable(owner:string,language:string){markCloudUnavailable(owner,language,true);}
export function retryReaderCatalog(owner:string,language:string){
  const key=selectionKey(owner,language);catalogUnavailableUntil.delete(key);unavailableUntil.delete(key);transientUnavailable.delete(key);usageLimited.delete(key);limitErrors.delete(key);listeners.forEach(fn=>fn());
}
export function clearReaderCloudCooldown(){unavailableUntil.clear();catalogUnavailableUntil.clear();transientUnavailable.clear();usageLimited.clear();limitErrors.clear();listeners.forEach(fn=>fn());}
export function useReaderAvailability(owner:string|null|undefined,language:string){
  const [,refresh]=useState(0);
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    const read=()=>{
      if(timer!==undefined)clearTimeout(timer);
      refresh(x=>x+1);
      if(!owner)return;
      const key=selectionKey(owner,language),now=Date.now();
      const deadlines=[unavailableUntil.get(key)??0,catalogUnavailableUntil.get(key)??0].filter(t=>t>now);
      if(deadlines.length)timer=setTimeout(read,Math.min(...deadlines)-now+1);
    };
    listeners.add(read);read();
    return()=>{listeners.delete(read);if(timer!==undefined)clearTimeout(timer);};
  },[owner,language]);
  return readerAvailability(owner,language);
}
export function useReaderVoice(owner: string | null | undefined, language: string) {
  const [,refresh] = useState(0);
  useEffect(()=>{
    const read = () => refresh(v=>v+1);
    listeners.add(read); read();
    if(owner&&giggyReaderPilot(language))void hydrateReaderVoice(owner,language);
    return ()=>{listeners.delete(read);};
  },[owner,language]);
  return getReaderVoice(owner,language);
}
export async function listReaderVoices(language:string, query:string, offset:number, filters:VoiceFilters, signal:AbortSignal) {
  const params = new URLSearchParams({ l2:language, q:query, offset:String(offset), browse:'1' });
  for (const k of keys) if (filters[k]) params.set(k,filters[k]);
  const response = await authenticatedFetch(`${PYTHON_API_URL}/reader-speech/voices?${params}`,{signal});
  if (!response.ok) throw new Error('Voice catalog unavailable');
  const body = await response.json();
  const facet = (k: keyof VoiceFilters):string[] => Array.isArray(body.facets?.[k])
    ? body.facets[k].filter((v:unknown)=>typeof v === 'string' && v.length<=80) : [];
  return {voices:Array.isArray(body.voices)?body.voices.filter(validVoice) as GiggyVoice[]:[],
    facets:{accent:facet('accent'),gender:facet('gender'),useCase:facet('useCase'),energy:['low','medium','high'].filter(v=>facet('energy').includes(v))},
    nextOffset:Number.isInteger(body.nextOffset)&&body.nextOffset>offset?Number(body.nextOffset):null};
}

/** Resolve only the catalog recommendation; this does not synthesize audio.
 * An explicit System or different voice choice always wins a race with this request. */
export async function resolveDefaultReaderVoice(owner:string,language:string,signal:AbortSignal) {
  await hydrateReaderVoice(owner,language);
  if(signal.aborted)throw new Error('Voice catalog cancelled');
  if(readerVoiceIsExplicit(owner,language))return getReaderVoice(owner,language);
  try{
    const desired = preference(owner, language);
    const params=new URLSearchParams({l2:language,...(desired ? {voiceId: desired} : {default:'1'})});
    const response=await authenticatedFetch(`${PYTHON_API_URL}/reader-speech/voices?${params}`,{signal});
    if(!response.ok)throw new Error('Default reader voice unavailable');
    const body=await response.json();
    const voices:Array<GiggyVoice>=Array.isArray(body.voices)?body.voices.filter(validVoice):[];
    if(signal.aborted)throw new Error('Voice catalog cancelled');
    if (desired !== preference(owner, language) || readerVoiceIsExplicit(owner,language)) return getReaderVoice(owner,language);
    const recommended=desired ? voices.find(v=>v.id===desired) : voices.find(v=>v.recommended)??voices[0];
    if(!recommended)throw new Error('No available enhanced voice');
    setReaderVoice(owner,language,recommended);
    return recommended;
  }catch(error){
    if(!signal.aborted&&!readerVoiceIsExplicit(owner,language))markReaderCatalogUnavailable(owner,language);
    throw error;
  }
}

const cache = new Map<string,Uint8Array>();
const prefetching = new Map<string,Promise<Uint8Array>>();
let cacheOwner:string|null=null;
let cacheToken:string|null=null;
const MAX_BYTES=8*1024*1024;
const MAX_COUNT=24;
async function currentToken(owner:string) {
  const token = await SecureStore.getItemAsync('authToken');
  if (cacheOwner!==owner || cacheToken!==token) {cache.clear();prefetching.clear();cacheOwner=owner;cacheToken=token;}
  if (!token) throw new Error('Reader speech needs sign-in');
  return token;
}
const audioKey = (language:string,voice:GiggyVoice,text:string)=>JSON.stringify([language,voice.id,voice.ticket,text]);
async function fetchAudio(owner:string,language:string,text:string,voice:GiggyVoice,signal:AbortSignal,skipPrefetch=false) {
  if(blockedReaderVoice(voice.id,voice.name))throw new Error('Reader voice excluded');
  const token=await currentToken(owner);
  const key=audioKey(language,voice,text);
  const hit=cache.get(key); if(hit){cache.delete(key);cache.set(key,hit);return hit;}
  if(!skipPrefetch){const future=prefetching.get(key);if(future){try{return await future;}catch(error){if(!(error instanceof ReaderSpeechRequestError&&error.queueBusy)||signal.aborted)throw error;}}}
  const res=await authenticatedFetch(`${PYTHON_API_URL}/reader-speech/synthesize`,{
    method:'POST',headers:{'Content-Type':'application/json'},signal,
    body:JSON.stringify({l2:language,text,voiceId:voice.id,ticket:voice.ticket}),
  });
  if(!res.ok)throw await readerSpeechRequestError(res);
  if(!res.headers.get('Content-Type')?.startsWith('audio/mpeg')) throw new Error('Reader speech unavailable');
  const bytes=new Uint8Array(await res.arrayBuffer());
  if(!bytes.length||bytes.length>2*1024*1024)throw new Error('Invalid MP3');
  // Do not retain material across an account or token switch in flight.
  if(!signal.aborted&&cacheOwner===owner&&cacheToken===token&&await SecureStore.getItemAsync('authToken')===token) {
    cache.set(key,bytes);
    let size=[...cache.values()].reduce((sum,v)=>sum+v.length,0);
    while(cache.size>MAX_COUNT||size>MAX_BYTES){const oldest=cache.keys().next().value;if(!oldest)break;size-=cache.get(oldest)!.length;cache.delete(oldest);}
  }
  return bytes;
}
function prefetchNext(owner:string,language:string,text:string|undefined,voice:GiggyVoice) {
  if(!text||!eligibleGiggyText(text))return;
  const key=audioKey(language,voice,text);
  if(cacheOwner!==owner||cache.has(key))return;
  const existing=prefetching.get(key);if(existing)return existing;
  if(prefetching.size)return;
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),50000);
  const future=fetchAudio(owner,language,text,voice,controller.signal,true).finally(()=>{clearTimeout(timeout);if(prefetching.get(key)===future)prefetching.delete(key);});
  prefetching.set(key,future);
  void future.catch(()=>{});
  return future;
}

async function warmNextSentences(owner:string,language:string,texts:readonly string[],voice:GiggyVoice,active:()=>boolean){
  for(const text of texts.slice(0,READER_SPEECH_LOOKAHEAD)){
    if(!active()||readerGenerationLimited(owner,language))return;
    const previous=prefetching.entries().next().value;
    if(previous){try{await previous[1];}catch(error){if(error instanceof ReaderSpeechRequestError&&error.throttle)return;}if(previous[0]===audioKey(language,voice,text))continue;}
    if(!active()||readerGenerationLimited(owner,language))return;
    try{await prefetchNext(owner,language,text,voice);}catch(error){if(error instanceof ReaderSpeechRequestError&&error.throttle)return;}
  }
}

let ongoing:ReaderSpeechSession|null=null;
let serial=0;
export function stopGiggyReaderSpeech() {const old=ongoing;ongoing=null;old?.cancel();}

/** One native player and disposable cache file per utterance; in-flight generation
 * can be paused and resumed without starting another paid request. */
export function startGiggyReaderSpeech(owner:string,language:string,text:string,initialVoice:GiggyVoice|null,rate:number,callbacks:ReaderSpeechCallbacks,speaking:(v:boolean)=>void,fallback?:()=>ReaderSpeechSession|void,continuousReader=false):ReaderSpeechSession {
  stopGiggyReaderSpeech();
  const controller=new AbortController();
  let player:AudioPlayer|null=null;
  let file:File|null=null;
  let subscription:{remove:()=>void}|null=null;
  let paused=false,closed=false,started=false,prefetchStarted=false,prefetchVersion=0;
  let nativeFallback:ReaderSpeechSession|null=null;
  const requestStart=performance.now();
  let timer:ReturnType<typeof setTimeout>|null=setTimeout(()=>finish(false,true),20000);
  const clearTimer=()=>{if(timer!==null)clearTimeout(timer);timer=null;};
  const finish=(done:boolean,unavailable=false,throttle=false,limited=false,error?:ReaderSpeechRequestError)=>{
    if(closed)return;
    closed=true; clearTimer();controller.abort();
    subscription?.remove();subscription=null;
    try{player?.pause();player?.remove();}catch{/* already released */}
    player=null;
    try{if(file?.exists)file.delete();}catch{/* OS cache */}
    file=null;
    if(ongoing===session)ongoing=null;
    speaking(false);callbacks.onLoading?.(false);
    if(unavailable)markCloudUnavailable(owner,language,false,throttle,limited,error);
    if(done)callbacks.onDone();
    else if(unavailable&&!started&&!paused&&fallback) {
      // A provider failure before speech begins may fall back once; never
      // replay a partially spoken sentence or a cancelled request.
      try{nativeFallback=fallback()??null;}catch{callbacks.onInterrupted();}
    }else callbacks.onInterrupted();
  };
  const play=(resuming=false)=>{
    if(closed||paused||!player)return;
    if(!started){clearTimer();timer=setTimeout(()=>finish(false,true),resuming?20000:Math.max(0,20000-(performance.now()-requestStart)));}
    try{player.play();}catch{finish(false,true);}
  };
  const session:ReaderSpeechSession={
    pause(){if(nativeFallback)return nativeFallback.pause();if(closed)return false;paused=true;prefetchStarted=false;prefetchVersion++;if(player)clearTimer();try{player?.pause();}catch{finish(false);return false;}speaking(false);callbacks.onLoading?.(false);return true;},
    resume(){if(nativeFallback)return nativeFallback.resume();if(closed||!paused)return false;paused=false;if(!started)callbacks.onLoading?.(true);play(true);return true;},
    cancel(){if(nativeFallback){nativeFallback.cancel();nativeFallback=null;}else finish(false);},
  };
  ongoing=session;callbacks.onLoading?.(true);
  void(async()=>{
    try{
      const voice=initialVoice??await resolveDefaultReaderVoice(owner,language,controller.signal);
      if(closed)return;
      if(!voice)throw new Error('System voice selected');
      const audio=await fetchAudio(owner,language,text,voice,controller.signal);
      if(closed)return;
      await configureSpeechAudio(continuousReader,true);
      if(closed)return;
      file=new File(Paths.cache,`lp-reader-voice-${Date.now()}-${++serial}.mp3`);file.create();file.write(audio);
      clearTimer();
      player=createAudioPlayer(file.uri,{updateInterval:100});
      player.shouldCorrectPitch=true;player.setPlaybackRate(Math.max(.25,Math.min(2,rate)));
      subscription=player.addListener('playbackStatusUpdate',status=>{
        if(closed)return;
        if(status.error){finish(false,true);return;}
        if(status.isLoaded&&paused)clearTimer();
        if(status.didJustFinish){finish(started&&!paused);return;}
        if(continuousReader&&started&&!paused&&status.isLoaded&&!status.playing&&!status.isBuffering&&status.timeControlStatus==='paused'&&status.duration>0&&status.currentTime<status.duration-0.15){finish(false);return;}
        if(status.playing&&!paused){
          if(!started){started=true;clearTimer();const key=selectionKey(owner,language);const transient=transientUnavailable.delete(key);const limited=!readerGenerationLimited(owner,language)&&usageLimited.delete(key);if(limited)limitErrors.delete(key);if(transient||limited)listeners.forEach(fn=>fn());}
          if(!prefetchStarted){prefetchStarted=true;const version=++prefetchVersion;void warmNextSentences(owner,language,callbacks.nextTexts??[],voice,()=>!closed&&!paused&&version===prefetchVersion);}
          callbacks.onLoading?.(false);speaking(true);
        }
      });
      play();
    }catch(error){if(!closed)finish(false,true,error instanceof ReaderSpeechRequestError&&error.throttle,error instanceof ReaderSpeechRequestError&&error.usageLimited,error instanceof ReaderSpeechRequestError?error:undefined);}
  })();
  return session;
}

export const GIGGY_SAMPLE:Readonly<Record<string,string>> = GIGGY_READER_PREVIEWS;
