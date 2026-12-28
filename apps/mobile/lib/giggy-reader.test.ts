import { afterEach, expect, it, vi } from 'vitest';
import { readerSpeechEmbeddedNextPage, readerSpeechSentences } from '@langplayer/utils';
import { parsePdfCleanText } from './pdf-clean-text-state';
const mock=vi.hoisted(()=>({
 fetch:vi.fn(),token:vi.fn(async()=> 'test-owner-token'),stored:new Map<string,string>(),
 players:[] as Array<{play:ReturnType<typeof vi.fn>;pause:ReturnType<typeof vi.fn>;remove:ReturnType<typeof vi.fn>;status?: (x:Record<string,unknown>)=>void}>,
 files:[] as Array<{delete:ReturnType<typeof vi.fn>}>,
}));
vi.mock('react-native',()=>({Platform:{OS:'ios'}}));
vi.mock('@/lib/api-url',()=>({PYTHON_API_URL:'http://localhost:5001'}));
vi.mock('@/lib/authenticated-fetch',()=>({authenticatedFetch:mock.fetch}));
vi.mock('expo-secure-store',()=>({getItemAsync:vi.fn((key:string)=>key==='authToken'?mock.token():Promise.resolve(mock.stored.get(key)??null)),setItemAsync:vi.fn(async(key:string,value:string)=>{mock.stored.set(key,value);})}));
vi.mock('expo-file-system',()=>({Paths:{cache:'test-cache'},File:class{
 uri='file:///test.mp3';exists=true;create=vi.fn();write=vi.fn();delete=vi.fn();
 constructor(){mock.files.push(this);}
}}));
vi.mock('../modules/reader-media/src',()=>({readerMediaNative:null}));
vi.mock('expo-audio',()=>({setAudioModeAsync:vi.fn(async()=>{}),createAudioPlayer:vi.fn(()=>{
 const player={play:vi.fn(),pause:vi.fn(),remove:vi.fn(),setPlaybackRate:vi.fn(),addListener:(_name:string,cb:(x:Record<string,unknown>)=>void)=>{
 player.status=cb;return {remove:vi.fn()};
 },status:undefined as ((x:Record<string,unknown>)=>void)|undefined};mock.players.push(player);return player;
})}));
import { GIGGY_SAMPLE, eligibleGiggyText, validVoice, getReaderVoice,setReaderVoice,readerUsesCloud,readerCanAttemptCloud,readerAvailability,markReaderCatalogUnavailable,retryReaderCatalog,clearReaderCloudCooldown,resolveDefaultReaderVoice,giggyReaderPilot,isProductionReaderApi,listReaderVoices,startGiggyReaderSpeech,stopGiggyReaderSpeech,EMPTY_FILTERS,type GiggyVoice } from './giggy-reader';
const voice: GiggyVoice={id:'07689490-9698-43dc-9861-39d077b2d7bd',name:'Mateo Reyes',accent:'Mexican',gender:'male',useCase:'narrative_story',ticket:'a'.repeat(64)};
const mp3=()=>({ok:true,headers:{get:()=> 'audio/mpeg'},arrayBuffer:async()=>new Uint8Array([73,68,51]).buffer}) as unknown as Response;
const settle=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
afterEach(()=>{stopGiggyReaderSpeech();vi.clearAllMocks();vi.unstubAllGlobals();mock.players.splice(0);mock.files.splice(0);});

it('enables all 90 verified languages only on local dev, with independent Chinese varieties',()=>{
 vi.stubGlobal('__DEV__',true);
 expect(Object.keys(GIGGY_SAMPLE)).toHaveLength(90);
 for(const l of Object.keys(GIGGY_SAMPLE))expect(giggyReaderPilot(l)).toBe(true);
 expect(giggyReaderPilot('yue')).toBe(true);expect(giggyReaderPilot('fr')).toBe(true);
 for(const l of ['ca','eu','gl','lv','ase','zh-HK'])expect(giggyReaderPilot(l)).toBe(false);
 vi.stubGlobal('__DEV__',false);expect(giggyReaderPilot('es')).toBe(false);
 expect(eligibleGiggyText('你好')).toBe(true);expect(eligibleGiggyText('Hola')).toBe(true);expect(eligibleGiggyText('...')).toBe(false);
});
it('permits only the canonical production HTTPS backend for enhanced release speech',()=>{
 expect(isProductionReaderApi('https://pythonvps.zerotohero.ca')).toBe(true);
 for(const url of ['http://pythonvps.zerotohero.ca','https://pythonvps.zerotohero.ca.evil.test','https://evil.test/pythonvps.zerotohero.ca','http://localhost:5001'])expect(isProductionReaderApi(url)).toBe(false);
});
it('scopes selected voices to account and language and requests the exact catalog',async()=>{
 setReaderVoice('a','es',voice);
 expect(getReaderVoice('a','es')).toEqual(voice);
 expect(getReaderVoice('a','ja')).toBeNull();expect(getReaderVoice('b','es')).toBeNull();
 mock.fetch.mockResolvedValueOnce({ok:true,json:async()=>({voices:[voice],nextOffset:30,facets:{accent:['Mexican']}})});
 const result=await listReaderVoices('zh','',0,{...EMPTY_FILTERS,gender:'male'},new AbortController().signal);
 expect(result.voices).toEqual([voice]);expect(result.nextOffset).toBe(30);
 expect(mock.fetch.mock.calls[0]![0]).toContain('l2=zh');expect(mock.fetch.mock.calls[0]![0]).toContain('gender=male');
 setReaderVoice('a','es',null);
});
it('holds a pending cloud utterance when paused, resumes, prefetches a short next sentence, and releases the file',async()=>{
 mock.token.mockResolvedValue('audio-session-a');mock.fetch.mockResolvedValue(mp3());
 const callbacks={onDone:vi.fn(),onInterrupted:vi.fn(),onLoading:vi.fn(),nextTexts:['你好','第二句','第三句','第四句']};
 const session=startGiggyReaderSpeech('owner','zh','社区图书馆',voice,1,callbacks,vi.fn());
 expect(session.pause()).toBe(true);
 await settle();expect(mock.players.length).toBe(1);
 expect(mock.players[0]!.play).not.toHaveBeenCalled();
 expect(session.resume()).toBe(true);expect(mock.players[0]!.play).toHaveBeenCalledOnce();
 mock.players[0]!.status?.({playing:true});for(let i=0;i<4;i++)await settle();
 expect(mock.fetch.mock.calls.map(call=>JSON.parse(call[1].body).text)).toEqual(['社区图书馆','你好','第二句','第三句']);
 mock.players[0]!.status?.({playing:false,didJustFinish:true});expect(callbacks.onDone).toHaveBeenCalledOnce();
 expect(mock.players[0]!.remove).toHaveBeenCalledOnce();expect(mock.files[0]!.delete).toHaveBeenCalledOnce();
 const next=startGiggyReaderSpeech('owner','zh','你好',voice,1,{onDone:vi.fn(),onInterrupted:vi.fn()},vi.fn());await settle();
 expect(mock.fetch).toHaveBeenCalledTimes(4);
 next.cancel();
});
it('warms an exact embedded EPUB adjacent spread and reuses its first foreground sentence without a new request', async () => {
 mock.token.mockResolvedValue('rich-epub-fixture');mock.fetch.mockResolvedValue(mp3());
 const pages=[{embeddedText:'Última frase de la página.'},{embeddedText:'La primera empieza aquí. La segunda continúa.\n\nTercera frase.'}];
 const parse=(text:string)=>parsePdfCleanText('fixture',2,text).blocks;
 const hint=readerSpeechEmbeddedNextPage(pages,1,parse);
 const foreground=parse(pages[1]!.embeddedText!).flatMap((block,index)=>block.kind==='text'?readerSpeechSentences(String(index),block.text):[]);
 const first=startGiggyReaderSpeech('owner','es',pages[0]!.embeddedText!,voice,1,{onDone:vi.fn(),onInterrupted:vi.fn(),nextTexts:hint},vi.fn());
 await settle();
 mock.players[0]!.status?.({playing:true});
 for(let i=0;i<6;i++)await settle();
 expect(mock.fetch.mock.calls.map(call=>JSON.parse(call[1].body).text)).toEqual([pages[0]!.embeddedText,...foreground.map(sentence=>sentence.text)]);
 mock.players[0]!.status?.({playing:false,didJustFinish:true});
 const next=startGiggyReaderSpeech('owner','es',foreground[0]!.text,voice,1,{onDone:vi.fn(),onInterrupted:vi.fn()},vi.fn());
 await settle();
 expect(mock.fetch).toHaveBeenCalledTimes(4);
 expect(mock.players).toHaveLength(2);
 next.cancel();first.cancel();
});
it('cancels pending generation without playing a stale result',async()=>{
 mock.token.mockResolvedValue('audio-session-b');
 let resolve!:(value:Response)=>void;
 mock.fetch.mockImplementation(()=>new Promise<Response>(r=>{resolve=r;}));
 const callbacks={onDone:vi.fn(),onInterrupted:vi.fn()};
 const session=startGiggyReaderSpeech('owner','ja','こんにちは',voice,1,callbacks,vi.fn());
 await settle();session.cancel();resolve(mp3());await settle();
 expect(mock.players).toHaveLength(0);expect(callbacks.onInterrupted).toHaveBeenCalledOnce();expect(callbacks.onDone).not.toHaveBeenCalled();
});

it('uses an enhanced default before first read and preserves an explicit System selection',async()=>{
 const owner='default-test';
 expect(readerUsesCloud(owner,'en')).toBe(true);
 mock.fetch.mockResolvedValueOnce({ok:true,json:async()=>({voices:[{...voice,recommended:true}]})});
 expect(await resolveDefaultReaderVoice(owner,'en',new AbortController().signal)).toMatchObject({id:voice.id});
 expect(mock.fetch.mock.calls[0]![0]).toContain('default=1');
 setReaderVoice(owner,'en',null);
 expect(readerUsesCloud(owner,'en')).toBe(false);
 expect(await resolveDefaultReaderVoice(owner,'en',new AbortController().signal)).toBeNull();
 expect(mock.fetch).toHaveBeenCalledOnce();
});
it('does not replace an explicit System choice made during default lookup',async()=>{
 const owner='race-test';
 let resolve!:(response:unknown)=>void;
 mock.fetch.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));
 const pending=resolveDefaultReaderVoice(owner,'ja',new AbortController().signal);
 await settle();
 setReaderVoice(owner,'ja',null);
 resolve({ok:true,json:async()=>({voices:[voice]})});
 expect(await pending).toBeNull();expect(readerUsesCloud(owner,'ja')).toBe(false);
});
it('falls back once only when generation fails before speech',async()=>{
 mock.token.mockResolvedValue('fallback-session');
 mock.fetch.mockRejectedValueOnce(new Error('unavailable'));
 const callbacks={onDone:vi.fn(),onInterrupted:vi.fn()};
 const native={pause:vi.fn(()=>true),resume:vi.fn(()=>true),cancel:vi.fn()};
 const fallback=vi.fn(()=>native);
 const session=startGiggyReaderSpeech('owner','en','A sentence.',voice,1,callbacks,vi.fn(),fallback);
 await settle();
 expect(fallback).toHaveBeenCalledOnce();expect(mock.players).toHaveLength(0);
 expect(session.pause()).toBe(true);expect(session.resume()).toBe(true);session.cancel();
 expect(native.cancel).toHaveBeenCalledOnce();expect(callbacks.onInterrupted).not.toHaveBeenCalled();
 expect(readerAvailability('owner','en').cloudAvailable).toBe(false);expect(readerCanAttemptCloud('owner','en')).toBe(true);clearReaderCloudCooldown();expect(readerCanAttemptCloud('owner','en')).toBe(true);
});

it('restores an explicit System choice for a specific account and language before requesting a default',async()=>{
 const owner='restored-owner';
 mock.stored.set('lp-reader-voice-v1.restored-owner.zh','null');
 expect(await resolveDefaultReaderVoice(owner,'zh',new AbortController().signal)).toBeNull();
 expect(readerUsesCloud(owner,'zh')).toBe(false);
 expect(mock.fetch).not.toHaveBeenCalled();
 expect(readerUsesCloud(owner,'es')).toBe(true);
});

it('reflects catalog failure as unavailable without erasing the preferred voice; Retry restores it',()=>{
 const owner='catalog-failure';setReaderVoice(owner,'ja',voice);
 markReaderCatalogUnavailable(owner,'ja');
 expect(readerAvailability(owner,'ja')).toEqual({catalogAvailable:false,usageLimited:false,cloudAvailable:false});
 expect(getReaderVoice(owner,'ja')).toEqual(voice);
 expect(readerCanAttemptCloud(owner,'ja')).toBe(false);
 retryReaderCatalog(owner,'ja');
 expect(readerAvailability(owner,'ja')).toEqual({catalogAvailable:true,usageLimited:false,cloudAvailable:true});
 expect(getReaderVoice(owner,'ja')).toEqual(voice);
});


it('excludes a previously saved bad voice and does not reselect it',async()=>{
 const bad={...voice,id:'6bb1991d-40e3-56d3-9849-11aa27958c15',name:'Trevor K.'};
 expect(validVoice(bad)).toBe(false);
 setReaderVoice('excluded','en',bad);
 expect(getReaderVoice('excluded','en')).toBeNull();
});


it('holds actual rate-limit failures but lets the following sentence retry temporary playback failure',async()=>{
 const owner='quota-test';setReaderVoice(owner,'es',voice);
 mock.token.mockResolvedValue('quota-session');mock.fetch.mockResolvedValueOnce({ok:false,status:429});
 const callbacks={onDone:vi.fn(),onInterrupted:vi.fn()};
 startGiggyReaderSpeech(owner,'es','Hola',voice,1,callbacks,vi.fn());
 await settle();expect(readerCanAttemptCloud(owner,'es')).toBe(false);expect(readerAvailability(owner,'es').usageLimited).toBe(true);
 clearReaderCloudCooldown();expect(readerCanAttemptCloud(owner,'es')).toBe(true);
});


it('bounds a fresh native cloud load by twenty seconds before fallback', async()=>{
 vi.useFakeTimers();
 try{
  mock.token.mockResolvedValue('native-twenty-second-test');
  mock.fetch.mockImplementation(()=>new Promise<Response>(()=>{}));
  const callbacks={onDone:vi.fn(),onInterrupted:vi.fn(),onLoading:vi.fn()};
  const fallback=vi.fn();
  const session=startGiggyReaderSpeech('native-twenty','es','Esta frase no está en caché.',voice,1,callbacks,vi.fn(),fallback);
  await settle();
  vi.advanceTimersByTime(19999);
  expect(fallback).not.toHaveBeenCalled();
  expect(callbacks.onLoading).toHaveBeenLastCalledWith(true);
  vi.advanceTimersByTime(1);
  expect(fallback).toHaveBeenCalledOnce();
  expect(callbacks.onLoading).toHaveBeenLastCalledWith(false);
  session.cancel();
 }finally{vi.useRealTimers();}
});


it('treats queue congestion as sentence-level fallback, not a throttle',async()=>{
 const owner='busy-test';setReaderVoice(owner,'es',voice);
 mock.token.mockResolvedValue('busy-session');
 mock.fetch.mockResolvedValueOnce({ok:false,status:429,json:async()=>({code:'reader_queue_busy'})});
 const callbacks={onDone:vi.fn(),onInterrupted:vi.fn()};
 startGiggyReaderSpeech(owner,'es','Hola a todos.',voice,1,callbacks,vi.fn());
 await settle();
 expect(readerCanAttemptCloud(owner,'es')).toBe(true);
 expect(readerAvailability(owner,'es').usageLimited).toBe(false);
 expect(getReaderVoice(owner,'es')).toEqual(voice);
});

it('restores a synchronized nondefault ID, rejects stale account metadata, and honors explicit System', async()=>{
 const g=await import('./giggy-reader');
 const owner='synced-native';
 g.applyReaderVoiceSettings(owner,{es:voice.id,ja:null});
 expect(g.readerUsesCloud(owner,'es')).toBe(true);
 expect(g.readerUsesCloud(owner,'ja')).toBe(false);
 mock.fetch.mockResolvedValueOnce({ok:true,json:async()=>({voices:[voice]})});
 expect(await g.resolveDefaultReaderVoice(owner,'es',new AbortController().signal)).toEqual(voice);
 expect(mock.fetch.mock.calls[0]![0]).toContain('voiceId='+voice.id);
 g.applyReaderVoiceSettings(owner,{es:null});
 expect(g.getReaderVoice(owner,'es')).toBeNull();
 expect(g.readerUsesCloud(owner,'es')).toBe(false);
 expect(g.getReaderVoice('different-native','es')).toBeNull();
});

it('keeps cloud cache-first playback available under a hard generation quota and skips speculative requests',async()=>{
 const owner='rolling-cache-native';const g=await import('./giggy-reader');
 setReaderVoice(owner,'es',voice);
 mock.token.mockResolvedValue('rolling-cache-native-token');
 const denial=()=>({ok:false,status:429,json:async()=>({code:'reader_usage_limit',limit_reason:'account_24h'})} as Response);
 mock.fetch.mockResolvedValueOnce(denial()).mockResolvedValueOnce(mp3()).mockResolvedValueOnce(denial());
 const callbacks={onDone:vi.fn(),onInterrupted:vi.fn(),nextTexts:['Do not prefetch.']},fallback=vi.fn();
 startGiggyReaderSpeech(owner,'es','Uncached.',voice,1,callbacks,vi.fn(),fallback);
 await settle();expect(fallback).toHaveBeenCalledOnce();
 expect(readerCanAttemptCloud(owner,'es')).toBe(true);expect(readerAvailability(owner,'es')).toEqual({catalogAvailable:true,usageLimited:true,cloudAvailable:true});
 expect(getReaderVoice(owner,'es')).toEqual(voice);
 const session=startGiggyReaderSpeech(owner,'es','Cached.',voice,1,callbacks,vi.fn(),fallback);
 await settle();expect(mock.players).toHaveLength(1);mock.players[0]!.status?.({playing:true,isLoaded:true});await settle();
 expect(g.readerGenerationLimited(owner,'es')).toBe(true);expect(mock.fetch).toHaveBeenCalledTimes(2);
 session.cancel();
 startGiggyReaderSpeech(owner,'es','Another uncached.',voice,1,callbacks,vi.fn(),fallback);
 await settle();expect(fallback).toHaveBeenCalledTimes(2);expect(mock.fetch).toHaveBeenCalledTimes(3);
 clearReaderCloudCooldown();
});
