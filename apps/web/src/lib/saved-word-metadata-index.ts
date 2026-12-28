'use client';
import { compactSavedWordMetadata, type SavedWordMetadataScope, type SavedWordMetadataStore } from '@langplayer/utils';
import type { SavedWordFilterMetadata } from '@langplayer/shared';
type Row={key:string;owner:string;l2:string;version:string;id:string;value:SavedWordFilterMetadata};
let dbPromise:Promise<IDBDatabase>|null=null;
let generation=0;
let activeOwner:string|null=null;
const versions=new Map<string,string>();
function db(){
  if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
    const r=indexedDB.open('lp-saved-word-metadata',1);
    r.onupgradeneeded=()=>r.result.createObjectStore('metadata',{keyPath:'key'}).createIndex('scope','l2');
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>{dbPromise=null;reject(r.error);};
  });
  return dbPromise;
}
const key=(scope:SavedWordMetadataScope,id:string)=>JSON.stringify([scope.owner,scope.l2,scope.version,id]);
function ownerMatches(scope:SavedWordMetadataScope){
  try{const stored=localStorage.getItem('lpSavedWordsOwner');return scope.owner==='anonymous'?!stored:scope.owner==='account:'+stored;}catch{return false;}
}
const req=<T,>(r:IDBRequest<T>)=>new Promise<T>((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
function done(tx:IDBTransaction){return new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);});}
export const webSavedWordMetadataStore:SavedWordMetadataStore={
  async read(scope){
    if(!ownerMatches(scope))return {};
    if(activeOwner!==scope.owner){activeOwner=scope.owner;versions.clear();generation++;}
    versions.set(scope.l2,scope.version);
    const revision=generation;
    const d=await db();const tx=d.transaction('metadata','readwrite'),complete=done(tx),store=tx.objectStore('metadata');
    const allKeys=await req<IDBValidKey[]>(store.getAllKeys());
    const rows=await req<Row[]>(store.index('scope').getAll(scope.l2));
    const found:Record<string,SavedWordFilterMetadata>=Object.create(null);
    if(revision===generation&&activeOwner===scope.owner&&versions.get(scope.l2)===scope.version&&ownerMatches(scope)) {
      for(const raw of allKeys){if(typeof raw!=='string')continue;try{const [owner]=JSON.parse(raw);if(owner!==scope.owner)store.delete(raw);}catch{store.delete(raw);}}
      for(const row of rows){
        if(row.owner!==scope.owner||(row.l2===scope.l2&&row.version!==scope.version)){store.delete(row.key);continue;}
        if(row.l2===scope.l2){const v=compactSavedWordMetadata(row.value);if(v)found[row.id]=v;}
      }
    }
    await complete;return revision===generation?found:{};
  },
  async write(scope,values,rosterIds){
    const revision=generation;
    if(activeOwner!==scope.owner||versions.get(scope.l2)!==scope.version||!ownerMatches(scope))return;
    const d=await db();if(revision!==generation||activeOwner!==scope.owner||versions.get(scope.l2)!==scope.version)return;
    const tx=d.transaction('metadata','readwrite'),complete=done(tx),store=tx.objectStore('metadata');
    const keep=new Set(rosterIds.slice(0,50_000));
    const keys=await req<IDBValidKey[]>(store.index('scope').getAllKeys(scope.l2));
    if(revision===generation&&activeOwner===scope.owner&&versions.get(scope.l2)===scope.version&&ownerMatches(scope)){
      for(const raw of keys){if(typeof raw!=='string')continue;try{const [owner,,version,id]=JSON.parse(raw);if(owner===scope.owner&&(!keep.has(id)||version!==scope.version))store.delete(raw);}catch{store.delete(raw);}}
      for(const [id,metadata] of Object.entries(values)){
        if(!keep.has(id))continue;
        const value=compactSavedWordMetadata(metadata);
        if(value&&(value.posAvailable!==false||value.levelAvailable!==false))store.put({key:key(scope,id),...scope,id,value});
      }
    }
    await complete;
  },
  async clear(){
    generation++;activeOwner=null;versions.clear();
    const d=await db();const tx=d.transaction('metadata','readwrite'),complete=done(tx);tx.objectStore('metadata').clear();await complete;
  },
};
