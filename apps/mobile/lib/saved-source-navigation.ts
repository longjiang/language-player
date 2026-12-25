/** SPEC-153: private, single-use, account-scoped source navigation intents.
 * Route params carry only this opaque token, never saved text or a local URI.
 */
import { createSavedWordSource, describeSavedWordSource, findLegacySavedSource, normalizeSavedSourceQuote, type SavedSourceV1, type SavedWordContext, type SavedSourceResource } from '@langplayer/shared';
import type { ContentBlock } from '@/lib/parse-markdown';
import { bookBibliographicDisplay } from '@langplayer/shared';
import { baseCode, hashBlockText } from '@langplayer/utils';

type ReaderKind = 'note' | 'epub' | 'pdf' | 'image';
export type ReaderDestination = { kind: ReaderKind; id: string; sha256?: string; pageHint?: number; displayTitle?:string; cloud?: boolean; coverUri?:string; coverFileId?:string };
export interface SourceIntent {
  owner: string;
  l2: string;
  context: SavedWordContext;
  destination: ReaderDestination;
  expires: number;
}
const intents = new Map<string, SourceIntent>();
const TTL_MS = 5 * 60_000;
let seq = 0;
export function enqueueSavedSourceIntent(owner: string, l2: string, context: SavedWordContext, destination: ReaderDestination): string {
  const now = Date.now();
  for (const [key, value] of intents) if (value.expires <= now) intents.delete(key);
  const token = `${now.toString(36)}-${(++seq).toString(36)}-${Math.random().toString(36).slice(2)}`;
  intents.set(token, { owner, l2: baseCode(l2), context, destination, expires: now + TTL_MS });
  return token;
}
export function peekSavedSourceIntent(token: unknown, owner: string | undefined | null, l2: string, kinds: ReaderKind[]): SourceIntent | null {
  if (typeof token !== 'string' || !owner) return null;
  const intent = intents.get(token);
  if (!intent || intent.expires <= Date.now() || intent.owner !== owner || intent.l2 !== baseCode(l2) || !kinds.includes(intent.destination.kind)) return null;
  return intent;
}
export function finishSavedSourceIntent(token: unknown): void {
  if (typeof token === 'string') intents.delete(token);
}

/** Keep the reader's captured sentence when dictionary detail is opened. The
 * route carries only an opaque account/language/entry-scoped key. */
const detailIntents = new Map<string,{owner:string;l2:string;entryId:string;context:SavedWordContext;expires:number}>();
export function enqueueSavedContextDetail(owner:string,l2:string,entryId:string,context:SavedWordContext):string {
  const now=Date.now();
  for(const [key,value] of detailIntents)if(value.expires<=now)detailIntents.delete(key);
  const token=`detail-${now.toString(36)}-${(++seq).toString(36)}-${Math.random().toString(36).slice(2)}`;
  detailIntents.set(token,{owner,l2:baseCode(l2),entryId,context,expires:now+TTL_MS});
  return token;
}
export function getSavedContextDetail(token:unknown,owner:string|undefined,l2:string,entryId:string):SavedWordContext|undefined {
  if(typeof token!=='string'||!owner)return undefined;
  const intent=detailIntents.get(token);
  return intent&&intent.expires>Date.now()&&intent.owner===owner&&intent.l2===baseCode(l2)&&intent.entryId===entryId?intent.context:undefined;
}

export function makeMobileSource(title: string, resource: SavedSourceResource, location?: SavedSourceV1['location']): SavedSourceV1 | undefined {
  // A malformed/overlong presentation label must not discard a valid resource ID.
  const safeTitle=title.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,300);
  return createSavedWordSource({ version: 1, capturedVia: 'mobile', title:safeTitle, resource, ...(location ? { location } : {}) });
}
export function makeMobileSnippet(category: Extract<SavedSourceResource, { kind: 'other' }>['category']): SavedSourceV1 | undefined {
  return makeMobileSource(category, {kind:'other',category});
}
export function makeMobileVideoSource(videoId?: string, title?: string, time?: number): SavedSourceV1 | undefined {
  if (!videoId) return undefined;
  return makeMobileSource(title || 'Video', {kind:'youtube',videoId},
    Number.isFinite(time) && (time ?? -1) >= 0 ? {kind:'cue', startMs:Math.round(time! * 1000)} : undefined);
}
export function bookSource(kind:'epub'|'pdf'|'image', title:string, sha256?:string, fileName?:string, location?:SavedSourceV1['location'], local?:{deviceScope:string;localId:string}): SavedSourceV1|undefined {
  const identity=sha256&&/^[a-f0-9]{64}$/i.test(sha256)?{sha256:sha256.toLowerCase()}:local;
  if(!identity)return undefined;
  return makeMobileSource(title,{kind,...identity,...(fileName?{fileName}:{})},location);
}

/** EPUB resource metadata and chapter/page locators are deliberately separate.
 * Legacy fallback always retains the actual book filename (or book title),
 * never a TOC label such as Página-7, even before shelf metadata is ready. */
export function mobileEpubCapture(book:{fileName?:string|null;title?:string|null;bookTitle?:string|null;bookId?:string}|undefined,
  active:{fileName?:string|null;title?:string|null;fallbackTitle:string},local?:{localId:string;deviceScope:string},location?:SavedSourceV1['location']):Partial<SavedWordContext> {
  const fileName=book?.fileName||active.fileName||undefined;
  const title=bookBibliographicDisplay({fileName,title:book?.title||active.title,bookTitle:book?.bookTitle||active.title}).title||active.fallbackTitle;
  return {readerKind:'epub',textTitle:fileName||title,source:bookSource('epub',title,book?.bookId,fileName,location,local)};
}

type CaptureRange={start:number;end:number};
/** The reader supplies an EPUB block-start locator. Promote it to the actual
 * tapped position only when the unmodified complete block hash, exact form
 * and sentence all agree. Native/display-script differences retain the block
 * locator and use the saved quote fallback instead. */
export function anchorMobileReaderContext(ctx:Partial<SavedWordContext>|undefined,rawText:string,text:string,form:string,sentence:string,range:CaptureRange|null|undefined):{ctx?:Partial<SavedWordContext>;anchorRange?:CaptureRange} {
  const source=ctx?.source,location=source?.location;
  if(!source||!range||!Number.isSafeInteger(range.start)||!Number.isSafeInteger(range.end)||range.start<0||range.end<=range.start||location?.kind!=='epub'||!location.portable.blockTextHash||location.portable.offset!==0||rawText!==text||text.slice(range.start,range.end)!==form||hashBlockText(rawText)!==location.portable.blockTextHash)return {ctx};
  const sentenceStart=text.lastIndexOf(sentence,range.start);
  if(sentenceStart<0||range.end>sentenceStart+sentence.length)return {ctx};
  return {ctx:{...ctx,source:{...source,location:{kind:'epub',portable:{...location.portable,offset:range.start}}}},anchorRange:{start:range.start-sentenceStart,end:range.end-sentenceStart}};
}

/** Locate a saved sentence in the already available text. Preserve original
 * offsets while comparing NFC and collapsed whitespace. Never use approximate
 * matches, an unverified position, or query a provider to locate the quote. */
export function findSavedQuote(blocks: ContentBlock[] | null | undefined, quote: string, preferredBlock?: number | null): { blockIndex: number; start: number; end: number } | null {
  if (!blocks?.length) return null;
  const needle = normalizeSavedSourceQuote(quote);
  if (!needle) return null;
  const order = preferredBlock != null && preferredBlock >= 0 && preferredBlock < blocks.length
    ? [preferredBlock, ...blocks.map((_, i) => i).filter(i => i !== preferredBlock)] : blocks.map((_,i)=>i);
  for (const blockIndex of order) {
    const block = blocks[blockIndex];
    if (!block || block.kind !== 'text') continue;
    const source = block.text;
    const direct = source.indexOf(quote);
    if (direct >= 0 && quote.length) return {blockIndex,start:direct,end:direct+quote.length};
    // Group combining marks with their preceding character (no Intl.Segmenter
    // dependency on Hermes), and map collapsed whitespace to source spans.
    let normalized = ''; const starts:number[] = [], ends:number[] = [];
    const pattern = /\s+|[^\s]\p{M}*/gu;
    for (const match of source.matchAll(pattern)) {
      const text = match[0], start=match.index!, end=start+text.length;
      const value = /^\s+$/u.test(text) ? ' ' : text.normalize('NFC');
      for (let i=0;i<value.length;i++) { starts.push(start); ends.push(end); }
      normalized += value;
    }
    const at = normalized.indexOf(needle);
    if (at >= 0) return {blockIndex,start:starts[at]!,end:ends[at+needle.length-1]!};
  }
  return null;
}

export type SourceCandidate = {kind: ReaderKind; id:string; title?: string; bookTitle?:string; fileName?:string; aliases?:string[]; sha256?:string; cloud?:boolean; coverUri?:string; coverFileId?:string; localId?:string; deviceScope?:string};

/** Candidate resolution is pure and restricted to the owning resource kind.
 * Local/remote aliases of one digest are one identity. Strong IDs never fall
 * back to a title, even if a different title happens to be unique. */
export function resolveMobileDestination(context: SavedWordContext, candidates: SourceCandidate[]): ReaderDestination | null {
  // Local indices are installation-global; only this account's registered
  // handles or an authorized shelf row for the exact same verified digest
  // may make a local asset eligible. A coincidental title/foreign local file
  // is never sufficient to reopen or display private content.
  const authorized=candidates.filter(c=>c.kind==='note'||c.cloud||!!(c.localId&&c.deviceScope)||!!(c.sha256&&candidates.some(remote=>remote.cloud&&remote.kind===c.kind&&remote.sha256===c.sha256)));
  candidates=authorized;
  const info=describeSavedWordSource(context);
  const kind=info.kind;
  const resource=info.source?.resource;
  let selected: SourceCandidate | undefined;
  let pageHint=info.pageHint;
  if (info.source) {
    if (!resource || resource.kind !== kind) return null;
    if (resource.kind === 'note') selected=candidates.find(c=>c.kind==='note'&&c.id===resource.noteId);
    else if (!['epub','pdf','image'].includes(resource.kind)) return null;
    else if ('sha256' in resource) selected=candidates.find(c=>c.kind===kind&&c.sha256===resource.sha256&&!c.cloud)??candidates.find(c=>c.kind===kind&&c.sha256===resource.sha256);
    else if ('localId' in resource) selected=candidates.find(c=>c.kind===kind&&!c.cloud&&c.localId===resource.localId&&c.deviceScope===resource.deviceScope);
    const loc=info.source.location;
    if (loc?.kind==='page') pageHint=loc.page;
    if (loc?.kind==='epub'&&loc.portable.pdfPage) pageHint=loc.portable.pdfPage;
  } else {
    const legacy=findLegacySavedSource(context,candidates);
    if (!legacy) return null;
    selected=legacy.candidate.sha256 ? candidates.find(c=>c.kind===legacy.candidate.kind&&c.sha256===legacy.candidate.sha256&&!c.cloud)??legacy.candidate : legacy.candidate;
    pageHint=legacy.pageHint;
  }
  if(!selected)return null;
  const remote=candidates.find(c=>c.cloud&&c.kind===selected!.kind&&!!selected!.sha256&&c.sha256===selected!.sha256);
  return {kind:selected.kind,id:selected.id,sha256:selected.sha256,cloud:selected.cloud,pageHint,displayTitle:selected.kind==='epub'?bookBibliographicDisplay({...selected,bookTitle:selected.bookTitle??remote?.bookTitle}).title||undefined:undefined,coverUri:selected.coverUri,coverFileId:selected.coverFileId??remote?.coverFileId};
}
