import { describe, expect, it, vi } from 'vitest';
import { verifiedQuoteMatches, findVerifiedBlockQuote, resolveWebInternal, prepareInternalSourcePath, consumeSourceIntent, savedSourcePdfPage,webFileContext,webBookContext,webEpubBlockContext,webPhysicalPageContext,webNoteContext,webPageContext,webVideoContext,webLookupContext,webPdfRegionContext,snippetContext,ensureWebSaveContext } from './saved-source-navigation';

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


it('keeps Página-N in EPUB location instead of replacing book title, on regular and illustrated pages',()=>{
 const input={kind:'epub' as const,bookTitle:'Illustrated biography',fileName:'Original book.epub',id:'a'.repeat(64),sha256:'a'.repeat(64),ownedOnShelf:true,owner:'owner'};
 const base=webBookContext(input);
 const regular=webEpubBlockContext(base,{formatVersion:1,spineIndex:11,blockIndex:2,offset:0,chapterHref:'pagina-12.xhtml',chapterLabel:'Página-12',blockTextHash:'abcdef12'});
 expect(regular).toMatchObject({textTitle:'Illustrated biography',readerKind:'epub',source:{title:'Illustrated biography',resource:{kind:'epub',sha256:input.id,fileName:input.fileName},location:{kind:'epub',portable:{chapterLabel:'Página-12'}}}});
 const image=webPhysicalPageContext(base,'epub',12);
 expect(image).toMatchObject({textTitle:'Illustrated biography',readerKind:'epub',source:{title:'Illustrated biography',resource:{kind:'epub',sha256:input.id,fileName:input.fileName},location:{kind:'page',page:12}}});
 const fallback=webBookContext({...input,bookTitle:'   '});
 expect(fallback.textTitle).toBe(input.fileName);
 expect(fallback.source?.title).toBe(input.fileName);
 const noMetadata=webBookContext({...input,bookTitle:null,fileName:null});
 expect(noMetadata).toMatchObject({textTitle:'EPUB Reader',readerKind:'epub',source:{title:'EPUB Reader',resource:{kind:'epub',sha256:input.id}}});
 const lookedUp=ensureWebSaveContext({...webLookupContext(regular,7),form:'palabra',text:'Una palabra.'});
 expect(lookedUp).toMatchObject({textTitle:'Illustrated biography',readerKind:'epub',source:{title:'Illustrated biography',resource:{kind:'epub',sha256:input.id},location:{kind:'epub',portable:{chapterLabel:'Página-12',offset:7}}}});
 expect(ensureWebSaveContext({...webLookupContext(image),form:'palabra',text:'Una palabra.'})).toMatchObject({textTitle:'Illustrated biography',source:{title:'Illustrated biography',location:{kind:'page',page:12}}});
});


describe('secure source intent IDs over LAN HTTP',()=>{
 const note={kind:'note' as const,id:'123',cloudOnly:false,source:undefined};
 const context={form:'fixture',text:'A private fixture sentence.',textTitle:'Fixture note'};
 const setup=()=>{
  const values=new Map<string,string>();
  const storage={get length(){return values.size;},key(i:number){return [...values.keys()][i]??null;},getItem(k:string){return values.get(k)??null;},setItem(k:string,v:string){values.set(k,v);},removeItem(k:string){values.delete(k);}};
  const location={href:'http://192.168.1.70:3000/en/es/saved-words'};
  const replaceState=vi.fn();
  vi.stubGlobal('localStorage',storage);
  vi.stubGlobal('window',{localStorage:storage,location,history:{replaceState}});
  return {values,location,replaceState};
 };
 it('generates RFC4122 v4 from getRandomValues when randomUUID is absent; preserves opaque owner-bound one-time note route',()=>{
  const {values,location,replaceState}=setup();
  const getRandomValues=vi.fn((bytes:Uint8Array)=>bytes.fill(255));
  vi.stubGlobal('crypto',{getRandomValues});
  try{
   const path=prepareInternalSourcePath(note,context,'owner','en','es')!;
   const url=new URL(path,location.href),token=url.searchParams.get('sourceIntent')!;
   expect(token).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
   expect(getRandomValues).toHaveBeenCalledTimes(1);
   expect(url.pathname).toBe('/en/es/reader');
   expect(url.searchParams.get('noteId')).toBe('123');
   expect(path).not.toContain(encodeURIComponent(context.text));
   expect(values.size).toBe(1);
   location.href=url.href;
   expect(consumeSourceIntent(token,'wrong-owner','note')).toBeNull();
   expect(consumeSourceIntent(token,'owner','note')).toMatchObject({kind:'note',id:'123',context});
   expect(replaceState).toHaveBeenCalledTimes(1);
   expect(values.size).toBe(0);
   expect(consumeSourceIntent(token,'owner','note')).toBeNull();
  }finally{vi.unstubAllGlobals();}
 });
 it('prefers native randomUUID and preserves expiry',()=>{
  const {values,location}=setup(),uuid='13579bdf-1234-4abc-8def-0123456789ab';
  const native=vi.fn(()=>uuid),fallback=vi.fn();
  vi.stubGlobal('crypto',{randomUUID:native,getRandomValues:fallback});
  try{
   const path=prepareInternalSourcePath(note,context,'owner','en','es')!;
   expect(native).toHaveBeenCalledTimes(1);
   expect(fallback).not.toHaveBeenCalled();
   expect(path).toContain(uuid);
   const key='lp:saved-source-intent:'+uuid;
   values.set(key,JSON.stringify({...JSON.parse(values.get(key)!),expires:Date.now()-1}));
   location.href=new URL(path,location.href).href;
   expect(consumeSourceIntent(uuid,'owner','note')).toBeNull();
  }finally{vi.unstubAllGlobals();}
 });
 it('secure random fallback also captures stable device/local aliases and digest',()=>{
  const {values}=setup();let counter=0;
  vi.stubGlobal('crypto',{getRandomValues:(bytes:Uint8Array)=>bytes.fill(++counter)});
  try{
   const input={kind:'epub' as const,title:'Fixture book',id:'local-fixture',owner:'owner',ownedOnShelf:false};
   const local=webFileContext(input).source!;
   expect(local.resource).toMatchObject({kind:'epub',localId:'02020202-0202-4202-8202-020202020202',deviceScope:'01010101-0101-4101-8101-010101010101'});
   expect(webFileContext(input).source).toEqual(local);
   expect(webFileContext({...input,sha256:'a'.repeat(64)}).source?.resource).toMatchObject({kind:'epub',sha256:'a'.repeat(64)});
   expect(values.size).toBe(2);
  }finally{vi.unstubAllGlobals();}
 });
 it('fails closed if secure randomness is absent or both secure APIs throw',()=>{
  const {values}=setup();
  try{
   vi.stubGlobal('crypto',{});
   expect(prepareInternalSourcePath(note,context,'owner','en','es')).toBeNull();
   vi.stubGlobal('crypto',{randomUUID(){throw new Error('unavailable');},getRandomValues(){throw new Error('unavailable');}});
   expect(prepareInternalSourcePath(note,context,'owner','en','es')).toBeNull();
   vi.stubGlobal('crypto',undefined);
   expect(prepareInternalSourcePath(note,context,'owner','en','es')).toBeNull();
   expect(values.size).toBe(0);
  }finally{vi.unstubAllGlobals();}
 });
});

it('roundtrips an image digest through web saved context and resolves the exact remote image regardless of same-title alternatives',async()=>{
 const digest='c'.repeat(64),other='d'.repeat(64);
 const context=JSON.parse(JSON.stringify({text:'Los códices mayas.',form:'códices',...webFileContext({kind:'image',title:'Same title',id:'local-image',sha256:digest,ownedOnShelf:true,owner:'owner',location:{kind:'image'}})}));
 expect(context.source.resource).toMatchObject({kind:'image',sha256:digest});
 inventory.items=[{kind:'image',mime:'image/png',l2:'es',title:'Same title',sha256:other}];
 expect(await resolveWebInternal(context,'es','owner')).toBeNull();
 inventory.items.push({kind:'image',mime:'image/png',l2:'es',title:'Renamed',sha256:digest});
 expect(await resolveWebInternal(context,'es','owner')).toMatchObject({kind:'image',cloudOnly:true,sha256:digest});
 inventory.items=[];
});
