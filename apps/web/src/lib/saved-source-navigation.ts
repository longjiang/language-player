/** SPEC-153: web-only capture and authenticated, one-time source navigation. */
import {
  bookBibliographicDisplay, canonicalSavedSourceUrl, createSavedWordSource, describeSavedWordSource,
  findLegacySavedSource,
  type SavedSourceV1, type SavedWordContext, type NoteListItem,
} from '@langplayer/shared';
import { apiClient } from '@langplayer/api-client';
import { listEpubs } from '@/lib/epub-store';
import { loadImageGallery } from '@/lib/image-reader-store';
import { listShelf } from '@/lib/shelf-sync';

type ReaderKind = 'epub' | 'pdf' | 'image' | 'note';
type FileKind = Exclude<ReaderKind, 'note'>;
const hashPattern = /^[a-f0-9]{64}$/i;
const INTENT_PREFIX = 'lp:saved-source-intent:';
const TTL = 5 * 60_000;
/** Plain HTTP LAN has Web Crypto random bytes but may lack randomUUID. */
function safeUuid():string {
  const c=globalThis.crypto;
  if(!c)return '';
  try{if(typeof c.randomUUID==='function')return c.randomUUID();}catch{/* use secure random bytes instead */}
  try{
    if(typeof c.getRandomValues!=='function')return '';
    const bytes=c.getRandomValues(new Uint8Array(16));
    bytes[6]=(bytes[6]!&0x0f)|0x40;
    bytes[8]=(bytes[8]!&0x3f)|0x80;
    const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  }catch{return '';}
}
function deviceScope(owner: string): string | undefined {
  if (typeof window === 'undefined' || !owner) return;
  try {
    const key = 'lp:saved-source-device:' + owner;
    const scope = localStorage.getItem(key) || safeUuid();
    if (!scope) return;
    localStorage.setItem(key, scope);
    return scope;
  } catch { return; }
}
/** Legacy gallery records used non-UUID identifiers. Store one stable alias
 * per existing ID, in the account/device scope; never expose a file path. */
function localUuid(owner: string, kind: FileKind, id: string, create: boolean): string | undefined {
  if (typeof window === 'undefined' || !owner || !id) return;
  try {
    const key = 'lp:saved-source-id:' + JSON.stringify([owner, kind, id]);
    const prior = window.localStorage.getItem(key);
    if (prior) return prior;
    if (!create) return;
    const next = safeUuid();
    if (!next) return;
    window.localStorage.setItem(key, next);
    return next;
  } catch { return; }
}
export function webFileContext(input: {
  kind: FileKind; title: string; fileName?: string; id: string; sha256?: string;
  ownedOnShelf: boolean; owner: string; location?: SavedSourceV1['location'];
}): Partial<SavedWordContext> {
  const { kind,title,fileName,id,sha256,ownedOnShelf,owner,location } = input;
  const base = { textTitle: title, readerKind: kind };
  if (!id || !title) return base;
  const validHash = sha256 && hashPattern.test(sha256) ? sha256.toLowerCase() : undefined;
  const scope = deviceScope(owner);
  const localId = localUuid(owner,kind,id,true);
  const resource = validHash && (ownedOnShelf || localId) ? { kind, sha256: validHash, fileName }
    : localId && scope ? { kind, localId, deviceScope: scope, fileName } : undefined;
  if (!resource) return base;
  return { ...base, source: createSavedWordSource({ version:1, capturedVia:'web',title,resource,location }) };
}
/** A book's identity/label comes only from the opened shelf resource. Chapter
 * labels (including Página-N) belong exclusively to its portable locator. */
export function webBookContext(input:{
  kind:'epub'|'pdf';bookTitle?:string|null;fileName?:string|null;id:string;sha256?:string;ownedOnShelf:boolean;owner:string;
}):Partial<SavedWordContext> {
  const title=input.bookTitle?.trim()||input.fileName?.trim()||(input.kind==='pdf'?'PDF Reader':'EPUB Reader');
  return webFileContext({...input,fileName:input.fileName??undefined,title:title.slice(0,300)});
}
export function webEpubBlockContext(context:Partial<SavedWordContext>,portable:Extract<NonNullable<SavedSourceV1['location']>,{kind:'epub'}>['portable']):Partial<SavedWordContext> {
  if(context.source?.resource.kind!=='epub')return context;
  return {...context,source:{...context.source,location:{kind:'epub',portable}}};
}
export function webPhysicalPageContext(context:Partial<SavedWordContext>,kind:'pdf'|'epub',page:number):Partial<SavedWordContext> {
  return {...context,readerKind:kind,source:context.source?{...context.source,location:{kind:'page',page}}:undefined};
}
export function webNoteContext(id: number | null, title: string): Partial<SavedWordContext> {
  return id != null ? {
    textTitle: title, readerKind:'note',
    source: createSavedWordSource({ version:1, capturedVia:'web',title,resource:{kind:'note',noteId:String(id)} }),
  } : { textTitle:title };
}
export function webPageContext(url: string, title: string): Partial<SavedWordContext> {
  const safe = canonicalSavedSourceUrl(url);
  return { textTitle:title,readerKind:'web',source:safe ? createSavedWordSource({
    version:1,capturedVia:'web',title,resource:{kind:'web',url:safe},
    location:{kind:'web',fragment:new URL(url).hash||undefined},
  }) : undefined };
}
export function webVideoContext(id: string | undefined, title: string | undefined, seconds: number | undefined, duration?:number): Partial<SavedWordContext> {
  return { youtube_id:id,videoTitle:title,starttime:seconds, source:id ? createSavedWordSource({
    version:1,capturedVia:'web',title:title || 'Video',resource:{kind:'youtube',videoId:id},
    location: typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0
      ? {kind:'cue',startMs:Math.round(seconds*1000),...(typeof duration==='number' && Number.isFinite(duration) && duration>=0 ? {endMs:Math.round((seconds+duration)*1000)} : {})} : undefined,
  }) : undefined };
}
export function snippetContext(category: Extract<SavedSourceV1['resource'], {kind:'other'}>['category'], title: string): Partial<SavedWordContext> {
  return { textTitle:title, source:createSavedWordSource({version:1,capturedVia:'web',title,resource:{kind:'other',category}}) };
}
/** Keep source identity and advance a block-relative locator to the clicked
 * UTF-16 offset; never guess when the token range is unavailable. */
export function webLookupContext(context:Partial<SavedWordContext>|undefined, offset?:number|null):Partial<SavedWordContext> {
  if(!context)return {};
  const fallback=context.youtube_id&&!context.source?webVideoContext(context.youtube_id,context.videoTitle,context.starttime):{};
  const base={...context,...fallback};
  // Review and saved-card contexts already have occurrence-relative anchors;
  // do not add offsets from their repeated sentence to that existing locator.
  if(base.form&&base.text)return base;
  const source=base.source, location=source?.location;
  if(!source||!location||typeof offset!=='number'||!Number.isSafeInteger(offset)||offset<0)return base;
  if(location.kind==='note')return {...base,source:{...source,location:{...location,offset:(location.offset??0)+offset}}};
  if(location.kind==='epub')return {...base,source:{...source,location:{...location,portable:{...location.portable,offset:location.portable.offset+offset}}}};
  return base;
}
/** Original-page PDF selection boxes are already normalized to the physical
 * page, not the viewport. Save their bounding region when available. */
export function webPdfRegionContext(context:Partial<SavedWordContext>, bounds:ReadonlyArray<{x:number;y:number;width:number;height:number}>):Partial<SavedWordContext> {
  const source=context.source,location=source?.location;
  if(!source||location?.kind!=='page'||!bounds.length)return context;
  const x=Math.min(...bounds.map(b=>b.x)),y=Math.min(...bounds.map(b=>b.y));
  const right=Math.max(...bounds.map(b=>b.x+b.width)),bottom=Math.max(...bounds.map(b=>b.y+b.height));
  const valid=createSavedWordSource({...source,location:{...location,region:{x,y,width:right-x,height:bottom-y}}});
  return valid?{...context,source:valid}:context;
}
/** New non-reader saves without a contextual origin are self-contained snippets.
 * Do not overwrite existing old reader provenance or unknown future schemas. */
export function ensureWebSaveContext(context:SavedWordContext):SavedWordContext {
  if(context.source||context.readerKind||context.youtube_id||context.videoTitle||context.textTitle?.trim())return context;
  return {...context,...snippetContext('unknown',context.textTitle?.trim()||'Text')};
}
type Candidate = {kind:ReaderKind;id:string;title?:string;bookTitle?:string;fileName?:string;aliases?:string[];sha256?:string;local:boolean;remote:boolean;coverUrl?:string;coverFileId?:string};
type Resolved = {kind:ReaderKind;id:string;sha256?:string;cloudOnly:boolean;pageHint?:number;displayTitle?:string;coverUrl?:string;coverFileId?:string;source:SavedSourceV1|undefined};
/** Prefer validated shelf MIME; older generic MIME rows may use the actual
 * filename extension to distinguish PDF and EPUB. */
function ebookKind(mime:string,fileName:string|null|undefined):'epub'|'pdf' {
  const declared=mime.trim().toLowerCase().split(';')[0];
  if(declared==='application/pdf')return 'pdf';
  if(declared==='application/epub+zip')return 'epub';
  return /\.pdf$/i.test(fileName??'')?'pdf':'epub';
}
function cloudBookAliases(item:{title:string;fileName?:string|null;bookTitle?:string|null}):string[]{
  return [item.title,item.fileName,item.bookTitle].filter((v):v is string=>!!v?.trim());
}
const pending = new Map<string,Promise<Candidate[]>>();
/** Coalesce simultaneous card loads but never cache across account changes.
 * Cloud failures fail closed for legacy-title matches (can't establish uniqueness). */
async function candidates(kind:ReaderKind,l2:string,owner:string):Promise<Candidate[]>{
  const key=JSON.stringify([kind,l2,owner]);
  const existing=pending.get(key);if(existing)return existing;
  const run=(async()=>{
    if(kind==='note'){
      if(owner==='anonymous')return [];
      const notes=await apiClient.get<NoteListItem[]>('/user-notes',{params:{l2}});
      return notes.map(n=>({kind,id:String(n.id),title:n.title,local:true,remote:false}));
    }
    const out:Candidate[]=[];
    if(kind==='image'){
      const gallery=await loadImageGallery(l2);
      for(const i of gallery?.entries??[]) out.push({kind,id:i.id,title:i.title??i.name,fileName:i.name,sha256:i.sha256,coverUrl:i.dataUrl,local:true,remote:false});
    }else{
      const books=await listEpubs();
      for(const b of books)if((b.format??(/\.pdf$/i.test(b.fileName)?'pdf':'epub'))===kind && (!b.language||b.language.split('-')[0]===l2.split('-')[0])){
        out.push({kind,id:b.id,fileName:b.fileName,title:b.bookTitle??b.fileName,bookTitle:b.bookTitle??undefined,sha256:hashPattern.test(b.id)?b.id:undefined,local:!b.unavailable,remote:false,coverUrl:b.coverUrl??undefined});
      }
    }
    if(owner!=='anonymous'){
      const list=await listShelf(kind==='image'?'image':'ebook');
      for(const item of list.items){
        const fileKind = item.kind==='image'?'image':ebookKind(item.mime,item.fileName);
        if(fileKind!==kind || (item.l2 && item.l2.split('-')[0]!==l2.split('-')[0]))continue;
        const existing=out.find(c=>c.sha256===item.sha256);
        const aliases=fileKind==='image'?[item.title,item.fileName??'',item.bookTitle??'']:cloudBookAliases(item);
        if(existing){existing.remote=true;existing.bookTitle ||= item.bookTitle??undefined;existing.coverFileId ||= item.coverFileId??undefined;existing.aliases=[...(existing.aliases??[]),...aliases];}
        else out.push({kind,id:item.sha256,title:item.bookTitle||item.title||item.fileName||undefined,bookTitle:item.bookTitle??undefined,fileName:item.fileName??undefined,aliases,sha256:item.sha256,local:false,remote:true,coverFileId:item.coverFileId??undefined});
      }
    }
    return out;
  })();
  pending.set(key,run);
  try{return await run;}finally{if(pending.get(key)===run)pending.delete(key);}
}
export async function resolveWebInternal(ctx:SavedWordContext,l2:string,owner:string):Promise<Resolved|null>{
  const info=describeSavedWordSource(ctx);
  const ambiguousLegacy=info.kind==='text'&&ctx.source===undefined&&!!ctx.textTitle?.trim();
  if(!ambiguousLegacy&&!['note','epub','pdf','image'].includes(info.kind))return null;
  let kind=info.kind as ReaderKind;
  const resource=info.source?.resource;
  let list:Candidate[];
  try{
    list=ambiguousLegacy?(await Promise.all((['note','epub','pdf','image'] as const).map(k=>candidates(k,l2,owner)))).flat():await candidates(kind,l2,owner);
  }catch{
    // Explicit local-only and previously authorized local copies remain safe
    // offline on the same account/device, never resolve a legacy title when
    // the account's full cloud inventory is unavailable.
    if(resource && (resource.kind==='epub'||resource.kind==='pdf'||resource.kind==='image')){
      if('localId' in resource && resource.deviceScope!==deviceScope(owner))return null;
      list=kind==='image'?(await loadImageGallery(l2))?.entries.map(i=>({kind,id:i.id,title:i.title,sha256:i.sha256,coverUrl:i.dataUrl,local:true,remote:false}))??[]
        :(await listEpubs()).filter(b=>(b.format??'epub')===kind&&!b.unavailable).map(b=>({kind,id:b.id,sha256:hashPattern.test(b.id)?b.id:undefined,local:true,remote:false,bookTitle:b.bookTitle??undefined,fileName:b.fileName,coverUrl:b.coverUrl??undefined}));
    }else return null;
  }
  let candidate:Candidate|undefined;let pageHint=info.pageHint;
  if(resource && resource.kind===kind){
    if(resource.kind==='note')candidate=list.find(c=>c.id===resource.noteId);
    else if('sha256' in resource)candidate=list.find(c=>c.sha256===resource.sha256 && (c.remote||(c.local&&localUuid(owner,kind as FileKind,c.id,false))));
    else if('localId' in resource && resource.deviceScope===deviceScope(owner)){
      candidate=list.find(c=>localUuid(owner,kind as FileKind,c.id,false)===resource.localId && c.local);
    }
  }else if(info.legacy){
    const owned=list.filter(c=>c.kind==='note'||c.remote||localUuid(owner,c.kind as FileKind,c.id,false));
    const match=findLegacySavedSource(ctx,owned);
    if(match){candidate=owned.find(c=>c.kind===match.candidate.kind&&c.id===match.candidate.id);pageHint=match.pageHint??pageHint;if(candidate)kind=candidate.kind;}
  }
  if(!candidate || (!candidate.local&&!candidate.remote))return null;
  return {kind,id:candidate.id,sha256:candidate.sha256,cloudOnly:!candidate.local&&candidate.remote,pageHint,displayTitle:kind==='epub'?bookBibliographicDisplay(candidate).title||undefined:undefined,coverUrl:candidate.coverUrl,coverFileId:candidate.coverFileId,source:info.source};
}
export type SavedSourceIntent={owner:string;expires:number;kind:ReaderKind;id:string;sha256?:string;cloudOnly:boolean;pageHint?:number;context:SavedWordContext};
/** A PDF source opens its saved true physical page; an invalid or missing
 * hint must not be clamped and misrepresented as a successful page match. */
export function savedSourcePdfPage(intent: Pick<SavedSourceIntent,'context'|'pageHint'>|null|undefined,pageCount:number):number|undefined {
  if(!intent)return undefined;
  const location=intent.context.source?.location;
  const page=location?.kind==='page'?location.page:intent.pageHint;
  return Number.isSafeInteger(page)&&page!>=1&&page!<=pageCount?page:undefined;
}
export function prepareInternalSourcePath(resolved:Resolved,ctx:SavedWordContext,owner:string,l1:string,l2:string):string|null{
  if(!owner)return null;
  const token=safeUuid();if(!token)return null;
  const intent:SavedSourceIntent={owner,expires:Date.now()+TTL,kind:resolved.kind,id:resolved.id,sha256:resolved.sha256,cloudOnly:resolved.cloudOnly,pageHint:resolved.pageHint,context:ctx};
  try{
    // Expire abandoned/blocked-tab intents. No quote is sent in URL.
    const now=Date.now();
    for(let i=localStorage.length-1;i>=0;i--){
      const key=localStorage.key(i);
      if(key?.startsWith(INTENT_PREFIX)){
        try { if(JSON.parse(localStorage.getItem(key)??'{}').expires<now)localStorage.removeItem(key); }catch{localStorage.removeItem(key);}
      }
    }
    localStorage.setItem(INTENT_PREFIX+token,JSON.stringify(intent));
  }catch{return null;}
  const route=resolved.kind==='note'?'reader':resolved.kind==='image'?'image-reader':'epub';
  const params=new URLSearchParams({sourceIntent:token});
  if(resolved.kind==='note')params.set('noteId',resolved.id);
  return `/${encodeURIComponent(l1)}/${encodeURIComponent(l2)}/${route}?${params}`;
}
/** Read a once-only, short-lived intent only under the same authenticated
 * owner. Expired/account-mismatched requests cannot open another user's file. */
export function consumeSourceIntent(token:string|null,owner:string,kind:ReaderKind|ReaderKind[]):SavedSourceIntent|null{
  if(!token || !/^[0-9a-f-]{36}$/i.test(token))return null;
  try{
    const key=INTENT_PREFIX+token;
    const raw=localStorage.getItem(key);
    const value=raw?JSON.parse(raw) as SavedSourceIntent:null;
    if(!value||value.owner!==owner||value.expires<Date.now()||!(Array.isArray(kind)?kind:[kind]).includes(value.kind))return null;
    localStorage.removeItem(key);
    const current=new URL(window.location.href);current.searchParams.delete('sourceIntent');window.history.replaceState(window.history.state,'',current);
    return value;
  }catch{return null;}
}
export function sourceOwner(session:{user?:{id?:string}}|null|undefined):string{
  return session?.user?.id??'anonymous';
}

/** NFC/whitespace-only quote matching with offsets in ORIGINAL text. Avoid
 * lowercasing or dropping invisible punctuation: a near match isn't proof. */
export function verifiedQuoteMatches(text:string,quote:string):Array<{start:number;end:number}>{
 const chunks:Array<{text:string;start:number;end:number}>=[];
 // Intl.Segmenter handles composed/decomposed equivalence without breaking
 // original character offsets for the renderer.
 const segments=typeof Intl.Segmenter==='function'
   ? Array.from(new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(text),s=>({text:s.segment,start:s.index,end:s.index+s.segment.length}))
   : (()=>{const out:Array<{text:string;start:number;end:number}>=[];let pos=0;for(const sym of text){const start=pos;pos+=sym.length;if(/^\p{M}$/u.test(sym)&&out.length){out[out.length-1]!.text+=sym;out[out.length-1]!.end=pos;}else out.push({text:sym,start,end:pos});}return out;})();
 for(const segment of segments){
   const n=segment.text.normalize('NFC');
   if(/^\s+$/u.test(n)){
     if(!chunks.length)continue;
     if(chunks[chunks.length-1]!.text===' '){chunks[chunks.length-1]!.end=segment.end;continue;}
     chunks.push({...segment,text:' '});
   }else chunks.push({...segment,text:n});
 }
 if(chunks.at(-1)?.text===' ')chunks.pop();
 const target=quote.normalize('NFC').replace(/\s+/gu,' ').trim();
 if(!target)return [];
 const comparable=chunks.map(c=>c.text).join('');
 const indices=chunks.flatMap((c,i)=>Array.from({length:c.text.length},()=>i));
 const matches:Array<{start:number;end:number}>=[];
 for(let from=0;;){const idx=comparable.indexOf(target,from);if(idx<0)break;const a=chunks[indices[idx]!],b=chunks[indices[idx+target.length-1]!];if(a&&b){const found=text.slice(a.start,b.end).normalize('NFC').replace(/\s+/gu,' ').trim();if(found===target)matches.push({start:a.start,end:b.end});}from=idx+target.length;}
 return matches;
}
export function findVerifiedBlockQuote(blocks:ReadonlyArray<{kind:string;text?:string}>|null|undefined,quote:string,hint?:number){
 if(!blocks)return null;
 const indices=Number.isSafeInteger(hint)&&hint!>=0&&hint!<blocks.length?[hint!,...blocks.map((_,i)=>i).filter(i=>i!==hint)]:blocks.map((_,i)=>i);
 for(const i of indices){const block=blocks[i]!;if(block.kind==='text'&&typeof block.text==='string'){const match=verifiedQuoteMatches(block.text,quote)[0];if(match)return {blockIndex:i,...match};}}
 return null;
}
