import { beforeEach, describe, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({
  files: new Map<string, string | Uint8Array>(), dirs: new Set<string>(),
  owner: 'owner-one', online: true, fetch: vi.fn<typeof fetch>(), sign: vi.fn(),
}));
vi.mock('expo-secure-store', () => ({getItemAsync: async (key: string) => key === 'authToken' ? (m.owner ? 'fixture-token' : null) : JSON.stringify({id:m.owner})}));
vi.mock('./connectivity', () => ({getConnectivity: () => m.online ? 'online' : 'offline'}));
vi.mock('./offline-mode', () => ({isOfflineModeEnabled: () => !m.online}));
vi.mock('./api-url', () => ({PYTHON_API_URL:'https://api.test'}));
vi.mock('./shelf-sync', () => ({bookCoverUrl:m.sign, ShelfError:class extends Error {status=500;}}));
vi.mock('expo/fetch', () => ({fetch:m.fetch}));
vi.mock('expo-file-system', () => ({File:class {constructor(readonly uri:string){} create(){} write(bytes:Uint8Array){m.files.set(this.uri,new Uint8Array(bytes));}}}));
vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory:'file:///cache/', makeDirectoryAsync:async (uri:string)=>{m.dirs.add(uri);},
  getInfoAsync:async (uri:string)=>({exists:m.files.has(uri)||m.dirs.has(uri),isDirectory:m.dirs.has(uri),size:m.files.get(uri)?.length}),
  readDirectoryAsync:async (uri:string)=>[...m.files.keys()].filter(k=>k.startsWith(uri)).map(k=>k.slice(uri.length)).filter(k=>!k.includes('/')),
  readAsStringAsync:async (uri:string)=>{const v=m.files.get(uri);if(typeof v!=='string')throw Error('missing');return v;},
  writeAsStringAsync:async(uri:string,v:string)=>{m.files.set(uri,v);},
  deleteAsync:async(uri:string)=>{for(const k of m.files.keys())if(k===uri||k.startsWith(uri.endsWith('/')?uri:uri+'/'))m.files.delete(k);m.dirs.delete(uri);},
  moveAsync:async({from,to}:{from:string;to:string})=>{const v=m.files.get(from);if(v===undefined)throw Error('missing');m.files.set(to,v);m.files.delete(from);},
}));
const valid=new Uint8Array([255,216,255,1,2,255,217]);
const image=()=>new Response(valid,{headers:{'content-type':'image/jpeg','content-length':String(valid.length)}});
const sign=(id:string)=>Promise.resolve(`https://api.test/files/${id}?t=synthetic`);
const cache=()=>import('./book-cover-cache');
const owner='owner-one', id='cover-0001';
beforeEach(async()=>{vi.useRealTimers();await (await cache()).clearBookCovers();m.files.clear();m.dirs.clear();m.owner=owner;m.online=true;m.fetch.mockReset().mockImplementation(async()=>image());m.sign.mockReset().mockImplementation(sign);});
describe('owner-scoped persistent book-cover cache',()=>{
  it('coalesces callers, restores durable bytes after cold module and works offline',async()=>{
    const c=await cache();const hits=await Promise.all([c.getBookCover(owner,id),c.getBookCover(owner,id)]);
    expect(hits[0]).toBeTruthy();expect(hits[0]).toBe(hits[1]);expect(m.sign).toHaveBeenCalledTimes(1);expect(m.fetch).toHaveBeenCalledTimes(1);
    expect(m.files.get(hits[0]!)).toEqual(valid);expect([...m.files.values()].filter(v=>typeof v==='string').join(' ')).not.toContain('synthetic');
    vi.resetModules();m.online=false;expect(await (await cache()).getBookCover(owner,id)).toBe(hits[0]);expect(m.fetch).toHaveBeenCalledTimes(1);
  });
  it('rejects a mismatched owner and removes prior files on sign-out',async()=>{
    const c=await cache();const uri=await c.getBookCover(owner,id);expect(uri).toBeTruthy();m.owner='owner-two';
    expect(await c.getBookCover(owner,id)).toBeNull();const next=await c.getBookCover(m.owner,id);expect(next).not.toBe(uri);expect(next).toBeTruthy();
    m.owner='';await c.clearBookCovers();expect(m.files.size).toBe(0);expect(await c.getBookCover(owner,id)).toBeNull();
  });
  it('does not republish a delayed response after logout',async()=>{
    const c=await cache();let finish!:(res:Response)=>void;m.fetch.mockReturnValue(new Promise(r=>{finish=r;}));
    const pending=c.getBookCover(owner,id);await vi.waitFor(()=>expect(m.fetch).toHaveBeenCalledOnce());m.owner='';await c.clearBookCovers();finish(image());
    expect(await pending).toBeNull();expect(m.files.size).toBe(0);
  });
  it('prunes removed covers and rejects stale repopulation',async()=>{
    const c=await cache();const uri=await c.getBookCover(owner,id);expect(uri).toBeTruthy();await c.pruneBookCovers(owner,[]);expect(m.files.has(uri!)).toBe(false);
    expect(await c.getBookCover(owner,id)).toBeNull();await c.pruneBookCovers(owner,[id]);expect(await c.getBookCover(owner,id)).toBeTruthy();
    await c.revokeBookCover(owner,id);expect(await c.getBookCover(owner,id)).toBeNull();
  });
  it('re-signs once for transient failure but does not retry missing cover',async()=>{
    const c=await cache();m.fetch.mockResolvedValueOnce(new Response('',{status:503}));expect(await c.getBookCover(owner,id)).toBeTruthy();expect(m.sign).toHaveBeenCalledTimes(2);
    m.fetch.mockResolvedValueOnce(new Response('',{status:404}));expect(await c.getBookCover(owner,'cover-0002')).toBeNull();expect(m.sign).toHaveBeenCalledTimes(3);
  });
  it('rejects unexpected origin, non-JPEG, truncated and oversize content',async()=>{
    const c=await cache();m.sign.mockResolvedValueOnce('https://outside.test/files/'+id);expect(await c.getBookCover(owner,id)).toBeNull();expect(m.fetch).not.toHaveBeenCalled();
    m.fetch.mockResolvedValueOnce(new Response('html',{headers:{'content-type':'text/html'}}));expect(await c.getBookCover(owner,id)).toBeNull();
    m.fetch.mockResolvedValueOnce(new Response(valid.subarray(0,4),{headers:{'content-type':'image/jpeg'}}));expect(await c.getBookCover(owner,id)).toBeNull();
    m.fetch.mockResolvedValueOnce(new Response(new Uint8Array(131073),{headers:{'content-type':'image/jpeg'}}));expect(await c.getBookCover(owner,id)).toBeNull();
    expect([...m.files.keys()].filter(k=>k.endsWith('.jpg'))).toHaveLength(0);
  });
  it('evicts least recently used covers at the count cap',async()=>{
    const c=await cache();let now=1000;const spy=vi.spyOn(Date,'now').mockImplementation(()=>now++);
    try {for(let i=0;i<256;i++)expect(await c.getBookCover(owner,`cover-${String(i).padStart(4,'0')}`)).toBeTruthy();const first=await c.getBookCover(owner,'cover-0000');const secondBefore=await c.getBookCover(owner,'cover-0001');await c.getBookCover(owner,'cover-0000');await c.getBookCover(owner,'cover-0256');expect(m.files.has(first!)).toBe(true);expect(m.files.has(secondBefore!)).toBe(true);expect(m.files.has('file:///cache/book-covers-v1/owner-one~cover-0002.jpg')).toBe(false);expect([...m.files.keys()].filter(k=>k.endsWith('.jpg'))).toHaveLength(256);}
    finally{spy.mockRestore();}
  });
  it('bounds stalled signing to two attempts rather than spinning indefinitely',async()=>{
    const c=await cache();vi.useFakeTimers();m.sign.mockImplementation(()=>new Promise(()=>{}));
    try{const pending=c.getBookCover(owner,id);await vi.advanceTimersByTimeAsync(0);expect(m.sign).toHaveBeenCalledTimes(1);await vi.advanceTimersByTimeAsync(10000);expect(m.sign).toHaveBeenCalledTimes(2);await vi.advanceTimersByTimeAsync(10000);expect(await pending).toBeNull();expect(m.fetch).not.toHaveBeenCalled();}
    finally{vi.useRealTimers();}
  });
  it('can refill a discarded corrupt local cover',async()=>{const c=await cache();const uri=await c.getBookCover(owner,id);await c.discardBookCover(owner,id);expect(m.files.has(uri!)).toBe(false);expect(await c.getBookCover(owner,id)).toBeTruthy();expect(m.fetch).toHaveBeenCalledTimes(2);});
});
