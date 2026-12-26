import {requireOptionalNativeModule} from 'expo-modules-core';

export type ReaderMediaAction='play'|'pause'|'toggle'|'previous'|'next'|'stop'|'interrupt';
export interface ReaderMediaEvent {token:string;action:ReaderMediaAction}
export interface ReaderMediaNative {
  acquire(token:string,title:string,coverUri:string|null,playing:boolean):Promise<void>;
  update(token:string,title:string,coverUri:string|null,playing:boolean):Promise<void>;
  release(token:string):Promise<void>;
  addListener(event:'onCommand',listener:(event:ReaderMediaEvent)=>void):{remove:()=>void};
}
// Earlier Dev/TestFlight builds do not contain this optional native module.
export const readerMediaNative=requireOptionalNativeModule<ReaderMediaNative>('ReaderMedia');
