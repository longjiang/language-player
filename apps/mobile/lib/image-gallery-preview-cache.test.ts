import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sha256Hex } from './sha256';
const m=vi.hoisted(()=>({files:new Map<string,string|Uint8Array>(),dirs:new Set<string>(),owner:'owner-one',online:true,fetch:vi.fn<typeof fetch>(),sign:vi.fn()}));
vi.mock('expo-secure-store',()=>({getItemAsync:async(key:string)=>key==='authToken'?(m.owner?'fixture-token':null):JSON.stringify({id:m.owner})}));
vi.mock('./connectivity',()=>({getConnectivity:()=>m.online?'online':'offline'}));
vi.mock('./offline-mode',()=>({isOfflineModeEnabled:()=>!m.online}));
vi.mock('./api-url',()=>({PYTHON_API_URL:'https://api.test'}));
vi.mock('./shelf-sync',()=>({freshGalleryImageUrl:m.sign}));
vi.mock('expo/fetch',()=>({fetch:m.fetch}));
vi.mock('expo-file-system',()=>({File:class{
 constructor(readonly uri:string){}create(){}write(bytes:Uint8Array){m.files.set(this.uri,new Uint8Array(bytes));}
 async arrayBuffer(){const v=m.files.get(this.uri);if(!(v instanceof Uint8Array))throw Error('missing');return v.slice().buffer;}
}}));
vi.mock('expo-file-system/legacy',()=>({
 cacheDirectory:'file:///cache/',makeDirectoryAsync:async(uri:string)=>{m.dirs.add(uri);},
 getInfoAsync:async(uri:string)=>({exists:m.files.has(uri)||m.dirs.has(uri),isDirectory:m.dirs.has(uri),size:m.files.get(uri)?.length}),
 readDirectoryAsync:async(uri:string)=>[...m.files.keys()].filter(k=>k.startsWith(uri)).map(k=>k.slice(uri.length)).filter(k=>!k.includes('/')),
 readAsStringAsync:async(uri:string)=>{const v=m.files.get(uri);if(typeof v!=='string')throw Error('missing');return v;},
 writeAsStringAsync:async(uri:string,v:string)=>{m.files.set(uri,v);},
 deleteAsync:async(uri:string)=>{for(const k of m.files.keys())if(k===uri||k.startsWith(uri.endsWith('/')?uri:uri+'/'))m.files.delete(k);m.dirs.delete(uri);},
 moveAsync:async({from,to}:{from:string;to:string})=>{const v=m.files.get(from);if(v===undefined)throw Error('missing');m.files.set(to,v);m.files.delete(from);},
 copyAsync:async({from,to}:{from:string;to:string})=>{const v=m.files.get(from);if(!(v instanceof Uint8Array))throw Error('missing');m.files.set(to,v.slice());},
}));
const JPEG=new Uint8Array([255,216,255,1,2,255,217]),owner='owner-one',target='file:///documents/image_reader/es/new.jpg';
const response=(bytes=JPEG,mime='image/jpeg')=>new Response(bytes as BodyInit,{headers:{'content-type':mime,'content-length':String(bytes.length)}});
const mod=()=>import('./image-gallery-preview-cache');
let sha:string;
beforeEach(async()=>{vi.useRealTimers();await(await mod()).clearGalleryPreviews();m.files.clear();m.dirs.clear();m.owner=owner;m.online=true;
 sha=await sha256Hex(JPEG);m.fetch.mockReset().mockImplementation(async()=>response());m.sign.mockReset().mockImplementation(async()=> 'https://api.test/files/image-0001?kind=image&t=synthetic');});
describe('private native online-only gallery preview bytes',()=>{
 it('coalesces gallery and dashboard, verifies SHA, restores offline after module restart without signed tokens',async()=>{
  const c=await mod();const [a,b]=await Promise.all([c.getGalleryPreview(owner,sha),c.getGalleryPreview(owner,sha)]);
  expect(a).toBeTruthy();expect(a).toBe(b);expect(m.fetch).toHaveBeenCalledTimes(1);expect(m.sign).toHaveBeenCalledTimes(1);
  expect(m.files.get(a!)).toEqual(JPEG);expect(m.files.has(target)).toBe(false);
  expect([...m.files.values()].filter(v=>typeof v==='string').join(' ')).not.toContain('t=synthetic');
  vi.resetModules();m.online=false;expect(await(await mod()).getGalleryPreview(owner,sha,false)).toBe(a);
  expect(m.fetch).toHaveBeenCalledTimes(1);
 });
 it('explicit open copies identical verified cached source without another download',async()=>{
  const c=await mod();expect(await c.getGalleryPreview(owner,sha)).toBeTruthy();m.online=false;
  expect(await c.copyGalleryPreviewForOpen(owner,sha,target)).toBe(true);expect(m.files.get(target)).toEqual(JPEG);
  expect(m.fetch).toHaveBeenCalledTimes(1);expect(m.files.has(target+'.preview.part')).toBe(false);
 });
 it('rejects and discards a corrupted local preview on promotion',async()=>{
  const c=await mod();const uri=await c.getGalleryPreview(owner,sha);m.files.set(uri!,new Uint8Array(JPEG.length).fill(9));
  expect(await c.copyGalleryPreviewForOpen(owner,sha,target)).toBe(false);
  expect(m.files.has(uri!)).toBe(false);expect(m.files.has(target)).toBe(false);
 });
 it('rejects wrong SHA even if valid raster, non-raster MIME, oversized body or foreign host',async()=>{
  const c=await mod();expect(await c.getGalleryPreview(owner,'a'.repeat(64))).toBeNull();
  m.fetch.mockResolvedValueOnce(response(JPEG,'text/html'));expect(await c.getGalleryPreview(owner,sha)).toBeNull();
  m.fetch.mockResolvedValueOnce(response(new Uint8Array(2_000_001)));expect(await c.getGalleryPreview(owner,sha)).toBeNull();
  m.sign.mockResolvedValueOnce('https://foreign.test/files/image-0001?kind=image');expect(await c.getGalleryPreview(owner,sha)).toBeNull();
  expect([...m.files.keys()].filter(k=>k.endsWith('.img'))).toHaveLength(0);
 });
 it('isolates owners and revokes deletion; a new complete inventory can authorize the same content again',async()=>{
  const c=await mod();const a=await c.getGalleryPreview(owner,sha);m.owner='owner-two';
  expect(await c.getGalleryPreview(owner,sha)).toBeNull();expect(await c.copyGalleryPreviewForOpen(owner,sha,target)).toBe(false);
  const b=await c.getGalleryPreview(m.owner,sha);expect(b).not.toBe(a);
  await c.pruneGalleryPreviews(m.owner,[]);expect(m.files.has(b!)).toBe(false);expect(await c.getGalleryPreview(m.owner,sha)).toBeNull();
  await c.pruneGalleryPreviews(m.owner,[sha]);expect(await c.getGalleryPreview(m.owner,sha)).toBeTruthy();
  await c.revokeGalleryPreview(m.owner,sha);expect(await c.getGalleryPreview(m.owner,sha)).toBeNull();
 });
 it('generation fences delayed responses on logout',async()=>{
  const c=await mod();let complete!:(r:Response)=>void;m.fetch.mockReturnValue(new Promise(r=>complete=r));
  const p=c.getGalleryPreview(owner,sha);await vi.waitFor(()=>expect(m.fetch).toHaveBeenCalledOnce());
  m.owner='';await c.clearGalleryPreviews();complete(response());expect(await p).toBeNull();expect(m.files.size).toBe(0);
 });
 it('one fresh retry on transient failure, no retry for missing image',async()=>{
  const c=await mod();m.fetch.mockResolvedValueOnce(new Response('',{status:503}));expect(await c.getGalleryPreview(owner,sha)).toBeTruthy();expect(m.sign).toHaveBeenCalledTimes(2);
  m.fetch.mockResolvedValueOnce(new Response('',{status:404}));expect(await c.getGalleryPreview(owner,'b'.repeat(64))).toBeNull();expect(m.sign).toHaveBeenCalledTimes(3);
 });
 it('bounded signing deadline and 64-entry LRU',async()=>{
  const c=await mod();vi.useFakeTimers();m.sign.mockImplementation(()=>new Promise(()=>{}));
  try{const p=c.getGalleryPreview(owner,sha);await vi.advanceTimersByTimeAsync(0);expect(m.sign).toHaveBeenCalledTimes(1);await vi.advanceTimersByTimeAsync(10000);expect(m.sign).toHaveBeenCalledTimes(2);await vi.advanceTimersByTimeAsync(10000);expect(await p).toBeNull();}
  finally{vi.useRealTimers();}
  m.sign.mockImplementation(async()=> 'https://api.test/files/image-0001?kind=image&t=synthetic');
  let t=1000;const clock=vi.spyOn(Date,'now').mockImplementation(()=>t++);
  try{let first:string|null=null;for(let i=0;i<65;i++){const bytes=new Uint8Array([255,216,255,i,255,217]);const key=await sha256Hex(bytes);m.fetch.mockResolvedValueOnce(response(bytes));const uri=await c.getGalleryPreview(owner,key);expect(uri).toBeTruthy();if(i===0)first=uri;}
   expect([...m.files.keys()].filter(k=>k.endsWith('.img'))).toHaveLength(64);expect(m.files.has(first!)).toBe(false);
  }finally{clock.mockRestore();}
 });
});
