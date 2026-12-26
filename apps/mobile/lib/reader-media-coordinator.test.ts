import {expect,it,vi} from 'vitest';
import {createReaderMediaCoordinator,safeReaderMediaMetadata,type ReaderMediaControls} from './reader-media-coordinator';
import type {ReaderMediaEvent} from '../modules/reader-media/src';
const player=()=>({state:{id:'s',text:'private sentence',page:3,playing:true},waiting:false as boolean,resume:vi.fn(),pause:vi.fn(),toggle:vi.fn(),move:vi.fn(),close:vi.fn(),interrupt:vi.fn()}) satisfies ReaderMediaControls;
function fixture(){
 let dispatch!:(event:ReaderMediaEvent)=>void;
 const remove=vi.fn(),releaseAudio=vi.fn(),acquireAudio=vi.fn();
 const native={acquire:vi.fn(async()=>{}),update:vi.fn(async()=>{}),release:vi.fn(async()=>{}),addListener:vi.fn((_event:'onCommand',cb:(event:ReaderMediaEvent)=>void)=>{dispatch=cb;return{remove};})};
 const c=createReaderMediaCoordinator(native,releaseAudio,acquireAudio);
 const claim=(token:string,p:ReaderMediaControls,blocked=vi.fn(),playing=true)=>c.claim({token,getPlayback:()=>p,onSuppressed:blocked,metadata:{title:'Book title',coverUri:'file:///local/book-cover.jpg'},playing});
 return {native,c,claim,command:(event:ReaderMediaEvent)=>dispatch(event),remove,releaseAudio,acquireAudio};
}
it('routes hardware controls to the controller, waits on pending pages, publishes no sentence',()=>{
 const f=fixture(),p=player();f.claim('A',p);
 expect(f.native.acquire).toHaveBeenCalledWith('A','Book title','file:///local/book-cover.jpg',true);
 for(const action of ['play','pause','toggle','previous','next'] as const)f.command({token:'A',action});
 expect(p.resume).toHaveBeenCalledOnce();expect(p.pause).toHaveBeenCalledOnce();expect(p.toggle).toHaveBeenCalledOnce();
 expect(p.move.mock.calls).toEqual([[-1],[1]]);
 p.waiting=true;f.command({token:'A',action:'next'});
 expect(p.move).toHaveBeenCalledTimes(2);
 f.claim('A',p,undefined,false);expect(f.native.update).toHaveBeenCalledWith('A','Book title','file:///local/book-cover.jpg',false);
 f.command({token:'A',action:'stop'});
 expect(p.close).toHaveBeenCalledOnce();expect(f.native.release).toHaveBeenCalledWith('A');
 f.command({token:'A',action:'play'});expect(p.resume).toHaveBeenCalledOnce();
});
it('rejects stale owner commands/cleanup and preserves the replacing audio mode',()=>{
 const f=fixture(),a=player(),b=player(),blocked=vi.fn();f.claim('A',a,blocked);f.claim('B',b);
 expect(blocked).toHaveBeenCalledOnce();expect(a.interrupt).toHaveBeenCalledOnce();
 expect(f.releaseAudio).not.toHaveBeenCalled();
 f.c.release('A');f.command({token:'A',action:'pause'});
 expect(f.native.release).toHaveBeenCalledTimes(1);expect(a.pause).not.toHaveBeenCalled();
 f.command({token:'B',action:'interrupt'});
 expect(b.interrupt).toHaveBeenCalledOnce();expect(f.native.release).toHaveBeenLastCalledWith('B');
 expect(f.releaseAudio).toHaveBeenCalledOnce();expect(f.c.owns('B')).toBe(false);
});
it('ordinary media interrupts once and older binaries remain harmless',()=>{
 const f=fixture(),p=player();f.claim('only',p);f.c.interruptActive();f.c.interruptActive();
 expect(p.interrupt).toHaveBeenCalledOnce();f.c.dispose();expect(f.remove).toHaveBeenCalledOnce();
 const fallback=createReaderMediaCoordinator(null);
 fallback.claim({token:'old',getPlayback:()=>p,onSuppressed:vi.fn(),metadata:{title:'Book'},playing:true});
 fallback.dispatch({token:'old',action:'play'});
 expect(fallback.available).toBe(false);expect(p.resume).not.toHaveBeenCalled();
});
it('uses generic metadata and refuses remote or data artwork',()=>{
 expect(safeReaderMediaMetadata()).toEqual({title:'Language Player',coverUri:null});
 expect(safeReaderMediaMetadata({title:' Book ',coverUri:'https://example.com/art.jpg'})).toEqual({title:'Book',coverUri:null});
 expect(safeReaderMediaMetadata({title:'Book',coverUri:'data:image/png;base64,abc'}).coverUri).toBeNull();
 expect(safeReaderMediaMetadata({title:'Book',coverUri:'file:///local.jpg'}).coverUri).toBe('file:///local.jpg');
});
