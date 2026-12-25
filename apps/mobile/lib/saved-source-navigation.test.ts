import { test } from 'vitest';
import assert from 'node:assert/strict';
import { bookSource, makeMobileSource, makeMobileVideoSource, makeMobileSnippet, enqueueSavedContextDetail, getSavedContextDetail, enqueueSavedSourceIntent, peekSavedSourceIntent, finishSavedSourceIntent, resolveMobileDestination, findSavedQuote } from './saved-source-navigation';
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
