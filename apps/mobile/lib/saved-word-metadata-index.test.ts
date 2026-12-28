import { describe, expect, it, vi } from 'vitest';

const fixture=vi.hoisted(()=>{
  const rows=new Map<string,{owner:string;l2:string;version:string;word_id:string;payload:string}>();
  const key=(args:string[])=>JSON.stringify(args);
  const db={
    execAsync:vi.fn(async (sql:string)=>{ if(sql==='DELETE FROM metadata') rows.clear(); }),
    withTransactionAsync:vi.fn(async (fn:()=>Promise<void>)=>fn()),
    runAsync:vi.fn(async (sql:string,args:string[])=>{
      if(sql.includes('WHERE owner <>')) for(const [k,row] of rows) { if(row.owner!==args[0]) rows.delete(k); }
      else if(sql.includes('version <>')) for(const [k,row] of rows) {
        if(row.owner===args[0]&&row.l2===args[1]&&row.version!==args[2]) rows.delete(k);
      } else if(sql.includes('word_id IN')) for(const id of args.slice(3)) rows.delete(key([...args.slice(0,3),id]));
      else if(sql.startsWith('INSERT OR REPLACE')) for(let i=0;i<args.length;i+=5){
        const [owner,l2,version,word_id,payload]=args.slice(i,i+5);
        rows.set(key([owner,l2,version,word_id]),{owner,l2,version,word_id,payload});
      }
    }),
    getAllAsync:vi.fn(async (_sql:string,args:string[])=>[...rows.values()].filter(row =>
      row.owner===args[0]&&row.l2===args[1]&&row.version===args[2])),
  };
  return {db,rows};
});
vi.mock('expo-sqlite',()=>({openDatabaseAsync:async()=>fixture.db}));
import {nativeSavedWordMetadataStore as store} from './saved-word-metadata-index';

const scope={owner:'synthetic-a',l2:'es',version:'offline-v1'};

describe('native saved metadata index',()=>{
  it('persists compact exact metadata, prunes unsaved rows, rejects other owners and changed versions',async()=>{
    await store.clear();
    expect(Object.keys(await store.read(scope))).toEqual([]);
    await store.write(scope,{a:{part_of_speech:'noun'},b:{part_of_speech:'verb',levelAvailable:false},
      c:{posAvailable:false,levelAvailable:false}},['a','b','c']);
    expect(await store.read(scope)).toEqual({a:{part_of_speech:'noun'},b:{part_of_speech:'verb',levelAvailable:false}});
    await store.write(scope,{},['b']);
    expect(await store.read(scope)).toEqual({b:{part_of_speech:'verb',levelAvailable:false}});
    const next={...scope,version:'offline-v2'};
    expect(await store.read(next)).toEqual({});
    await store.write(scope,{stale:{part_of_speech:'noun'}},['stale']);
    expect(await store.read(next)).toEqual({});
    await store.write(next,{new:{part_of_speech:'noun'}},['new']);
    const other={...next,owner:'synthetic-b'};
    expect(await store.read(other)).toEqual({});
    expect([...fixture.rows.values()].some(row=>row.owner===scope.owner)).toBe(false);
  });
  it('logout fences queued writes and removes index without touching sync storage',async()=>{
    await store.clear();
    await store.read(scope);
    const late=store.write(scope,{a:{part_of_speech:'noun'}},['a']);
    const wipe=store.clear();
    await Promise.all([late,wipe]);
    await store.write(scope,{late:{part_of_speech:'verb'}},['late']);
    expect(fixture.rows.size).toBe(0);
    expect(await store.read(scope)).toEqual({});
  });
});
