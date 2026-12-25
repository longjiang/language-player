import { describe, expect, it, vi } from 'vitest';
import { verifiedQuoteMatches, findVerifiedBlockQuote, resolveWebInternal, savedSourcePdfPage,webFileContext,webNoteContext,webPageContext,webVideoContext,webLookupContext,webPdfRegionContext,snippetContext,ensureWebSaveContext } from './saved-source-navigation';

describe('saved source exact quote verification', () => {
  it('accepts NFC and whitespace equivalents while retaining UTF-16 ranges', () => {
    const text = 'prefix cafe\u0301\n  azul suffix';
    const match = verifiedQuoteMatches(text, 'café azul');
    expect(match).toHaveLength(1);
    expect(text.slice(match[0]!.start, match[0]!.end)).toBe('cafe\u0301\n  azul');
  });
  it('does not treat changed case, punctuation or missing quote as a match', () => {
    expect(verifiedQuoteMatches('Hola, mundo', 'hola, mundo')).toEqual([]);
    expect(verifiedQuoteMatches('Hola, mundo', 'Hola mundo')).toEqual([]);
    expect(verifiedQuoteMatches('hola', '')).toEqual([]);
  });
  it('prefers the verified hinted block, then first saved quote in reading order', () => {
    const blocks = [{kind:'text',text:'hola amigo'}, {kind:'image'}, {kind:'text',text:'Otra vez hola amigo'}];
    expect(findVerifiedBlockQuote(blocks,'hola amigo',2)).toEqual({blockIndex:2,start:9,end:19});
    expect(findVerifiedBlockQuote(blocks,'hola amigo',1)).toEqual({blockIndex:0,start:0,end:10});
    expect(findVerifiedBlockQuote(blocks,'adiós',2)).toBeNull();
  });
});

const inventory=vi.hoisted(()=>({items:[] as Array<Record<string,unknown>>}));
vi.mock('@/lib/epub-store',()=>({listEpubs:async()=>[]}));
vi.mock('@/lib/shelf-sync',()=>({listShelf:async()=>({items:inventory.items})}));
vi.mock('@/lib/image-reader-store',()=>({loadImageGallery:async()=>null}));

describe('legacy PDF cloud shelf resolution',()=>{
  const pdf={kind:'ebook',mime:'application/pdf',l2:'es',title:'1989 Fixture – Book',bookTitle:'Bibliographic title',sha256:'a'.repeat(64)};
  const context={form:'palabra',text:'Una palabra.',readerKind:'pdf' as const,textTitle:'1989 Fixture – Book.pdf — Page 10'};
  it('uses the historic extensionless shelf title as an exact PDF filename alias even when bookTitle differs',async()=>{
    inventory.items=[pdf];
    expect(await resolveWebInternal(context,'es','owner')).toMatchObject({kind:'pdf',sha256:pdf.sha256,cloudOnly:true,pageHint:10});
  });
  it('restores a declared PDF extension on historical extensionless fileName metadata',async()=>{
    inventory.items=[{...pdf,fileName:pdf.title,bookTitle:'Unreliable bibliographic title'},{...pdf,sha256:'b'.repeat(64),title:'Other book by the same author',fileName:'Other book by the same author'}];
    expect(await resolveWebInternal(context,'es','owner')).toMatchObject({kind:'pdf',sha256:pdf.sha256,cloudOnly:true,pageHint:10});
  });
  it('does not guess when two distinct PDF digests share the legacy title',async()=>{
    inventory.items=[pdf,{...pdf,sha256:'b'.repeat(64)}];
    expect(await resolveWebInternal(context,'es','owner')).toBeNull();
  });
  it('classifies a generic MIME row only from actual PDF filename and keeps it separate from EPUB',async()=>{
    inventory.items=[{...pdf,mime:'application/octet-stream',fileName:'1989 Fixture – Book.pdf'},{...pdf,mime:'application/epub+zip',sha256:'b'.repeat(64)}];
    expect(await resolveWebInternal(context,'es','owner')).toMatchObject({kind:'pdf',sha256:pdf.sha256});
  });
});


it('opens a saved physical PDF page only when the recorded page is valid, without clamping',()=>{
  const context={form:'palabra',text:'Una frase.'};
  expect(savedSourcePdfPage({context,pageHint:20},24)).toBe(20);
  expect(savedSourcePdfPage({context,pageHint:20},19)).toBeUndefined();
  expect(savedSourcePdfPage({context,pageHint:0},20)).toBeUndefined();
  expect(savedSourcePdfPage({context,pageHint:1.5},20)).toBeUndefined();
  expect(savedSourcePdfPage({context},20)).toBeUndefined();
});

describe('web capture source contract',()=>{
 it('preserves native page identity and exact block-relative locations',()=>{
   const common={title:'Fixture',id:'book',sha256:'a'.repeat(64),ownedOnShelf:true,owner:'owner'};
   for(const kind of ['pdf','epub'] as const)expect(webFileContext({...common,kind,location:{kind:'page',page:24}}).source).toMatchObject({resource:{kind,sha256:common.sha256},location:{kind:'page',page:24}});
   const note=webNoteContext(123,'Note');
   const ctx={...note,source:{...note.source!,location:{kind:'note' as const,blockId:'3',offset:5}}};
   expect(webLookupContext(ctx,12).source?.location).toEqual({kind:'note',blockId:'3',offset:17});
   expect(webLookupContext(ctx,undefined)).toEqual(ctx);
 });
 it('retains timed YouTube cues including duration and strips tracking from web sources',()=>{
   expect(webVideoContext('abcdefghijk','Video',12.25,1.5).source).toMatchObject({resource:{kind:'youtube',videoId:'abcdefghijk'},location:{kind:'cue',startMs:12250,endMs:13750}});
   expect(webPageContext('https://example.com/article?utm_source=tracking#chapter-3','Fixture').source).toMatchObject({resource:{kind:'web',url:'https://example.com/article'},location:{kind:'web',fragment:'#chapter-3'}});
   expect(webPageContext('https://example.com/article#auth-secret','Fixture').source?.location).toBeUndefined();
 });
 it('keeps snippet metadata only and does not overwrite legacy reader provenance',()=>{
   const ctx={form:'palabra',text:'Una palabra.'};
   expect(ensureWebSaveContext(ctx).source).toMatchObject({resource:{kind:'other',category:'unknown'}});
   const ai={...ctx,...snippetContext('generated','AI response')};
   expect(ensureWebSaveContext(ai)).toEqual(ai);
   expect(ai.source).toEqual({version:1,title:'AI generated',capturedVia:'web',resource:{kind:'other',category:'generated'}});
   const old={...ctx,readerKind:'pdf' as const,textTitle:'Fixture'};
   expect(ensureWebSaveContext(old)).toEqual(old);
   const legacy={...ctx,textTitle:"Historical book title"};
   expect(ensureWebSaveContext(legacy)).toEqual(legacy);
 });
});

it('captures a physical PDF selection region without storing screen coordinates',()=>{
 const source=webFileContext({kind:'pdf',title:'Fixture',id:'fixture',sha256:'a'.repeat(64),ownedOnShelf:true,owner:'owner',location:{kind:'page',page:37}});
 const ctx=webPdfRegionContext(source,[{x:.125,y:.25,width:.125,height:.125},{x:.25,y:.25,width:.125,height:.125}]);
 expect(ctx.source?.location).toEqual({kind:'page',page:37,region:{x:.125,y:.25,width:.25,height:.125}});
 expect(webPdfRegionContext(source,[{x:200,y:50,width:50,height:10}]).source?.location).toEqual({kind:'page',page:37});
});
