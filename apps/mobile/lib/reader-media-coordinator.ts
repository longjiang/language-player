import type {ReaderPlayback} from '@langplayer/utils';
import type {ReaderMediaEvent,ReaderMediaNative} from '../modules/reader-media/src';

export interface ReaderMediaMetadata {title:string;coverUri?:string|null}
export type ReaderMediaControls=Pick<ReaderPlayback,'state'|'waiting'|'resume'|'pause'|'toggle'|'move'|'close'|'interrupt'>;
type Claim={token:string;getPlayback:()=>ReaderMediaControls;onSuppressed:()=>void;metadata:ReaderMediaMetadata;playing:boolean};
const DEFAULT_TITLE='Language Player';
export function safeReaderMediaMetadata(value?:ReaderMediaMetadata):Required<ReaderMediaMetadata>{
  const title=value?.title?.trim().slice(0,240)||DEFAULT_TITLE;
  const cover=value?.coverUri;
  // Native additionally validates resolved sandbox path and size. No URL
  // resolution, remote fetch, generated art, source sentence or note content.
  return {title,coverUri:typeof cover==='string'&&cover.startsWith('file://')&&cover.length<=2048?cover:null};
}
/** Only the currently owned continuous reading bar receives OS commands.
 * Command handlers never call speech, synthesis or navigation themselves. */
export function createReaderMediaCoordinator(native:ReaderMediaNative|null,onRelease:()=>void=()=>{},onAcquire:()=>void=()=>{}){
  let active:Claim|null=null;
  const ignore=(work:()=>Promise<void>|undefined)=>{try{void work()?.catch(()=>{});}catch{/* optional native bridge unavailable */}};
  const release=(token:string,restoreAudio=true)=>{
    if(active?.token!==token)return;
    active=null;
    ignore(()=>native?.release(token));
    if(restoreAudio)onRelease();
  };
  const interruptActive=(restoreAudio=true)=>{
    const old=active;
    if(!old)return;
    // Remove ownership before calling the controller; it may stop speech or
    // invoke a synchronous interruption callback recursively.
    release(old.token,restoreAudio);
    old.onSuppressed();
    old.getPlayback().interrupt();
  };
  const dispatch=(event:ReaderMediaEvent)=>{
    const claim=active;
    if(!claim||claim.token!==event.token)return;
    const p=claim.getPlayback();
    if(!p.state)return;
    switch(event.action){
      case 'play':p.resume();break;
      case 'pause':p.pause();break;
      case 'toggle':p.toggle();break;
      case 'previous':if(!p.waiting)p.move(-1);break;
      case 'next':if(!p.waiting)p.move(1);break;
      case 'stop':release(claim.token);p.close();break;
      case 'interrupt':interruptActive();break;
    }
  };
  let listener:{remove:()=>void}|undefined;
  try{listener=native?.addListener('onCommand',dispatch);}catch{/* unsupported module */}
  return {
    available:!!listener,
    owns:(token:string)=>active?.token===token,
    claim(next:Claim){
      if(!native||!listener)return;
      if(active&&active.token!==next.token)interruptActive(false);
      const already=active?.token===next.token;
      const meta=safeReaderMediaMetadata(next.metadata);
      active={...next,metadata:meta};
      if(!already&&next.playing)onAcquire();
      ignore(()=>already?native.update(next.token,meta.title,meta.coverUri,next.playing):native.acquire(next.token,meta.title,meta.coverUri,next.playing));
    },
    release,interruptActive,dispatch,
    dispose(){if(active)release(active.token);listener?.remove();},
  };
}
