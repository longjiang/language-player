/** Resolve legacy metadata only against the signed-in owner’s cloud inventory. */
import { bookBibliographicDisplay, describeSavedWordSource, findLegacySavedSource, type LegacySavedSourceCandidate, type SavedWordContext } from '@langplayer/shared';
import { authorizedFetch, getAuthState } from './auth';
import { API_BASE } from './api-config';

type CoverCandidate = LegacySavedSourceCandidate & {coverFileId?:string;bookTitle?:string};
const pending = new Map<string, { expires: number; promise: Promise<CoverCandidate[]> }>();
const covers = new Map<string,{expires:number;promise:Promise<string|null>}>();
const TTL = 30_000;
const hash = /^[a-f0-9]{64}$/i;
const coverIdPattern = /^[A-Za-z0-9_-]{1,160}$/;
const baseLang = (s: string) => s.split('-')[0];
function str(value: unknown): string | undefined { return typeof value === 'string' && value.trim() ? value : undefined; }

export function legacySourceEligible(ctx: SavedWordContext): boolean {
  return ctx.source === undefined && !!ctx.textTitle?.trim() && !ctx.youtube_id && !ctx.videoTitle && !['web','youtube','external-video'].includes(describeSavedWordSource(ctx).kind);
}

export function cloudSourceCandidates(books: unknown, notes: unknown, l2: string): CoverCandidate[] {
  if (!books || typeof books !== 'object' || !Array.isArray((books as {items?:unknown}).items) || !Array.isArray(notes)) throw new Error('Incomplete inventory');
  const candidates: CoverCandidate[] = [];
  for (const row of (books as {items: unknown[]}).items) {
    if (!row || typeof row !== 'object') throw new Error('Incomplete inventory');
    const b = row as Record<string,unknown>;
    if (b.kind !== 'ebook' && b.kind !== 'image') continue;
    if (typeof b.l2 === 'string' && b.l2 && baseLang(b.l2) !== baseLang(l2)) continue;
    if (typeof b.sha256 !== 'string' || !hash.test(b.sha256)) throw new Error('Incomplete inventory');
    const original = str(b.title), name = str(b.fileName), bookTitle=str(b.bookTitle);
    const declared = str(b.mime)?.split(';')[0]?.trim().toLowerCase();
    const declaredKind = declared==='application/pdf'?'pdf':declared==='application/epub+zip'?'epub':undefined;
    const suffix = /\.(pdf|epub)$/i.exec(name||original||'')?.[1]?.toLowerCase() as 'pdf'|'epub'|undefined;
    const kind = b.kind === 'image' ? 'image' : declaredKind || suffix || 'epub';
    // Preserve actual imported labels; the shared resolver performs
    // format-validated symmetric suffix matching and deduplicates by SHA.
    const aliases=[original,name,bookTitle].filter((v):v is string=>!!v);
    candidates.push({kind, id:b.sha256, sha256:b.sha256, title:bookTitle||original||name, bookTitle, fileName:name, aliases, ...(kind !== 'image' && typeof b.coverFileId === 'string' && coverIdPattern.test(b.coverFileId) ? {coverFileId:b.coverFileId} : {})});
  }
  for (const row of notes) {
    if (!row || typeof row !== 'object') throw new Error('Incomplete inventory');
    const n = row as Record<string,unknown>;
    if (typeof n.id !== 'number' || !Number.isSafeInteger(n.id) || typeof n.title !== 'string') throw new Error('Incomplete inventory');
    candidates.push({kind:'note', id:String(n.id), title:n.title});
  }
  return candidates;
}
export function clearLegacyInventory(): void { pending.clear(); covers.clear(); }
async function inventory(owner: string, l2: string, group: 'notes'|'books'|'all'): Promise<CoverCandidate[]> {
  if ((await getAuthState())?.userId !== owner) throw new Error('Account changed');
  // Untyped legacy titles require both inventories, but share the two cached
  // calls with already-rendered explicit note/book contexts.
  if (group === 'all') return (await Promise.all([inventory(owner,l2,'notes'),inventory(owner,l2,'books')])).flat();
  const now = Date.now(), key = JSON.stringify([owner,l2,group]);
  for (const [k,v] of pending) if (v.expires <= now || k !== key && JSON.parse(k)[0] !== owner) pending.delete(k);
  const existing = pending.get(key);
  if (existing) return existing.promise;
  const promise = (async () => {
    // Only the lean owner shelf endpoint: never use a full OCR list for this.
    const requests = await Promise.all([
      group === 'notes' ? null : authorizedFetch(API_BASE + '/books?metadataOnly=true', {cache:'no-store'}, owner),
      group === 'books' ? null : authorizedFetch(API_BASE + '/user-notes?l2=' + encodeURIComponent(l2), {cache:'no-store'}, owner),
    ]);
    const [books,notes] = requests;
    if (group !== 'notes' && (!books?.ok || books.headers.get('X-LP-Metadata-Only') !== '1')) { void books?.body?.cancel().catch(()=>{}); throw new Error('Lean inventory unavailable'); }
    if (group !== 'books' && !notes?.ok) throw new Error('Note inventory unavailable');
    const data = books ? await books.json() : {items:[],metadataOnly:true};
    if (data.metadataOnly !== true) throw new Error('Lean inventory unavailable');
    const candidates = cloudSourceCandidates(data,notes ? await notes.json() : [],l2);
    if ((await getAuthState())?.userId !== owner) throw new Error('Account changed');
    return candidates;
  })();
  pending.set(key,{expires:now+TTL,promise});
  // Cache failures for the same short interval to avoid retry storms.
  return promise;
}
export async function matchExtensionLegacySource(ctx: SavedWordContext, owner: string, l2: string) {
  if (!owner || !legacySourceEligible(ctx)) return null;
  try {
    const candidates = await inventory(owner,l2,describeSavedWordSource(ctx).kind === 'note' ? 'notes' : describeSavedWordSource(ctx).kind === 'text' ? 'all' : 'books');
    if ((await getAuthState())?.userId !== owner) return null;
    return findLegacySavedSource(ctx,candidates);
  } catch { return null; }
}

/** Only a cover ID supplied by the authenticated metadata listing can reach
 * this endpoint. Signed links are short-lived memory-only values and must
 * point back to the exact Flask file, never a third-party URL. */
async function signedCover(owner:string,id:string):Promise<string|null> {
  if (!coverIdPattern.test(id)||(await getAuthState())?.userId!==owner) return null;
  const now=Date.now(), key=JSON.stringify([owner,id]);
  for(const [k,v] of covers) if(v.expires<=now||JSON.parse(k)[0]!==owner) covers.delete(k);
  const existing=covers.get(key);
  if(existing) return existing.promise;
  const promise=(async()=>{
    const res=await authorizedFetch(API_BASE+'/files/'+encodeURIComponent(id)+'/url',{cache:'no-store'},owner);
    if(!res?.ok) return null;
    const data=await res.json();
    if(typeof data.url!=='string'||(await getAuthState())?.userId!==owner) return null;
    const parsed=new URL(data.url);
    if(parsed.origin!==API_BASE||parsed.username||parsed.password||parsed.pathname!=='/files/'+encodeURIComponent(id)||!parsed.searchParams.get('t')||!parsed.searchParams.get('exp'))return null;
    const expiry=Number(parsed.searchParams.get('exp'));
    if(!Number.isFinite(expiry)||expiry*1000<=Date.now())return null;
    return parsed.href;
  })().catch(()=>null);
  covers.set(key,{expires:now+30_000,promise});
  return promise;
}
export async function extensionBookMetadata(ctx:SavedWordContext, owner:string, l2:string):Promise<{title?:string;url:string|null}|null>{
  try {
    if(!owner||(await getAuthState())?.userId!==owner)return null;
    const info=describeSavedWordSource(ctx), resource=info.source?.resource;
    let candidate:CoverCandidate|undefined;
    if(resource&&(resource.kind==='epub'||resource.kind==='pdf')&&'sha256' in resource){
      candidate=(await inventory(owner,l2,'books')).find(c=>c.kind===resource.kind&&c.sha256===resource.sha256);
    }else if(legacySourceEligible(ctx)){
      candidate=(await matchExtensionLegacySource(ctx,owner,l2))?.candidate;
    }
    if(!candidate||!['epub','pdf'].includes(candidate.kind)||(await getAuthState())?.userId!==owner)return null;
    const url=candidate.coverFileId?await signedCover(owner,candidate.coverFileId):null;
    return (await getAuthState())?.userId===owner?{title:candidate.kind==='epub'?bookBibliographicDisplay(candidate).title||undefined:undefined,url}:null;
  }catch{return null;}
}

export async function extensionBookCover(ctx:SavedWordContext,owner:string,l2:string):Promise<string|null>{
  return (await extensionBookMetadata(ctx,owner,l2))?.url??null;
}
