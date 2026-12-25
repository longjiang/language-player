import { beforeEach, test, expect, vi } from 'vitest';
const store=vi.hoisted(()=>new Map<string,string>());
vi.mock('@react-native-async-storage/async-storage',()=>({default:{
 getItem: async(key:string)=>store.get(key)??null,
 setItem: async(key:string,value:string)=>{store.set(key,value);}
}}));
import { mobileLocalHandle } from './saved-source-local';
beforeEach(()=>store.clear());
test('same-device handles are account scoped and survive lookup without creation',async()=>{
 const a=await mobileLocalHandle('a','epub','local-id',123,true);
 expect(a).toBeTruthy();
 expect(await mobileLocalHandle('a','epub','local-id',123)).toEqual(a);
 expect(await mobileLocalHandle('b','epub','local-id',123)).toBeUndefined();
 expect(await mobileLocalHandle('a','epub','local-id',124)).toBeUndefined();
 expect(await mobileLocalHandle('a','pdf','local-id',123)).toBeUndefined();
 const b=await mobileLocalHandle('b','epub','local-id',123,true);
 expect(b?.deviceScope).toEqual(a?.deviceScope);
 expect(b?.localId).not.toEqual(a?.localId);
});
