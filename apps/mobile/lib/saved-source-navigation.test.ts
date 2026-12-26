import { reanchorSavedWordContext } from '@langplayer/shared';
import { hashBlockText } from '@langplayer/utils';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { bookSource, mobileEpubCapture, anchorMobileReaderContext, makeMobileSource, makeMobileVideoSource, makeMobileSnippet, enqueueSavedContextDetail, getSavedContextDetail, enqueueSavedSourceIntent, peekSavedSourceIntent, finishSavedSourceIntent, resolveMobileDestination, findSavedQuote } from './saved-source-navigation';
import { mergeMobileOccurrences } from './saved-source-occurrences';
const digest='a'.repeat(64);
const ctx={form:'hola',text:'Hola amiga'};
test('legacy title-only resource requires unique identity; local copy of same digest wins',()=>{
  const legacy={...ctx,textTitle:'My book'};
  const local={kind:'epub' as const,id:'local',fileName:'book.epub',title:'My book',sha256:digest,localId:'owned-id',deviceScope:'scope'};
  assert.equal(resolveMobileDestination(legacy,[local,{...local,id:'cloud',cloud:true}])?.id,'local');
  assert.equal(resolveMobileDestination(legacy,[local,{...local,id:'cloud',cloud:true,bookTitle:'Actual title'}])?.displayTitle,'Actual title');
  assert.equal(resolveMobileDestination(legacy,[local,{kind:'note',id:'3',title:'My book'}]),null);
});
test('strong local source only opens on matching local handle and installation',()=>{
 const source=bookSource('epub','Book',undefined,'book.epub',undefined,{deviceScope:'scope1',localId:'id1'});
 assert.ok(source);
 const contextual={...ctx,source};
 const candidate={kind:'epub' as const,id:'local',deviceScope:'scope1',localId:'id1',sha256:digest};
 assert.equal(resolveMobileDestination(contextual,[candidate])?.sha256,digest);
 assert.equal(resolveMobileDestination(contextual,[{...candidate,deviceScope:'scope2'}]),null);
 assert.equal(resolveMobileDestination(contextual,[{...candidate,cloud:true}]),null);
});
test('private route intent cannot be read across account, language or reader',()=>{
 const token=enqueueSavedSourceIntent('owner','es',ctx,{kind:'note',id:'12'});
 assert.ok(peekSavedSourceIntent(token,'owner','es',['note']));
 assert.equal(peekSavedSourceIntent(token,'another','es',['note']),null);
 assert.equal(peekSavedSourceIntent(token,'owner','fr',['note']),null);
 assert.equal(peekSavedSourceIntent(token,'owner','es',['image']),null);
 finishSavedSourceIntent(token);
 assert.equal(peekSavedSourceIntent(token,'owner','es',['note']),null);
});
test('quote verifies matching text and prefers verified hint',()=>{
 const blocks=[{kind:'text',text:'Hola   amiga'},{kind:'text',text:'Hola amiga'}] as any;
 assert.equal(findSavedQuote(blocks,'Hola amiga',1)?.blockIndex,1);
 assert.deepEqual(findSavedQuote(blocks,'Hola amiga',0),{blockIndex:0,start:0,end:12});
 assert.equal(findSavedQuote(blocks,'otra'),null);
});
test('local merge keeps rich occurrences in distinct books and conservative legacy records',()=>{
 const a={...ctx,source:bookSource('epub','A',digest)};
 const b={...ctx,source:bookSource('epub','B','b'.repeat(64))};
 const list=mergeMobileOccurrences(undefined,a,1,undefined,b,2);
 assert.equal(list?.length,2);
 assert.equal(mergeMobileOccurrences(list,undefined,0,undefined,a,3)?.length,2);
 assert.equal(mergeMobileOccurrences(list,undefined,0,undefined,ctx,4)?.length,3);
});

test('verified local digest works before upload only for registered account; cloud row authorizes later cross-device access',()=>{
 const source=bookSource('epub','Book',digest,'book.epub',undefined,{deviceScope:'scope',localId:'owned'});
 assert.ok(source&&'sha256' in source.resource);
 const contextual={...ctx,source};
 const foreign={kind:'epub' as const,id:'foreign',sha256:digest};
 const owned={...foreign,id:'owned',localId:'owned',deviceScope:'scope'};
 const cloud={...foreign,id:digest,cloud:true};
 assert.equal(resolveMobileDestination(contextual,[foreign]),null);
 assert.equal(resolveMobileDestination(contextual,[owned])?.id,'owned');
 assert.equal(resolveMobileDestination(contextual,[cloud])?.cloud,true);
 assert.equal(resolveMobileDestination(contextual,[foreign,cloud])?.id,'foreign');
 assert.equal(resolveMobileDestination(contextual,[{...cloud,sha256:'b'.repeat(64)}]),null);
});

test('detail route preserves exact PDF context and refuses a different user, language or entry',()=>{
 const source=bookSource('pdf','Book',digest,'book.pdf',{kind:'page',page:37});
 const context={...ctx,source};
 const token=enqueueSavedContextDetail('owner','es','entry',context);
 assert.equal(token.includes(ctx.text),false);
 assert.deepEqual(getSavedContextDetail(token,'owner','es','entry'),context);
 assert.equal(getSavedContextDetail(token,'other','es','entry'),undefined);
 assert.equal(getSavedContextDetail(token,'owner','fr','entry'),undefined);
 assert.equal(getSavedContextDetail(token,'owner','es','other'),undefined);
 const merged=mergeMobileOccurrences(undefined,undefined,1,undefined,context,2);
 assert.equal(merged?.[0]?.context.source?.location?.kind,'page');
});
test('mobile capture constructors preserve page, portable chapter, note, image, web and cue without sensitive URL info',()=>{
 const pdf=bookSource('pdf','Book',digest,'book.pdf',{kind:'page',page:37});
 assert.deepEqual(pdf?.location,{kind:'page',page:37});
 const portable={formatVersion:1 as const,spineIndex:2,blockIndex:4,offset:0,chapterHref:'chapter3.xhtml',chapterLabel:'Three',blockTextHash:'abcd1234'};
 assert.deepEqual(bookSource('epub','Book',digest,'book.epub',{kind:'epub',portable})?.location,{kind:'epub',portable});
 assert.deepEqual(bookSource('image','Picture',digest,'image.png',{kind:'image'})?.location,{kind:'image'});
 assert.deepEqual(makeMobileSource('Note',{kind:'note',noteId:'14'})?.resource,{kind:'note',noteId:'14'});
 assert.deepEqual(makeMobileSource('Web',{kind:'web',url:'https://example.com/article?session=private&id=123'})?.resource,{kind:'web',url:'https://example.com/article?id=123'});
 assert.deepEqual(makeMobileVideoSource('abcdefghijk','Video',12.5)?.location,{kind:'cue',startMs:12500});
 assert.deepEqual(makeMobileSnippet('generated')?.resource,{kind:'other',category:'generated'});
});

test('EPUB filename and book title cannot be replaced by a chapter label, including a metadata-free fallback',()=>{
 const portable={formatVersion:1 as const,spineIndex:3,blockIndex:8,offset:0,chapterHref:'page-8.xhtml',chapterLabel:'Página-8',blockTextHash:'abcd1234'};
 const active={fileName:'Little Book.epub',title:'Little Book',fallbackTitle:'EPUB reader'};
 const full=mobileEpubCapture({fileName:active.fileName,bookTitle:'Actual Book',bookId:digest},active,undefined,{kind:'epub',portable});
 assert.equal(full.textTitle,'Little Book.epub');
 assert.equal(full.source?.title,'Actual Book');
 assert.deepEqual(full.source?.location,{kind:'epub',portable});
 const fallback=mobileEpubCapture(undefined,active,{localId:'local-id',deviceScope:'device'});
 assert.equal(fallback.textTitle,'Little Book.epub');
 assert.equal(fallback.source?.title,'Little Book');
 assert.deepEqual(fallback.source?.resource,{kind:'epub',fileName:'Little Book.epub',localId:'local-id',deviceScope:'device'});
 assert.equal(mobileEpubCapture(undefined,active).textTitle,'Little Book.epub');
 const fixed=bookSource('epub','Actual Book',digest,'Little Book.epub',{kind:'page',page:8});
 assert.equal(fixed?.title,'Actual Book');
 assert.deepEqual(fixed?.location,{kind:'page',page:8});
 assert.equal(makeMobileSource('x'.repeat(400),{kind:'note',noteId:'4'})?.title.length,300);
});

test('exact complete EPUB block and sentence ranges promote block-start locator to tapped form, never guess',()=>{
 const text='First. Hola amiga.';
 const portable={formatVersion:1 as const,spineIndex:1,blockIndex:2,offset:0,chapterHref:'page.xhtml',chapterLabel:'Página-8',blockTextHash:hashBlockText(text)};
 const context=mobileEpubCapture({fileName:'Book.epub',bookId:digest},{fallbackTitle:'EPUB reader'},undefined,{kind:'epub',portable});
 const anchored=anchorMobileReaderContext(context,text,text,'amiga','Hola amiga.',{start:12,end:17});
 assert.deepEqual(anchored.anchorRange,{start:5,end:10});
 assert.equal(anchored.ctx?.source?.location?.kind==='epub'&&anchored.ctx.source.location.portable.offset,12);
 for(const broken of [anchorMobileReaderContext(context,text+'!',text,'amiga','Hola amiga.',{start:12,end:17}),anchorMobileReaderContext(context,text,text,'amiga','Hola amiga.',{start:11,end:16}),anchorMobileReaderContext(context,text,text,'amiga','unrelated',{start:12,end:17})]){
  assert.equal(broken.anchorRange,undefined);assert.equal(broken.ctx,context);
 }
});

test('nested Context tab uses exact new form and keeps all reader sources; verified EPUB anchor gets exact offset delta',()=>{
 const text='First. Hola amiga.';const sentence='Hola amiga.';
 const portable={formatVersion:1 as const,spineIndex:1,blockIndex:2,offset:0,chapterHref:'page.xhtml',chapterLabel:'Página-8',blockTextHash:hashBlockText(text)};
 const reader=mobileEpubCapture({fileName:'Book.epub',bookId:digest},{fallbackTitle:'EPUB reader'},undefined,{kind:'epub',portable});
 const initial=anchorMobileReaderContext(reader,text,text,'amiga',sentence,{start:12,end:17});
 const original={...initial.ctx,form:'amiga',text:sentence};
 const next=reanchorSavedWordContext(original,'Hola',initial.anchorRange,{start:0,end:4});
 assert.equal(next.form,'Hola');assert.equal(next.text,sentence);assert.equal(next.textTitle,'Book.epub');
 assert.equal(next.source?.location?.kind==='epub'&&next.source.location.portable.offset,7);
 assert.deepEqual(next.source?.resource,original.source?.resource);
 for(const source of [bookSource('pdf','PDF',digest,'Book.pdf',{kind:'page',page:19}),bookSource('epub','Illustrated',digest,'Book.epub',{kind:'page',page:5}),bookSource('image','Image',digest,'Image.png',{kind:'image'}),makeMobileSource('Note',{kind:'note',noteId:'15'}),makeMobileSource('Web',{kind:'web',url:'https://example.com/example'}),makeMobileVideoSource('abcdefghijk','Video',10),makeMobileSnippet('generated')]){
  const context={form:'amiga',text:sentence,source};
  const nested=reanchorSavedWordContext(context,'Hola',{start:5,end:10},{start:0,end:4});
  assert.equal(nested.form,'Hola');assert.equal(nested.text,sentence);assert.deepEqual(nested.source,source);
 }
});

test('saved Image Reader context carries the real immutable digest through serialization and resolves on a second device despite an identical title',()=>{
 const form='códices', text='Los códices mayas.';
 const source=bookSource('image','Same title',digest,'same.png',{kind:'image'});
 const original={form,text,readerKind:'image' as const,textTitle:'Same title',source};
 assert.deepEqual(original.source?.resource,{kind:'image',sha256:digest,fileName:'same.png'});
 // Simulate the JSON boundary and native context merge on another device.
 const synced=JSON.parse(JSON.stringify({context:original,timestamp:1000,form}));
 const merged=mergeMobileOccurrences(undefined,undefined,0,[synced],undefined,0);
 const restored=merged?.[0]?.context;
 assert.deepEqual(restored?.source?.resource,original.source?.resource);
 assert.ok(restored);
 const wrong={kind:'image' as const,id:'other',title:'Same title',sha256:'b'.repeat(64),cloud:true};
 const exact={...wrong,id:digest,sha256:digest,title:'Renamed on the shelf'};
 assert.equal(resolveMobileDestination(restored,[wrong]),null);
 assert.deepEqual(resolveMobileDestination(restored,[wrong,exact])?.sha256,digest);
 assert.equal(resolveMobileDestination(restored,[wrong,exact])?.cloud,true);
});
