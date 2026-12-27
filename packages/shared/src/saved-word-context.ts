import type { SavedWordContext, SubsSearchVideo } from './types';

/**
 * Build a single-video `SubsSearchVideo` from a saved word's context so the
 * shared subs-search playback modal (`SubsSearchPlaybackModal`) can replay the
 * exact scene the word was saved from.
 *
 * Returns `null` when the context is not a video (or carries no `youtube_id`),
 * so callers can fall back to the non-playable source line.
 *
 * The context sentence becomes the one subtitle line, and `matchLineIndex` is
 * 0, so the modal cues/pauses the player exactly at `context.starttime` and
 * shows the sentence as the active subtitle — mirroring how a subs-search
 * result opens at its match line.
 */
export function buildPlaybackVideoFromContext(
  ctx: SavedWordContext | null | undefined,
): SubsSearchVideo | null {
  if (!ctx) return null;
  const source = validateSavedWordSource(ctx.source);
  if (ctx.source !== undefined && source?.resource.kind !== 'youtube') return null;
  const videoId = source?.resource.kind === 'youtube' ? source.resource.videoId : ctx.youtube_id;
  if (!videoId) return null;
  const cue = source?.location?.kind === 'cue' ? source.location.startMs / 1000 : ctx.starttime ?? 0;
  return {
    id: 0,
    title: source?.title || ctx.videoTitle || 'Video',
    youtube_id: videoId,
    subs_l2: [{ line: ctx.text ?? '', starttime: cue }],
    matchLineIndex: 0,
  };
}

/** Which attribution a saved word's context renders (SPEC-066 §Card front). */
export type SavedWordSourceKind = 'video' | 'text' | 'none';

export interface SavedWordSourceInfo {
  /** `'video'` → video title, `'text'` → book/reader title, `'none'` → date only. */
  kind: SavedWordSourceKind;
  /** Title to render for `'video'` / `'text'`; absent for `'none'`. */
  title?: string;
  /** True when the context can be replayed — i.e. it carries a `youtube_id`. */
  replayable: boolean;
}

/**
 * Resolve how a saved word's source line should be attributed, shared by web
 * and mobile so the two surfaces cannot drift (they did: mobile required BOTH
 * `youtube_id` and `videoTitle`, so a context saved without a YouTube id — a
 * Netflix page via the Chrome extension, or the web player's overlay band —
 * lost its title and showed only the date).
 *
 * The title is INDEPENDENT of replayability: a video title is shown whenever
 * one was stored, while the play affordance appears only with a `youtube_id`
 * (the only field `buildPlaybackVideoFromContext` can build a video from).
 * A text title is the fallback when no video title is stored, matching the
 * pre-existing web order (video title → book title → date).
 */
export function resolveSavedWordSource(
  ctx: SavedWordContext | null | undefined,
): SavedWordSourceInfo {
  if (ctx?.source !== undefined) {
    const details = describeSavedWordSource(ctx);
    return details.showAttribution ? {kind: details.kind === 'youtube' || details.kind === 'external-video' ? 'video' : 'text', ...(details.title ? { title: details.title } : {}), replayable: details.replayable} : {kind:'none',replayable:false};
  }
  const replayable = !!ctx?.youtube_id;
  if (ctx?.videoTitle?.trim()) {
    return { kind: 'video', title: ctx.videoTitle, replayable };
  }
  if (ctx?.textTitle?.trim()) {
    return { kind: 'text', title: ctx.textTitle, replayable };
  }
  return { kind: 'none', replayable };
}

// SPEC-153: safe, platform-neutral resource and location contract.
import type {
  SavedSourceV1, SavedSourceResource, SavedSourceLocation, SavedSourceProvider,
  SavedSourceKind, SavedSourceNormalizedRect, SavedSourcePortableEpubLocation,
  SavedSourceTextCategory,
} from './types';

const providers = new Set<SavedSourceProvider>(['netflix', 'prime-video', 'disney-plus', 'hulu', 'max', 'other']);
const categories = new Set<SavedSourceTextCategory>(['dictionary', 'grammar', 'textbook', 'corpus', 'generated', 'unknown']);
const assets = new Set(['epub', 'pdf', 'image']);
const hashRE = /^[a-f0-9]{64}$/i;
const youtubeRE = /^[A-Za-z0-9_-]{11}$/;
const safeIdRE = /^[A-Za-z0-9_.:@-]{1,160}$/;
const contentQuery = new Set(['id','v','p','page','article','part','chapter','episode','season','lang','asin','gti','story','post']);
const str = (v: unknown, max = 512): v is string => typeof v === 'string' && v.length <= max && !/[\x00-\x1f\x7f]/.test(v);
const id = (v: unknown): v is string => typeof v === 'string' && safeIdRE.test(v);
const int = (v: unknown, min = 0): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min;
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const hostIs = (host: string, domain: string): boolean => host === domain || host.endsWith('.' + domain);

function safePublicUrl(raw: string): URL | null {
  if (!str(raw, 4096) || raw.includes('\\')) return null;
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    // Public host names only; IP literals and local/private suffixes are not durable links.
    if (!host.includes('.') || /^(?:\d{1,3}\.){3}\d{1,3}$/.test(host) ||
        host.includes(':') || /(?:^|\.)(localhost|local|internal|lan|test|invalid)$/.test(host)) return null;
    if (url.port && !['80','443'].includes(url.port)) return null;
    // Exclude known sensitive path segments and obviously signed/token-like path segments.
    if (/(?:^|\/)(?:oauth|session|token|auth|sign-in|signin|login|account|checkout|password|reset|private)(?:\/|$)/i.test(url.pathname) ||
        /(?:access[_-]?token|session[_-]?id|api[_-]?key|signature|password)(?:[=:]|%3[dD])/i.test(url.pathname) ||
        /(?:^|\/)[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}(?:\/|$)/.test(url.pathname)) return null;
    url.hostname = host;
    return url;
  } catch { return null; }
}
function providerFor(url: URL): SavedSourceProvider | undefined {
  const h = url.hostname;
  const p = url.pathname;
  if (hostIs(h,'netflix.com') && /^\/(?:watch|title)\/\d+\/?$/.test(p)) return 'netflix';
  const amazon = ['amazon.com','amazon.ca','amazon.co.uk','amazon.de','amazon.co.jp','amazon.fr','amazon.it','amazon.es','amazon.com.au','amazon.in','amazon.com.mx'].some(d => hostIs(h,d));
  if ((hostIs(h,'primevideo.com') || amazon) &&
      /\/(?:detail|gp\/video(?:\/(?:detail|watch))?|video\/(?:detail|watch)|dp)\/[A-Za-z0-9_-]+(?:\/|$)/i.test(p)) return 'prime-video';
  if (hostIs(h,'disneyplus.com') && /\/(?:video|play|movies|series)\/[^/]+/i.test(p)) return 'disney-plus';
  if (hostIs(h,'hulu.com') && /\/(?:watch|movie|series)\/[^/]+/i.test(p)) return 'hulu';
  if ((hostIs(h,'max.com') || hostIs(h,'hbomax.com') || hostIs(h,'hbonow.com')) && /\/(?:video\/watch|watch|play|movies?|shows?|series)\/[^/]+/i.test(p)) return 'max';
  return undefined;
}
export function detectSavedSourceProvider(raw: string): SavedSourceProvider | undefined {
  const url = safePublicUrl(raw);
  return url ? providerFor(url) : undefined;
}
/** Canonical resource URL, NOT a private quote locator. No tracking, auth,
 * arbitrary query text, fragment, or local addresses survive canonicalization. */
export function canonicalSavedSourceUrl(raw: string, provider?: SavedSourceProvider): string | null {
  const url = safePublicUrl(raw);
  if (!url || (provider && provider !== 'other' && providerFor(url) !== provider)) return null;
  // A recognizable known provider may not be disguised as a generic external video.
  if (provider === 'other' && providerFor(url)) return null;
  const params = [...url.searchParams.entries()].filter(([k,v]) =>
    contentQuery.has(k.toLowerCase()) && str(v,256) && /^[A-Za-z0-9._~-]+$/.test(v) &&
    !/^(?:eyJ[A-Za-z0-9_-]{15,}|sk[-_]|Bearer\s)/i.test(v));
  params.sort(([a,av],[b,bv]) => a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0);
  url.search = '';
  for (const [k,v] of params) url.searchParams.append(k,v);
  url.hash = '';
  return url.href;
}
/** ISO-shaped saved date in the viewer's local calendar, not UTC midnight. */
export function formatSavedSourceDate(timestamp: number | null | undefined): string {
  if(typeof timestamp!=='number'||!Number.isFinite(timestamp)||timestamp<=0)return '';
  const date=new Date(timestamp);
  if(!Number.isFinite(date.getTime()))return '';
  const y=date.getFullYear(),m=date.getMonth()+1,d=date.getDate();
  return String(y).padStart(4,'0')+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');
}
export function formatSavedSourceEpisode(source: SavedSourceV1 | null | undefined): string {
  const r=source?.resource;
  if(r?.kind!=='external-video'||r.provider!=='netflix')return '';
  return [r.seasonNumber!=null?'S'+String(r.seasonNumber).padStart(2,'0'):'',r.episodeNumber!=null?'E'+String(r.episodeNumber).padStart(2,'0'):''].filter(Boolean).join(' ');
}
export function normalizeSavedSourceQuote(text: string): string {
  return (text ?? '').normalize('NFC').replace(/\s+/gu,' ').trim();
}
/** Retarget a saved occurrence within the same original sentence. Only an
 * exact pair of UTF-16 ranges can move an existing note/EPUB text offset;
 * never invent a locator or change resource identity, page, region, or cue. */
export function reanchorSavedWordContext(context:SavedWordContext,form:string,from?:{start:number;end:number},to?:{start:number;end:number}):SavedWordContext {
  const result={...context,form};
  const source=context.source,location=source?.location;
  const valid=(range:{start:number;end:number}|undefined,surface:string)=>!!range&&Number.isSafeInteger(range.start)&&Number.isSafeInteger(range.end)&&range.start>=0&&range.end>=range.start&&range.end<=context.text.length&&context.text.slice(range.start,range.end)===surface;
  if(!source||!location||!valid(from,context.form)||!valid(to,form))return result;
  const delta=to!.start-from!.start;
  if(location.kind==='note'&&typeof location.offset==='number'){
    const offset=location.offset+delta;
    if(Number.isSafeInteger(offset)&&offset>=0)return {...result,source:{...source,location:{...location,offset}}};
  }else if(location.kind==='epub'){
    const offset=location.portable.offset+delta;
    if(Number.isSafeInteger(offset)&&offset>=0)return {...result,source:{...source,location:{...location,portable:{...location.portable,offset}}}};
  }
  return result;
}
export function normalizeSavedSourceTitle(text: string): string {
  return normalizeSavedSourceQuote(text).toLowerCase();
}
function normalizedRect(value: unknown): SavedSourceNormalizedRect | undefined {
  if (!obj(value)) return;
  const {x,y,width,height} = value;
  if ([x,y,width,height].some(v => typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1)) return;
  if ((x as number)+(width as number)>1.000001 || (y as number)+(height as number)>1.000001) return;
  return {x:x as number,y:y as number,width:width as number,height:height as number};
}
function portableLocation(value: unknown): SavedSourcePortableEpubLocation | null {
  if (!obj(value) || value.formatVersion !== 1 || !int(value.spineIndex) || !int(value.blockIndex) || !int(value.offset)) return null;
  const {chapterHref,chapterLabel,blockTextHash,pdfPage}=value;
  if (!(chapterHref === null || (str(chapterHref,1024) && !/^(?:[a-z]+:|\/|\\\\)/i.test(chapterHref) && !chapterHref.includes('..'))) ||
      !(chapterLabel === null || str(chapterLabel,512)) ||
      !(blockTextHash === null || (typeof blockTextHash === 'string' && /^[0-9a-f]{8}$/i.test(blockTextHash))) ||
      (pdfPage !== undefined && !int(pdfPage,1))) return null;
  return {formatVersion:1,spineIndex:value.spineIndex,blockIndex:value.blockIndex,offset:value.offset,
    chapterHref,chapterLabel,blockTextHash,...(pdfPage!==undefined?{pdfPage}: {})};
}
function validLocation(value: unknown, kind: SavedSourceKind): SavedSourceLocation | undefined {
  if (!obj(value)) return;
  if (value.kind === 'cue' && ['youtube','external-video'].includes(kind) && int(value.startMs) &&
      (value.endMs === undefined || int(value.endMs,value.startMs))) return {kind:'cue',startMs:value.startMs,
        ...(value.endMs!==undefined?{endMs:value.endMs}:{})};
  if (value.kind==='note' && kind==='note' && (value.blockId===undefined||id(value.blockId)) && (value.offset===undefined||int(value.offset))) {
    return {kind:'note',...(value.blockId!==undefined?{blockId:value.blockId}:{}),...(value.offset!==undefined?{offset:value.offset}:{})};
  }
  if (value.kind==='epub' && kind==='epub') {
    const portable=portableLocation(value.portable);
    if(portable) return {kind:'epub',portable};
  }
  if (value.kind==='page' && (kind==='pdf'||kind==='epub') && int(value.page,1)) {
    const region=normalizedRect(value.region);
    return {kind:'page',page:value.page,...(region?{region}:{})};
  }
  if (value.kind==='image' && kind==='image') {
    const region=normalizedRect(value.region);
    return {kind:'image',...(region?{region}:{})};
  }
  if (value.kind==='web' && kind==='web' && (value.fragment===undefined ||
      (str(value.fragment,160) && /^[#]?[-\p{L}\p{N}_.:]+$/u.test(value.fragment) && !/token|session|password|secret|auth/i.test(value.fragment)))) {
    return {kind:'web',...(value.fragment!==undefined?{fragment:value.fragment}:{})};
  }
}
/** Return a bounded, validated v1 view. Unknown future versions round trip in
 * the surrounding saved context but are not interpreted as navigable v1. */
export function validateSavedWordSource(value: unknown): SavedSourceV1 | null {
  if (!obj(value)||value.version!==1||!str(value.title,300)||!['web','mobile','extension'].includes(String(value.capturedVia))||!obj(value.resource)) return null;
  const r=value.resource; let resource: SavedSourceResource;
  if (r.kind==='note'&&id(r.noteId)) resource={kind:'note',noteId:r.noteId};
  else if (typeof r.kind==='string'&&assets.has(r.kind)) {
    const kind=r.kind as 'epub'|'pdf'|'image';
    const fileName=str(r.fileName,512)&&!/[\/\\\\]/.test(r.fileName)?r.fileName:undefined;
    if(typeof r.sha256==='string'&&hashRE.test(r.sha256))resource={kind,sha256:r.sha256.toLowerCase(),...(fileName?{fileName}:{})};
    else if(id(r.localId)&&id(r.deviceScope))resource={kind,localId:r.localId,deviceScope:r.deviceScope,...(fileName?{fileName}:{})};
    else return null;
  } else if(r.kind==='youtube'&&typeof r.videoId==='string'&&youtubeRE.test(r.videoId)) resource={kind:'youtube',videoId:r.videoId};
  else if(r.kind==='web'&&typeof r.url==='string') {
    const url=canonicalSavedSourceUrl(r.url);if(!url)return null;resource={kind:'web',url};
  } else if(r.kind==='external-video'&&providers.has(r.provider as SavedSourceProvider)&&typeof r.url==='string') {
    const provider=r.provider as SavedSourceProvider,url=canonicalSavedSourceUrl(r.url,provider);if(!url)return null;
    const mediaId = id(r.mediaId) && new URL(url).pathname.split('/').some(part => { try { return decodeURIComponent(part) === r.mediaId; } catch { return false; } }) ? r.mediaId : undefined;
    resource={kind:'external-video',provider,url,...(mediaId?{mediaId}:{}),
      ...(provider==='netflix'&&int(r.seasonNumber,1)&&r.seasonNumber<=10000?{seasonNumber:r.seasonNumber}:{}),
      ...(provider==='netflix'&&int(r.episodeNumber,1)&&r.episodeNumber<=10000?{episodeNumber:r.episodeNumber}:{})};
  } else if(r.kind==='other'&&categories.has(r.category as SavedSourceTextCategory)){
    const category=r.category as SavedSourceTextCategory;
    // Generated snippets retain category, not a conversation/response link.
    const url=category!=='generated'&&typeof r.url==='string'?canonicalSavedSourceUrl(r.url):null;
    resource={kind:'other',category,...(url?{url}:{})};
  } else return null;
  const location=validLocation(value.location,resource.kind);
  return {version:1,title:resource.kind==='other'&&resource.category==='generated'?'AI generated':value.title,capturedVia:value.capturedVia as SavedSourceV1['capturedVia'],resource,...(location?{location}:{})};
}
export const createSavedWordSource = (s: SavedSourceV1): SavedSourceV1 | undefined => validateSavedWordSource(s)??undefined;

export interface SavedSourceDescription {
  kind: Exclude<SavedSourceKind,'other'>|'text';
  title?: string;
  source?: SavedSourceV1;
  provider?: SavedSourceProvider;
  url?: string;
  legacy: boolean;
  replayable: boolean;
  showAttribution: boolean;
  pageHint?: number;
  iconKey: string;
}
const iconKeys: Record<SavedSourceDescription['kind'],string> = {
  note:'NotebookPen',epub:'BookOpen',pdf:'FileText',image:'Image',web:'Globe',
  youtube:'Play','external-video':'Clapperboard',text:'Type',
};
function legacyPageHint(title: string): {title:string;pageHint?:number} {
  // Only recognized reader-introduced page decorations, not arbitrary trailing numbers.
  const m=/^(.*?)\s+[—–-]\s+(?:page|página|p\.\s*|seite|ページ|第)\s*(\d+)\s*(?:页|頁)?$/iu.exec(title);
  return m&&m[1]&&int(Number(m[2]),1)?{title:m[1],pageHint:Number(m[2])}:{title};
}
function knownReaderKind(ctx: SavedWordContext): 'note'|'epub'|'pdf'|'image'|'web'|undefined {
  if (ctx.readerKind) return ctx.readerKind;
  const decorated=legacyPageHint(ctx.textTitle??'').title;
  if (/\.epub$/i.test(decorated)) return 'epub';
  if (/\.pdf$/i.test(decorated)) return 'pdf';
  if (/\.(?:png|jpe?g|webp|heic|gif|tiff?)$/i.test(decorated)) return 'image';
  return undefined;
}
/** Display semantics distinct from storage. Text snippet provenance is never shown. */
export function describeSavedWordSource(ctx: SavedWordContext | null | undefined): SavedSourceDescription {
  const source=validateSavedWordSource(ctx?.source);
  const base={legacy:!source,replayable:false,showAttribution:false,kind:'text' as const,iconKey:'Type'};
  if(source){
    const r=source.resource;
    if(r.kind==='other') return {...base,source};
    const kind=r.kind;
    return {kind,source,title:source.title||undefined,legacy:false,replayable:kind==='youtube',showAttribution:true,
      iconKey:iconKeys[kind],...(r.kind==='external-video'?{provider:r.provider,url:r.url}:r.kind==='web'?{url:r.url}:{}),
      ...(source.location?.kind==='page'?{pageHint:source.location.page}:{})};
  }
  // A future or malformed explicit source is intentionally not guessed from older metadata.
  if(!ctx||ctx.source!==undefined)return base;
  if(ctx.youtube_id && youtubeRE.test(ctx.youtube_id))return {...base,kind:'youtube',iconKey:'Play',title:ctx.videoTitle||undefined,showAttribution:true,replayable:true};
  if(ctx.videoTitle?.trim())return {...base,kind:'external-video',iconKey:'Clapperboard',title:ctx.videoTitle,showAttribution:true};
  const kind=knownReaderKind(ctx);
  if(kind&&ctx.textTitle?.trim()){
    const {title,pageHint}=legacyPageHint(ctx.textTitle);
    return {...base,kind,iconKey:iconKeys[kind],title,showAttribution:true,...(pageHint?{pageHint}:{})};
  }
  return base;
}
/** Display-only original label for an untyped historical context. It is
 * not a resource identity or a source-kind inference; callers give a unique
 * authorized resolver match precedence over this fallback. */
export function legacySavedSourceLabel(ctx:SavedWordContext|null|undefined):string|null {
  if(!ctx||ctx.source!==undefined||describeSavedWordSource(ctx).kind!=='text')return null;
  return ctx.textTitle?.trim()?ctx.textTitle:null;
}
export interface LegacySavedSourceCandidate {
  kind:'note'|'epub'|'pdf'|'image'; id:string; title?:string;fileName?:string;aliases?:string[];sha256?:string;
}
/** Old saved titles or shelf filenames may omit the known file suffix.
 * Treat one absent suffix as a representation difference, never two different
 * suffixes or a guess about the kind. The caller still requires a unique
 * distinct resource after checking both exact and suffix-equivalent labels. */
function legacySourceTitleMatch(left:string,right:string,kind:LegacySavedSourceCandidate['kind']):boolean {
  const a=normalizeSavedSourceTitle(left),b=normalizeSavedSourceTitle(right);
  if(a===b)return true;
  if(kind==='note')return false;
  const extension=/\.(epub|pdf|png|jpe?g|webp|heic|gif|tiff?)$/i;
  const ae=extension.exec(a),be=extension.exec(b);
  if(!!ae===!!be)return false;
  const ext=(ae??be)![1]!;
  if(kind==='pdf'&&ext!=='pdf'||kind==='epub'&&ext!=='epub'||kind==='image'&&(ext==='pdf'||ext==='epub'))return false;
  return (ae?a.slice(0,ae.index):a)===(be?b.slice(0,be.index):b);
}
export function findLegacySavedSource<T extends LegacySavedSourceCandidate>(ctx:SavedWordContext|null|undefined,candidates:T[]):{candidate:T;pageHint?:number}|null {
  if(!ctx||ctx.source!==undefined||!ctx.textTitle?.trim()||ctx.youtube_id||ctx.videoTitle)return null;
  const kind=knownReaderKind(ctx);
  if(kind==='web')return null;
  const name=ctx.textTitle;
  const parsed=legacyPageHint(name);
  const matches=(s:string)=>{
    const distinct=new Map<string,T>();
    for(const c of candidates){
      if(kind&&c.kind!==kind)continue;
      if([c.title,c.fileName,...(c.aliases??[])].some(v=>v&&legacySourceTitleMatch(s,v,c.kind))){
        const k=c.sha256?c.kind+':'+c.sha256.toLowerCase():c.kind+':'+c.id;
        distinct.set(k,c);
      }
    }
    return [...distinct.values()];
  };
  let found=matches(name);
  if(found.length===0&&parsed.title!==name)found=matches(parsed.title);
  return found.length===1?{candidate:found[0]!,...(parsed.pageHint?{pageHint:parsed.pageHint}:{})}:null;
}
/** Bound future opaque source payloads and preserve their separate local
 * identity without ever interpreting them as navigation instructions. */
function opaqueSavedSourceKey(value:unknown):string|null {
  if(!obj(value)||!int(value.version,2))return null;
  const serialize=(v:unknown,depth:number):string=>{
    if(depth>20)throw new Error('Source nesting limit');
    if(v===null||typeof v==='boolean'||typeof v==='string')return JSON.stringify(v);
    if(typeof v==='number'&&Number.isFinite(v))return JSON.stringify(v);
    if(Array.isArray(v))return '['+v.map(x=>serialize(x,depth+1)).join(',')+']';
    if(obj(v))return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+serialize(v[k],depth+1)).join(',')+'}';
    throw new Error('Invalid opaque source');
  };
  try {
    const key=serialize(value,0);
    // encodeURIComponent preserves the UTF-8 byte limit on native and web
    // even when TextEncoder is unavailable.
    const bytes=encodeURIComponent(key).replace(/%[0-9A-F]{2}/g,'x').length;
    return bytes<=16384?key:null;
  }catch{return null;}
}
/** Canonical serialization for source-aware client occurrence comparisons.
 * The backend hashes this same tuple with SHA-256. Legacy/no-ID rows return
 * null so callers apply their existing legacy identity rules. */
export function savedOccurrenceIdentity(form:string,ctx:SavedWordContext|null|undefined):string|null {
  const source=validateSavedWordSource(ctx?.source);
  if(!ctx)return null;
  if(!source){if(ctx.source===null)return JSON.stringify([['invalid-source'],form,normalizeSavedSourceQuote(ctx.text)]);const opaque=opaqueSavedSourceKey(ctx.source);return opaque?JSON.stringify([['opaque',opaque],form,normalizeSavedSourceQuote(ctx.text)]):null;}
  const r=source.resource;
  let resource: string[];
  switch(r.kind){
    case 'note':resource=['note',r.noteId];break;
    case 'epub':case 'pdf':case 'image':
      resource='sha256' in r?[r.kind,'sha256',r.sha256]:[r.kind,'local',r.deviceScope,r.localId];break;
    case 'youtube':resource=['youtube',r.videoId];break;
    case 'web':resource=['web',r.url];break;
    case 'external-video':resource=['external-video',r.provider,r.url];break;
    case 'other':resource=['other',r.category,...(r.url?[r.url]:[])];break;
  }
  const tuple:unknown[]=[resource,form,normalizeSavedSourceQuote(ctx.text)];
  if((r.kind==='youtube'||r.kind==='external-video')&&source.location?.kind==='cue')tuple.push(source.location.startMs);
  return JSON.stringify(tuple);
}

/** Pure display-only emphasis of the stored surface/phrase. Preserve the exact
 * original sentence and never tokenize, guess inflections, or issue requests.
 * For whitespace-delimited scripts avoid matching inside a different word;
 * scripts without reliable inter-word spaces support literal substrings. */
export function splitSavedContextEmphasis(text: string, form: string | null | undefined): Array<{text:string;emphasis:boolean}> {
  const target = form?.trim();
  if (!text || !target) return [{text,emphasis:false}];
  const escaped = Array.from(target).map(c => '\\^$.*+?()[]{}|'.includes(c) ? '\\' + c : c).join('');
  const pattern = new RegExp(escaped,'giu');
  const compactScript = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u.test(target);
  const startsWord = /^[\p{L}\p{N}\p{M}]/u.test(target);
  const endsWord = /[\p{L}\p{N}\p{M}]$/u.test(target);
  const result: Array<{text:string;emphasis:boolean}> = [];
  let last = 0;
  for (const hit of text.matchAll(pattern)) {
    const start = hit.index!;
    const end = start + hit[0].length;
    if (!compactScript && (startsWord && /[\p{L}\p{N}\p{M}]$/u.test(text.slice(0,start)) ||
      endsWord && /^[\p{L}\p{N}\p{M}]/u.test(text.slice(end)))) continue;
    if (start > last) result.push({text:text.slice(last,start),emphasis:false});
    result.push({text:hit[0],emphasis:true});
    last = end;
  }
  if (last < text.length) result.push({text:text.slice(last),emphasis:false});
  return result.length ? result : [{text,emphasis:false}];
}


/** Pick the form belonging to the saved sentence, not the live lookup or
 * dictionary head. A legacy record may have only a collection of stored
 * forms: recover only an unambiguous exact literal match. */
export function savedContextDisplayForm(text:string, occurrenceForm?:string|null, contextForm?:string|null, storedForms?:readonly string[]):string {
  const matches=(form:string|null|undefined)=>!!form?.trim()&&splitSavedContextEmphasis(text,form).some(part=>part.emphasis);
  if(matches(occurrenceForm))return occurrenceForm!.trim();
  if(matches(contextForm))return contextForm!.trim();
  const found=new Map<string,string>();
  for(const form of storedForms??[])if(matches(form))found.set(form.trim().toLowerCase(),form.trim());
  return found.size===1?Array.from(found.values())[0]!:'';
}

/** Clip already matched literal spans without falsely highlighting the
 * partial prefix of a word that crosses the preview boundary. */
export function clipSavedContextEmphasis(runs:ReturnType<typeof splitSavedContextEmphasis>,length:number) {
  const clipped:typeof runs=[];
  let remaining=length;
  for(const run of runs){
    if(remaining<=0)break;
    if(run.text.length<=remaining){clipped.push(run);remaining-=run.text.length;continue;}
    if(!run.emphasis)clipped.push({...run,text:run.text.slice(0,remaining).trimEnd()});
    break;
  }
  // Whitespace immediately before an ellipsis belongs to the omitted text.
  const last=clipped.at(-1);
  if(last&&!last.emphasis)clipped[clipped.length-1]={...last,text:last.text.trimEnd()};
  return clipped;
}
