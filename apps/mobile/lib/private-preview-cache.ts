/** Bounded private preview bytes, shared by the native book and image caches. */
import * as FS from 'expo-file-system/legacy';
import { File } from 'expo-file-system';
import { fetch } from 'expo/fetch';
import * as SecureStore from 'expo-secure-store';
import { getConnectivity } from './connectivity';
import { isOfflineModeEnabled } from './offline-mode';

interface PreviewConfig {
  directory: string;
  suffix: '.jpg' | '.img';
  maxEntries: number;
  maxBytes: number;
  maxEntryBytes: number;
  validId?: (id:string)=>boolean;
  mimeTypes: readonly string[];
  sign: (id:string,signal:AbortSignal)=>Promise<string>;
  validUrl: (url:URL,id:string)=>boolean;
  validBytes: (bytes:Uint8Array,mime:string,id:string)=>boolean|Promise<boolean>;
}
const ID = /^[A-Za-z0-9_-]{8,64}$/;
const KEY = /^[A-Za-z0-9_-]{8,64}~[A-Za-z0-9_-]{8,64}$/;
type Entry = { owner: string; bytes: number; used: number };
type Index = Record<string, Entry>;
type Flight = { owner: string; controller: AbortController; promise: Promise<string | null> };

export async function isPreviewOwner(owner: string) {
  try {
    const [token, info] = await Promise.all([SecureStore.getItemAsync('authToken'), SecureStore.getItemAsync('userInfo')]);
    return !!token && !!info && JSON.parse(info)?.id === owner;
  } catch { return false; }
}

export function createPrivatePreviewCache(config: PreviewConfig) {
  const root = FS.cacheDirectory ? FS.cacheDirectory + config.directory + '/' : null;
  const {maxEntries:MAX_ENTRIES,maxBytes:MAX_BYTES,maxEntryBytes:LIMIT,suffix}=config;
  const DEADLINE=10_000;
  const validId=(id:string)=>ID.test(id)&&(!config.validId||config.validId(id));
  let generation = 0, active = 0;
  let index: Index | null = null, tail: Promise<unknown> = Promise.resolve();
  const flights = new Map<string, Flight>(), revoked = new Set<string>();
  const pending: (() => void)[] = [];
  const keyOf = (owner: string, id: string) => owner + '~' + id;
  const path = (name: string) => root + name;
  const remove = (name: string) => FS.deleteAsync(path(name), { idempotent: true }).catch(() => {});
  function queue<T>(task: () => Promise<T>): Promise<T> {
    const result = tail.then(task, task); tail = result.catch(() => {}); return result;
  }
  const isOwner=isPreviewOwner;
  const online = () => !isOfflineModeEnabled() && getConnectivity() !== 'offline';
  async function ensureDir() {
    if (!(await FS.getInfoAsync(path(''))).exists) await FS.makeDirectoryAsync(path(''), { intermediates: true });
  }
  async function evict(value: Index) {
    let bytes = Object.values(value).reduce((n, row) => n + row.bytes, 0);
    const oldest = Object.entries(value).sort((a,b) => a[1].used - b[1].used);
    while (oldest.length > MAX_ENTRIES || bytes > MAX_BYTES) {
      const [key,row] = oldest.shift()!; bytes -= row.bytes;
      delete value[key]; await remove(key + suffix);
    }
  }
  async function load(): Promise<Index> {
    if (index) return index;
    await ensureDir();
    let value: Index = {};
    try {
      const raw = await FS.readAsStringAsync(path('index.json'));
      if (raw.length > 96 * 1024) throw Error('Invalid cache index');
      value = Object.fromEntries(Object.entries(JSON.parse(raw)).filter(([key, row]) => {
        const e = row as Entry;
        return KEY.test(key) && e && key.startsWith(e.owner + '~') && ID.test(e.owner)
          && Number.isSafeInteger(e.bytes) && e.bytes > 0 && e.bytes <= LIMIT && Number.isFinite(e.used);
      })) as Index;
    } catch { /* Disposable cache: missing/invalid index is a cold miss. */ }
    // Abandoned temp/orphan payloads can't accumulate after a crash.
    for (const name of await FS.readDirectoryAsync(path(''))) {
      if (name !== 'index.json' && (!name.endsWith(suffix) || !value[name.slice(0,-suffix.length)])) await remove(name);
    }
    await evict(value); index = value; return value;
  }
  async function save(value: Index) {
    await ensureDir();
    await FS.writeAsStringAsync(path('index.tmp'), JSON.stringify(value));
    await remove('index.json');
    await FS.moveAsync({from:path('index.tmp'),to:path('index.json')});
  }
  async function hit(key: string, owner: string) {
    const value = await load(), row = value[key];
    if (!row || row.owner !== owner) return null;
    const uri = path(key + suffix), info = await FS.getInfoAsync(uri);
    if (!info.exists || info.isDirectory || info.size !== row.bytes) {
      delete value[key]; await remove(key + suffix); await save(value); return null;
    }
    row.used = Date.now(); await save(value).catch(() => {}); return uri;
  }
  function cancel(key: string) {
    const f = flights.get(key); if (f) { f.controller.abort(); flights.delete(key); }
  }
  function release() { active--; pending.shift()?.(); }
  function reserve(signal: AbortSignal): Promise<boolean> {
    if (signal.aborted) return Promise.resolve(false);
    if (active < 4) { active++; return Promise.resolve(true); }
    if (pending.length >= 16) return Promise.resolve(false);
    return new Promise(resolve => {
      let timer: ReturnType<typeof setTimeout>;
      const finish = (ok: boolean) => {
        clearTimeout(timer); signal.removeEventListener('abort', abort);
        const i = pending.indexOf(grant); if (i >= 0) pending.splice(i,1);
        if (ok) active++; resolve(ok);
      };
      const abort = () => finish(false), grant = () => finish(!signal.aborted);
      pending.push(grant); signal.addEventListener('abort',abort,{once:true}); timer=setTimeout(abort,DEADLINE);
    });
  }
  class CoverFailure extends Error { constructor(readonly retry: boolean) { super('Cover unavailable'); } }
  const transient = (status: number) => status === 408 || status === 429 || status >= 500;
  async function download(id: string, parent: AbortSignal, current: () => boolean): Promise<Uint8Array> {
    const ctl = new AbortController(), stop = () => ctl.abort();
    parent.addEventListener('abort',stop,{once:true}); if (parent.aborted) stop();
    let timer: ReturnType<typeof setTimeout>;
    let onAbort: () => void = () => {};
    const deadline = new Promise<never>((_,reject) => {
      onAbort = () => reject(new CoverFailure(!parent.aborted));
      ctl.signal.addEventListener('abort',onAbort,{once:true});
      timer = setTimeout(stop,DEADLINE); if (ctl.signal.aborted) onAbort();
    });
    const work = async () => {
      let raw: string;
      try { raw = await config.sign(id, ctl.signal); }
      catch (error) { throw new CoverFailure(typeof (error as {status?:unknown})?.status === 'number' ? transient((error as {status:number}).status) : true); }
      if (!current() || ctl.signal.aborted) throw new CoverFailure(false);
      let url: URL;
      try {
        url = new URL(raw);
        if (!config.validUrl(url,id) || url.username || url.password) throw Error('Unexpected URL');
      } catch { throw new CoverFailure(false); }
      const res = await fetch(url.href,{signal:ctl.signal,redirect:'error'});
      if (!res.ok) throw new CoverFailure(res.status === 401 || transient(res.status));
      const mime = res.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
      const rawLen = res.headers.get('content-length'), len = rawLen === null ? null : Number(rawLen);
      if (!mime || !config.mimeTypes.includes(mime) || (len !== null && (!Number.isSafeInteger(len) || len <= 0 || len > LIMIT)) || !res.body) throw new CoverFailure(false);
      const reader = res.body.getReader(), buf = new Uint8Array(LIMIT);
      let used=0;
      try {
        while (true) {
          const {done,value} = await reader.read();
          if (!current() || ctl.signal.aborted) throw new CoverFailure(false);
          if (done) break;
          if (!value || used+value.byteLength>LIMIT) throw new CoverFailure(false);
          buf.set(value,used); used+=value.byteLength;
        }
        const bytes = buf.subarray(0,used);
        if (len !== null && used !== len) throw new CoverFailure(true);
        if (!await config.validBytes(bytes,mime,id)) throw new CoverFailure(false);
        return bytes;
      } finally { void reader.cancel().catch(() => {}); }
    };
    try { return await Promise.race([work(),deadline]); }
    finally { clearTimeout(timer!); ctl.signal.removeEventListener('abort',onAbort); parent.removeEventListener('abort',stop); stop(); }
  }

  /** Use a stable owner+file ID; a cached local URI never needs a signed URL. */
  async function get(owner: string | null | undefined, id: string, allowNetwork = true): Promise<string | null> {
    if (!root || !owner || !ID.test(owner) || !validId(id) || !await isOwner(owner)) return null;
    const key=keyOf(owner,id), start=generation;
    if (revoked.has(key)) return null;
    const previous=flights.get(key); if (previous) return previous.promise;
    const controller=new AbortController(), current=()=>start===generation && !controller.signal.aborted && !revoked.has(key);
    const task:Flight={owner,controller,promise:Promise.resolve(null)};
    task.promise=(async()=>{
      try {
        const uri=await queue(async()=>current() && await isOwner(owner) ? hit(key,owner) : null);
        if (!current() || !await isOwner(owner)) return null;
        if (uri) return uri;
        if (!allowNetwork || !online() || !await reserve(controller.signal)) return null;
        try {
          for(let i=0;i<2;i++){
            if (!current() || !online() || !await isOwner(owner)) return null;
            let bytes:Uint8Array;
            try { bytes=await download(id,controller.signal,current); }
            catch (e) { if(i===0 && current() && online() && (!(e instanceof CoverFailure)||e.retry)) continue; return null; }
            if (!current() || !await isOwner(owner)) return null;
            return await queue(async()=>{
              if (!current() || !await isOwner(owner)) return null;
              const value=await load(); await ensureDir();
              try {
                const draft=new File(path(key+'.tmp')); draft.create({overwrite:true}); draft.write(bytes);
                if (!current() || !await isOwner(owner)) return null;
                await remove(key+suffix); await FS.moveAsync({from:path(key+'.tmp'),to:path(key+suffix)});
                value[key]={owner,bytes:bytes.byteLength,used:Date.now()};
                if (!current() || !await isOwner(owner)) {delete value[key];await remove(key+suffix);return null;}
                await evict(value); await save(value);
                return current() && value[key] && await isOwner(owner) ? path(key+suffix) : null;
              } finally { await remove(key+'.tmp'); }
            });
          }
          return null;
        } finally {release();}
      } catch { return null; }
      finally {if(flights.get(key)===task)flights.delete(key);}
    })();
    flights.set(key,task); return task.promise;
  }
  function discard(owner:string,id:string) {
    if(!root||!ID.test(owner)||!validId(id))return Promise.resolve();
    const key=keyOf(owner,id);cancel(key);
    return queue(async()=>{const value=await load();delete value[key];await remove(key+suffix);await save(value);}).catch(()=>{});
  }
  function revoke(owner:string,id:string) {
    if(!ID.test(owner)||!validId(id))return Promise.resolve();
    revoked.add(keyOf(owner,id));return discard(owner,id);
  }
  /** Called only after a complete successful same-owner ebook shelf response. */
  function prune(owner:string,liveIds:readonly string[]) {
    if(!root||!ID.test(owner))return Promise.resolve();
    const start=generation, live=new Set(liveIds.filter(validId).map(id=>keyOf(owner,id)));
    for(const key of live)revoked.delete(key);
    for(const [key,f] of flights)if(f.owner===owner&&!live.has(key)){revoked.add(key);cancel(key);}
    return queue(async()=>{
      if(start!==generation||!await isOwner(owner))return;
      const value=await load();
      for(const [key,row] of Object.entries(value))if(row.owner===owner&&!live.has(key)){
        revoked.add(key);cancel(key);delete value[key];await remove(key+suffix);
      }
      while(revoked.size>MAX_ENTRIES*2)revoked.delete(revoked.values().next().value!);
      await save(value);
    }).catch(()=>{});
  }
  /** Synchronous generation fence, followed by serialized local byte deletion. */
  function clear() {
    generation++;for(const key of flights.keys())cancel(key);revoked.clear();
    return queue(async()=>{index=null;if(root)await FS.deleteAsync(root,{idempotent:true});});
  }

  // A promotion must not outlive logout or a confirmed shelf deletion.
  function lease(owner:string,id:string) {
    const start=generation,key=keyOf(owner,id);
    return ()=>start===generation && !revoked.has(key);
  }
  return {get,discard,revoke,prune,clear,lease};
}
