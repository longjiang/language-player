import type { SavedWordContext } from '@langplayer/shared';
import { describeSavedWordSource } from '@langplayer/shared';
import { apiClient } from '@langplayer/api-client';
import type { NoteListItem } from '@langplayer/shared';
import { listShelf } from '@/lib/shelf-sync';
import { listEpubs } from '@/lib/epub-store';
import { loadImageGallery } from '@/lib/image-reader-store';
import { getCachedNotesList } from '@/lib/notes-storage';
import { baseCode } from '@langplayer/utils';
import { mobileLocalHandle } from './saved-source-local';
import { shelfEbookKind, shelfEbookAliases } from './shelf-book-source';
import type { SourceCandidate } from './saved-source-navigation';

/** Share short-lived metadata reads across cards. Cache keys are scoped to the
 * account and language. No cloud file download runs before an explicit click. */
const loaded = new Map<string,{at:number; promise:Promise<SourceCandidate[]>}>();
const CACHE_MS=5_000;
export function loadSavedSourceCandidates(context:SavedWordContext,owner:string,l2:string,refresh=false):Promise<SourceCandidate[]> {
  const info=describeSavedWordSource(context);
  const kind=info.kind;
  const key=JSON.stringify([owner,l2,kind,!!info.source]);
  const now=Date.now();
  const previous=loaded.get(key);
  if (!refresh && previous && now-previous.at < CACHE_MS) return previous.promise;
  for(const [k,v] of loaded) if(now-v.at>CACHE_MS) loaded.delete(k);
  const promise=(async()=>{
    const unknown=!context.source&&kind==='text'&&!!context.textTitle&&!context.youtube_id&&!context.videoTitle;
    const primary=baseCode(l2);
    const candidates:SourceCandidate[]=[];
    if(kind==='note'||unknown) {
      let rows:NoteListItem[];
      try { rows=await apiClient.get<NoteListItem[]>('/user-notes',{params:{l2}}); }
      catch { if(!info.source)return []; rows=await getCachedNotesList(l2); }
      candidates.push(...rows.filter(n=>n.id>0).map(n=>({kind:'note' as const,id:String(n.id),title:n.title})));
      if(!unknown)return candidates;
    }
    if(kind==='image'||unknown) candidates.push(...((await loadImageGallery(primary))?.entries.map(im=>({kind:'image' as const,id:im.id,title:im.title??undefined,fileName:im.name,sha256:im.sha256,coverUri:im.uri,addedAt:im.addedAt}))??[]));
    if(kind==='epub'||kind==='pdf'||unknown) candidates.push(...(await listEpubs()).filter(b=>!b.unavailable&&(!b.language||baseCode(b.language)===primary)).flatMap(b=>{
      const actual=b.format==='pdf'||/\.pdf$/i.test(b.fileName)?'pdf':'epub';
      return unknown||actual===kind?[{kind:actual as 'pdf'|'epub',id:b.id,title:b.title,bookTitle:b.bookTitle??undefined,fileName:b.fileName,aliases:shelfEbookAliases(b),sha256:b.bookId,coverUri:b.coverUrl??undefined,addedAt:b.addedAt}]:[];
    }));
    await Promise.all(candidates.map(async c=>{
      const addedAt=(c as SourceCandidate&{addedAt?:number}).addedAt;
      if(c.kind!=='note'&&addedAt){const handle=await mobileLocalHandle(owner,c.kind,c.id,addedAt).catch(()=>undefined);if(handle)Object.assign(c,handle);}
    }));
    try {
      const kinds:('ebook'|'image')[]=unknown?['ebook','image']:kind==='image'?['image']:kind==='epub'||kind==='pdf'?['ebook']:[];
      for(const shelfKind of kinds) {
        const {items}=await listShelf(shelfKind);
        for(const item of items){
          if(item.l2&&baseCode(item.l2)!==primary)continue;
          const actual=item.kind==='image'?'image':shelfEbookKind(item.mime,item.fileName);
          if(!unknown&&actual!==kind)continue;
          candidates.push({kind:actual,id:item.sha256,title:item.title,bookTitle:item.bookTitle??undefined,fileName:item.fileName??undefined,aliases:actual==='image'?[item.title,item.fileName??'',item.bookTitle??'']:shelfEbookAliases(item),sha256:item.sha256,cloud:true,coverFileId:item.coverFileId??undefined});
        }
      }
    }catch{if(!info.source)return [];}
    return candidates;
  })();
  loaded.set(key,{at:now,promise});
  return promise;
}
