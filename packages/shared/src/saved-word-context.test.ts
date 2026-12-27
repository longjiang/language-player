import { describe, expect, it } from 'vitest';
import { resolveSavedWordSource } from './saved-word-context';
import type { SavedWordContext } from './types';

const base: SavedWordContext = { form: 'pépita', text: 'Ce genre de pépita, ça part très vite.' };

describe('resolveSavedWordSource (SPEC-066 §Card front)', () => {
  // Regression: the Chrome extension saves a Netflix word with a video title
  // and NO youtube_id (extractYoutubeId returns undefined for netflix.com).
  // Web rendered `Netflix · <date>`; mobile required BOTH fields and dropped
  // the title, showing only the date. Attribution must not depend on the id.
  it('attributes a video title even without a youtube_id', () => {
    expect(resolveSavedWordSource({ ...base, videoTitle: 'Netflix' })).toEqual({
      kind: 'video',
      title: 'Netflix',
      replayable: false,
    });
  });

  it('attributes and allows replay when a video title carries a youtube_id', () => {
    expect(
      resolveSavedWordSource({ ...base, videoTitle: 'Extr@ French', youtube_id: 'abc123DEF45' }),
    ).toEqual({ kind: 'video', title: 'Extr@ French', replayable: true });
  });

  it('falls back to the text title when no video title is stored', () => {
    expect(resolveSavedWordSource({ ...base, textTitle: 'Le Petit Prince' })).toEqual({
      kind: 'text',
      title: 'Le Petit Prince',
      replayable: false,
    });
  });

  // The video title wins over the text title, and replayability is driven by
  // youtube_id alone — a video id with no titles still shows the date + play.
  it('prefers the video title over the text title', () => {
    expect(
      resolveSavedWordSource({ ...base, videoTitle: 'A video', textTitle: 'A book' }),
    ).toMatchObject({ kind: 'video', title: 'A video' });
  });

  it('is replayable with a youtube_id but no title', () => {
    expect(resolveSavedWordSource({ ...base, youtube_id: 'abc123DEF45' })).toEqual({
      kind: 'none',
      replayable: true,
    });
  });

  it('renders the date only when the context carries no title', () => {
    expect(resolveSavedWordSource(base)).toEqual({ kind: 'none', replayable: false });
    expect(resolveSavedWordSource(undefined)).toEqual({ kind: 'none', replayable: false });
    expect(resolveSavedWordSource(null)).toEqual({ kind: 'none', replayable: false });
  });

  it('treats whitespace-only titles as absent', () => {
    expect(resolveSavedWordSource({ ...base, videoTitle: '   ', textTitle: 'A book' })).toEqual({
      kind: 'text',
      title: 'A book',
      replayable: false,
    });
  });
});

import {
  canonicalSavedSourceUrl, createSavedWordSource, validateSavedWordSource,
  describeSavedWordSource, findLegacySavedSource, savedOccurrenceIdentity,
  buildPlaybackVideoFromContext, detectSavedSourceProvider, formatSavedSourceDate, formatSavedSourceEpisode,
} from './saved-word-context';
import type { SavedSourceV1 } from './types';

const v1 = (resource: SavedSourceV1['resource'], location?: SavedSourceV1['location']): SavedSourceV1 => ({
  version: 1, title: 'Example', capturedVia: 'web', resource, ...(location ? {location} : {}),
});
const withSource = (source: SavedSourceV1): SavedWordContext => ({...base, source});

describe('SPEC-153 canonical source and presentation', () => {
  it('strips secrets, tracking, private search and fragments, preserves safe identifiers', () => {
    expect(canonicalSavedSourceUrl('https://EXAMPLE.com/article?token=abc&utm_source=x&search=privacy&id=212&page=2#hello'))
      .toBe('https://example.com/article?id=212&page=2');
    expect(canonicalSavedSourceUrl('https://user:secret@example.com/')).toBeNull();
    expect(canonicalSavedSourceUrl('javascript:alert(1)')).toBeNull();
    expect(canonicalSavedSourceUrl('http://192.168.1.1/path')).toBeNull();
    expect(canonicalSavedSourceUrl('http://localhost:3000/path')).toBeNull();
    expect(canonicalSavedSourceUrl('https://example.com/auth/session')).toBeNull();
  });
  it('uses exact host boundaries and known media paths', () => {
    expect(detectSavedSourceProvider('https://www.netflix.com/watch/123')).toBe('netflix');
    expect(detectSavedSourceProvider('https://netflix.com.evil.example/watch/123')).toBeUndefined();
    expect(canonicalSavedSourceUrl('https://netflix.com.evil.example/watch/123','netflix')).toBeNull();
    expect(canonicalSavedSourceUrl('https://www.netflix.com/browse','netflix')).toBeNull();
    expect(detectSavedSourceProvider('https://www.primevideo.com/detail/ABC123')).toBe('prime-video');
    expect(detectSavedSourceProvider('https://www.disneyplus.com/play/abc123')).toBe('disney-plus');
  });
  it('does not copy generated response metadata or show individual provenance', () => {
    const value = { ...v1({kind:'other',category:'generated',url:'https://example.com/conversation'}), response:'whole private response',location:{kind:'cue',startMs:50}};
    const validated = validateSavedWordSource(value);
    expect(validated?.resource).toEqual({kind:'other',category:'generated'});
    expect(validated?.location).toBeUndefined();
    expect((validated as any)?.response).toBeUndefined();
    expect(describeSavedWordSource({...base,source:validated!})).toMatchObject({kind:'text',iconKey:'Type',showAttribution:false});
    expect(describeSavedWordSource({...base,textTitle:'Unknown title'})).toMatchObject({kind:'text',showAttribution:false});
  });
  it('preserves known resource identity and validated cue; invalid or future source does not navigate', () => {
    const ctx=withSource(v1({kind:'youtube',videoId:'abc123DEF45'},{kind:'cue',startMs:42500}));
    expect(describeSavedWordSource(ctx)).toMatchObject({kind:'youtube',replayable:true,iconKey:'Play'});
    expect(buildPlaybackVideoFromContext(ctx)?.subs_l2[0]?.starttime).toBe(42.5);
    expect(describeSavedWordSource({...ctx,source:{...ctx.source!,version:9} as any})).toMatchObject({kind:'text',showAttribution:false});
    expect(buildPlaybackVideoFromContext({...ctx,source:{...ctx.source!,version:9} as any})).toBeNull();
  });
  it('distinguishes resources but normalizes within a known resource', () => {
    const a=withSource(v1({kind:'epub',sha256:'a'.repeat(64)}));
    const b=withSource(v1({kind:'epub',sha256:'b'.repeat(64)}));
    expect(savedOccurrenceIdentity(a.form,a)).not.toBe(savedOccurrenceIdentity(b.form,b));
    expect(savedOccurrenceIdentity(a.form,a)).toBe(savedOccurrenceIdentity(a.form,{...a,text:'  '+a.text+' '}));
    expect(savedOccurrenceIdentity(base.form,base)).toBeNull();
    expect(savedOccurrenceIdentity(base.form,withSource(v1({kind:'other',category:'corpus'})))).not.toBe(
      savedOccurrenceIdentity(base.form,withSource(v1({kind:'other',category:'generated'}))));
  });
  it('resolves only exact unique legacy titles after deduplicating local/cloud hash', () => {
    const ctx:SavedWordContext={...base,readerKind:'epub',textTitle:'Example.epub — Page 3'};
    const a={kind:'epub' as const,id:'a',fileName:'example.epub',sha256:'a'.repeat(64)};
    const b={...a,id:'b'};
    expect(describeSavedWordSource(ctx)).toMatchObject({title:'Example.epub',pageHint:3});
    expect(findLegacySavedSource(ctx,[a,b])).toMatchObject({pageHint:3,candidate:{sha256:a.sha256}});
    expect(findLegacySavedSource(ctx,[a,{...b,sha256:'b'.repeat(64)}])).toBeNull();
    expect(findLegacySavedSource({...ctx,textTitle:'Approximate'},[a])).toBeNull();
    expect(findLegacySavedSource({...ctx,videoTitle:'Netflix'},[a])).toBeNull();
    expect(createSavedWordSource(v1({kind:'epub',sha256:'not a hash'}))).toBeUndefined();
  });
});


it('preserves distinct future opaque sources and only unique title-only legacy matches',()=>{
  const a={kind:'note' as const,id:'a',title:'Travel notes'};
  const b={kind:'pdf' as const,id:'b',title:'Travel notes'};
  expect(findLegacySavedSource({...base,textTitle:'Travel notes'},[a])).toMatchObject({candidate:a});
  expect(findLegacySavedSource({...base,textTitle:'Travel notes'},[a,b])).toBeNull();
  expect(findLegacySavedSource({...base,textTitle:'Travel notes',source:v1({kind:'other',category:'generated'})},[a])).toBeNull();
  const future={...base,source:{version:2,foo:'a',nested:{z:2,a:1}} as any};
  expect(savedOccurrenceIdentity(base.form,future)).toBe(savedOccurrenceIdentity(base.form,{...future,source:{nested:{a:1,z:2},foo:'a',version:2} as any}));
  expect(savedOccurrenceIdentity(base.form,future)).not.toBe(savedOccurrenceIdentity(base.form,{...future,source:{version:2,foo:'b'} as any}));
});


it('formats the actual saved local calendar date as ISO YYYY-MM-DD',()=>{
  expect(formatSavedSourceDate(new Date(2026,11,25,23,50).getTime())).toBe('2026-12-25');
  expect(formatSavedSourceDate(undefined)).toBe('');
  expect(formatSavedSourceDate(NaN)).toBe('');
});
it('keeps a verified external URL identity stable with optional media metadata',()=>{
  const a=withSource(v1({kind:'external-video',provider:'netflix',url:'https://www.netflix.com/watch/123',mediaId:'123'},{kind:'cue',startMs:1000}));
  const b=withSource(v1({kind:'external-video',provider:'netflix',url:'https://www.netflix.com/watch/123'},{kind:'cue',startMs:1000}));
  expect(savedOccurrenceIdentity(a.form,a)).toBe(savedOccurrenceIdentity(b.form,b));
  expect(validateSavedWordSource(v1({kind:'external-video',provider:'netflix',url:'https://www.netflix.com/watch/123',mediaId:'999'}))?.resource).toEqual({kind:'external-video',provider:'netflix',url:'https://www.netflix.com/watch/123'});
});


it('preserves valid Netflix episode metadata without using it for identity or inventing a season',()=>{
  const s=v1({kind:'external-video',provider:'netflix',url:'https://www.netflix.com/watch/123',seasonNumber:1,episodeNumber:4},{kind:'cue',startMs:2000});
  const validated=validateSavedWordSource(s);
  expect(formatSavedSourceEpisode(validated)).toBe('S01 E04');
  expect(formatSavedSourceEpisode(validateSavedWordSource(v1({kind:'external-video',provider:'netflix',url:'https://www.netflix.com/watch/123',episodeNumber:4})))).toBe('E04');
  expect(formatSavedSourceEpisode(validateSavedWordSource(v1({kind:'external-video',provider:'netflix',url:'https://www.netflix.com/watch/123',seasonNumber:-1,episodeNumber:1.2})))).toBe('');
  expect(savedOccurrenceIdentity(base.form,withSource(s))).toBe(savedOccurrenceIdentity(base.form,withSource(v1({kind:'external-video',provider:'netflix',url:'https://www.netflix.com/watch/123'},{kind:'cue',startMs:2000}))));
});

import { splitSavedContextEmphasis } from './saved-word-context';
describe('passive saved context emphasis', () => {
  it('matches exact surface case-insensitively and preserves the complete sentence', () => {
    const text='Empezaba bailar cuando ella empezaba.';
    const parts=splitSavedContextEmphasis(text,'empezaba');
    expect(parts.map(p=>p.text).join('')).toBe(text);
    expect(parts.filter(p=>p.emphasis).map(p=>p.text)).toEqual(['Empezaba','empezaba']);
  });
  it('only matches whole saved word, and treats punctuation literally', () => {
    expect(splitSavedContextEmphasis('Una casa, casas y casa.','casa').filter(p=>p.emphasis).map(p=>p.text)).toEqual(['casa','casa']);
    expect(splitSavedContextEmphasis('C++ and C.','C++').filter(p=>p.emphasis).map(p=>p.text)).toEqual(['C++']);
    expect(splitSavedContextEmphasis('Text','not present')).toEqual([{text:'Text',emphasis:false}]);
  });
  it('matches exact saved phrases and contiguous CJK text without an NLP tokenizer', () => {
    expect(splitSavedContextEmphasis('Voy a casa de nuevo.','a casa').filter(p=>p.emphasis).map(p=>p.text)).toEqual(['a casa']);
    expect(splitSavedContextEmphasis('今天我学习中文。','学习').filter(p=>p.emphasis).map(p=>p.text)).toEqual(['学习']);
    expect(splitSavedContextEmphasis('Texto','')).toEqual([{text:'Texto',emphasis:false}]);
  });
});


describe('legacy validated file suffix equivalence',()=>{
  const base={form:'palabra',text:'Una palabra.',readerKind:'pdf' as const};
  const pdf={kind:'pdf' as const,id:'pdf',title:'Ficción',fileName:'Título de prueba',sha256:'a'.repeat(64)};
  it('matches both extensionless historical filenames and extensionless saved labels with NFC normalization',()=>{
    expect(findLegacySavedSource({...base,textTitle:'Título de prueba.pdf — Page 20'},[pdf])?.candidate.id).toBe('pdf');
    expect(findLegacySavedSource({...base,textTitle:'Título de prueba'},[{...pdf,fileName:'Título de prueba.PDF'}])?.candidate.id).toBe('pdf');
  });
  it('refuses an ambiguity between exact and extension-equivalent different PDFs, but deduplicates identical digests',()=>{
    const exact={...pdf,id:'other',fileName:'Título de prueba.pdf',sha256:'b'.repeat(64)};
    expect(findLegacySavedSource({...base,textTitle:'Título de prueba.pdf'},[pdf,exact])).toBeNull();
    expect(findLegacySavedSource({...base,textTitle:'Título de prueba.pdf'},[pdf,{...exact,sha256:pdf.sha256}])).not.toBeNull();
  });
  it('does not conflate declared PDF/EPUB or different image formats',()=>{
    expect(findLegacySavedSource({...base,textTitle:'Título de prueba.pdf'},[{...pdf,kind:'epub'}])).toBeNull();
    const img={kind:'image' as const,id:'img',fileName:'Foto.jpg'};
    expect(findLegacySavedSource({form:'foto',text:'Foto',readerKind:'image',textTitle:'Foto'},[img])?.candidate.id).toBe('img');
    expect(findLegacySavedSource({form:'foto',text:'Foto',readerKind:'image',textTitle:'Foto.png'},[img])).toBeNull();
  });
});


import { reanchorSavedWordContext } from './saved-word-context';
it('retargets a verified nested form without changing the resource or sentence',()=>{
 const context={form:'conocemos',text:'Ya conocemos la historia.',source:{version:1 as const,capturedVia:'web' as const,title:'Book',resource:{kind:'epub' as const,sha256:'a'.repeat(64)},location:{kind:'epub' as const,portable:{formatVersion:1 as const,spineIndex:2,blockIndex:3,offset:40,chapterHref:'x.xhtml',chapterLabel:'Página-3',blockTextHash:'abcdef12'}}}};
 const next=reanchorSavedWordContext(context,'historia',{start:3,end:12},{start:16,end:24});
 expect(next).toMatchObject({form:'historia',text:context.text,source:{title:'Book',resource:context.source.resource,location:{kind:'epub',portable:{...context.source.location.portable,offset:53}}}});
 expect(reanchorSavedWordContext(context,'historia',{start:0,end:9},{start:16,end:24}).source).toEqual(context.source);
 const note={...context,source:{...context.source,resource:{kind:'note' as const,noteId:'19'},location:{kind:'note' as const,blockId:'2',offset:40}}};
 expect(reanchorSavedWordContext(note,'Ya',{start:3,end:12},{start:0,end:2}).source?.location).toEqual({kind:'note',blockId:'2',offset:37});
 const invalid={...note,source:{...note.source,location:{...note.source.location,offset:1}}};
 expect(reanchorSavedWordContext(invalid,'Ya',{start:3,end:12},{start:0,end:2}).source).toEqual(invalid.source);
 const page={...context,source:{...context.source,location:{kind:'page' as const,page:7}}};
 expect(reanchorSavedWordContext(page,'historia',{start:3,end:12},{start:16,end:24}).source).toEqual(page.source);
});


import { legacySavedSourceLabel } from './saved-word-context';
it('retains only an untyped legacy nonblank title as a display-only label',()=>{
 const ctx={form:'fixture',text:'A sentence.'};
 expect(legacySavedSourceLabel({...ctx,textTitle:'  Historical chapter-7  '})).toBe('  Historical chapter-7  ');
 expect(legacySavedSourceLabel({...ctx,textTitle:'   '})).toBeNull();
 expect(legacySavedSourceLabel(ctx)).toBeNull();
 expect(legacySavedSourceLabel({...ctx,textTitle:'Book.pdf'})).toBeNull();
 expect(legacySavedSourceLabel({...ctx,textTitle:'Chapter',readerKind:'epub'})).toBeNull();
 expect(legacySavedSourceLabel({...ctx,textTitle:'AI label',source:{version:1,capturedVia:'web',title:'AI generated',resource:{kind:'other',category:'generated'}}})).toBeNull();
 expect(legacySavedSourceLabel({...ctx,textTitle:'Future',source:{version:9} as any})).toBeNull();
 expect(describeSavedWordSource({...ctx,textTitle:'Historical chapter-7'})).toMatchObject({kind:'text',showAttribution:false});
});

import { clipSavedContextEmphasis, savedContextDisplayForm } from './saved-word-context';
it('selects stored occurrence form before stale context form and recovers only unique exact stored forms',()=>{
  expect(savedContextDisplayForm('Se sacudió.','sacudió','sacudida',['sacudir','sacudió'])).toBe('sacudió');
  expect(savedContextDisplayForm('Se sacudió.','sacudir','sacudida',['sacudir','sacudió','sacudida'])).toBe('sacudió');
  expect(savedContextDisplayForm('Se sacudió, luego otra sacudida.',null,'sacudir',['sacudió','sacudida'])).toBe('');
  expect(savedContextDisplayForm('Se sacudieron.',null,'sacudió',['sacudió'])).toBe('');
});
it('does not turn an incomplete literal match into a bold substring in the collapsed preview',()=>{
  const runs=splitSavedContextEmphasis('Se sacudió.','sacudió');
  expect(clipSavedContextEmphasis(runs,6)).toEqual([{text:'Se',emphasis:false}]);
  expect(clipSavedContextEmphasis(runs,10)).toEqual([{text:'Se ',emphasis:false},{text:'sacudió',emphasis:true}]);
});
