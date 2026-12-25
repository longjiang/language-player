import { describe, expect, it, beforeAll, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { SavedWordContext } from '@langplayer/shared';
import { describeSavedWordSource, savedOccurrenceIdentity } from '@langplayer/shared';
import { captureExtensionContext, extensionSourceDestination, sourceTimeLabel, extensionMediaId } from '../src/saved-source';
import { SavedContextCard } from '../src/components/SavedContextCard';

beforeAll(() => {
  vi.stubGlobal('chrome', {
    runtime: { getURL: (path: string) => 'chrome-extension://example/' + path },
    i18n: { getMessage: (key: string) => key },
  });
});
const base = { form: 'hola', text: 'Hola hola.', pageTitle: 'Example' };
const dest = (ctx: SavedWordContext) => extensionSourceDestination(ctx, 'en', 'es', 'cedict-example', 123456);
describe('SPEC-153 extension capture', () => {
  it('canonicalizes page URLs, retaining only a safe public fragment and identifier', () => {
    const ctx = captureExtensionContext({ ...base, pageUrl: 'https://example.com/story?id=123&session=private&utm_campaign=bad#chapter-one' });
    expect(ctx.source?.resource).toEqual({ kind: 'web', url: 'https://example.com/story?id=123' });
    expect(ctx.source?.location).toEqual({ kind: 'web', fragment: 'chapter-one' });
    expect(dest(ctx)?.url).toBe('https://example.com/story?id=123#chapter-one');
    expect(JSON.stringify(ctx)).not.toContain('private');
  });
  it('retains verified Netflix URL, media id and subtitle cue', () => {
    const ctx = captureExtensionContext({ ...base, pageUrl: 'https://www.netflix.com/watch/123456?trackId=abc&token=PRIVATE', videoContext: true, cueStartTime: 30.125, cueEndTime: 34.25 });
    expect(ctx.source?.resource).toEqual({kind: 'external-video', provider: 'netflix', url: 'https://www.netflix.com/watch/123456', mediaId: '123456'});
    expect(ctx.source?.location).toEqual({kind:'cue',startMs:30125,endMs:34250});
    expect(sourceTimeLabel(ctx)).toBe('0:30');
    expect(dest(ctx)).toMatchObject({ url: 'https://www.netflix.com/watch/123456', cueMs: 30125 });
    expect(JSON.stringify(ctx)).not.toContain('PRIVATE');
  });
  it('supports actual Prime and Disney URL paths without guessed provider', () => {
    const prime = captureExtensionContext({ ...base, pageUrl: 'https://www.primevideo.com/detail/ABC123/ref= tracking', videoContext: true, cueStartTime: 5 });
    expect(prime.source?.resource).toMatchObject({ kind: 'external-video', provider: 'prime-video', mediaId: 'ABC123' });
    const disney = captureExtensionContext({ ...base, pageUrl: 'https://www.disneyplus.com/play/abc123', videoContext: true, cueStartTime: 0 });
    expect(disney.source?.resource).toMatchObject({kind:'external-video',provider:'disney-plus',mediaId:'abc123'});
    expect(extensionMediaId('https://netflix.com.example.org/watch/123','netflix')).toBeUndefined();
    expect(dest(disney)?.cueMs).toBe(0);
  });
  it('rejects provider spoof, browsing/no media URLs, and malformed YouTube IDs', () => {
    for (const pageUrl of ['https://netflix.com.evil.example/watch/123','https://www.netflix.com/browse','https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ','https://youtube.com/watch?v=bad']) {
      const ctx = captureExtensionContext({ ...base, pageUrl, videoContext: true, videoTitle: 'Known video', cueStartTime: 1 });
      expect(ctx.source).toBeUndefined();
      expect(ctx.youtube_id).toBeUndefined();
      expect(describeSavedWordSource(ctx).showAttribution).toBe(true);
      expect(dest(ctx)).toBeNull();
    }
  });
  it('preserves in-app YouTube with a stable ID and valid seconds, including legacy', () => {
    const ctx = captureExtensionContext({ ...base, pageUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&token=PRIVATE', videoContext: true, cueStartTime: 3.25 });
    expect(ctx.source?.resource).toEqual({kind:'youtube', videoId:'dQw4w9WgXcQ'});
    expect(ctx.youtube_id).toBe('dQw4w9WgXcQ');
    expect(dest(ctx)?.url).toBe('https://languageplayer.io/en/es/watch/dQw4w9WgXcQ?t=3.25');
    expect(dest({ form:'hola',text:'hello',youtube_id:'dQw4w9WgXcQ',starttime:4 })?.url).toBe('https://languageplayer.io/en/es/watch/dQw4w9WgXcQ?t=4');
  });
  it('never copies AI page/video title, URL, timestamp or full reply into generated context', () => {
    const ctx = captureExtensionContext({ ...base, generatedContext: true, videoContext: true, videoTitle:'Private', pageUrl:'https://example.com/private/session', cueStartTime:999 });
    expect(ctx).toEqual({ form:base.form, text:base.text, source:{version:1, title:'AI generated', capturedVia:'extension',resource:{kind:'other',category:'generated'}} });
    expect(dest(ctx)).toBeNull();
  });
  it('does not conflate source IDs on otherwise identical text', () => {
    const a = captureExtensionContext({ ...base, pageUrl:'https://example.com/a' });
    const b = captureExtensionContext({ ...base, pageUrl:'https://example.com/b' });
    expect(savedOccurrenceIdentity(a.form,a)).not.toEqual(savedOccurrenceIdentity(b.form,b));
  });
  it('keeps unsafe credentialed/local/unsupported URLs out of captured metadata', () => {
    for (const pageUrl of ['https://user:private@example.com/story','http://localhost:3000/','file:///private/reading.epub','javascript:alert(1)']) {
      const ctx = captureExtensionContext({ ...base, pageUrl });
      expect(ctx.source?.resource.kind).toBe('other');
      expect(dest(ctx)).toBeNull();
      expect(JSON.stringify(ctx)).not.toContain(pageUrl);
    }
  });
  it('internal reader resolver uses occurrence key only, never quote or local path', () => {
    const ctx: SavedWordContext = {form:'hola',text:'Private quote here',source:{version:1,title:'Personal book',capturedVia:'mobile',resource:{kind:'epub',sha256:'a'.repeat(64)}}};
    expect(dest(ctx)?.url).toBe('https://languageplayer.io/en/es/saved-source?wordId=cedict-example&timestamp=123456');
    expect(dest(ctx)?.url).not.toContain('Private');
  });
});
describe('SPEC-153 saved card presentation', () => {
  const render = (context: SavedWordContext) => renderToStaticMarkup(<SavedContextCard context={context} timestamp={123456} wordId="example" l1Code="en" l2Code="es" glyphLang="es"/>);
  it('hides snippet provenance and links but presents saved sentence', () => {
    for (const category of ['dictionary','grammar','textbook','corpus','generated','unknown'] as const) {
      const html = render({form:'Hola',text:'Hola amigo',source:{version:1,title:'HiddenTitle',capturedVia:'extension',resource:{kind:'other',category}}});
      expect(html).toContain('amigo');
      expect(html).not.toContain('HiddenTitle');
      expect(html).not.toContain('lpv-source-thumb');
      expect(html).not.toContain('lpv-source-title-link');
      expect(html).not.toContain('contextSentence');
      expect(html).not.toContain('href=');
    }
  });
  it('untyped historical label is document and title only; explicit and untitled snippets remain hidden',()=>{
    const ctx:SavedWordContext={form:'牛河',text:'牛河は考えた。',textTitle:'第28章 牛河'};
    const html=render(ctx);
    expect(html).toContain('第28章 牛河');
    expect(html).toContain('lpv-source-icon');
    expect(html).toContain('lpv-source-title');
    expect(html).not.toContain('lpv-source-detail');
    expect(html).not.toContain('lpv-source-thumb');
    expect(html).not.toContain('lpv-source-chevron');
    expect(html).not.toContain('sourceUnavailable');
    expect(html).not.toContain('href=');
    for(const hidden of [
      {...ctx,textTitle:'   '},
      {...ctx,textTitle:undefined},
      {...ctx,source:{version:1,title:'Hidden',capturedVia:'web',resource:{kind:'other',category:'unknown'}} as const},
    ])expect(render(hidden)).not.toContain('lpv-source-title-link');
  });
  it('verified Netflix provider gets inline circular mark, source link and no cue timestamp', () => {
    const html = render(captureExtensionContext({...base,pageUrl:'https://www.netflix.com/watch/123',videoContext:true,cueStartTime:42}));
    expect(html).toContain('src/platform-icons/netflix.svg');
    expect(html).not.toContain('lpv-source-thumb');
    expect(html).toContain('lpv-source-detail');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain('0:42');
  });
  it('shows already stored Netflix episode metadata without attempting capture',()=>{
    const html=render({form:'Hola',text:'Hola amigo',source:{version:1,title:'Episode',capturedVia:'extension',resource:{kind:'external-video',provider:'netflix',url:'https://www.netflix.com/watch/123',mediaId:'123',seasonNumber:1,episodeNumber:2},location:{kind:'cue',startMs:42000}}});
    expect(html).toContain('S01 E02 ·');
    expect(html).not.toContain('0:42');
    expect(html).not.toContain('lpv-source-thumb');
  });
  it('web favicon uses only the canonical host and no referrer', () => {
    const html = render(captureExtensionContext({...base,pageUrl:'https://example.com/private-article?id=123&token=secret'}));
    expect(html).toContain('src="https://example.com/favicon.ico"');
    expect(html).toContain('referrerPolicy="no-referrer"');
    expect(html).not.toContain('token=secret');
  });
  it('compact EPUB card keeps only original, title, verified chapter and ISO date', () => {
    const date = new Date(2026,11,25,12).getTime();
    const ctx:SavedWordContext = {form:'Hola',text:'Hola amigo',translation:'Hello friend', source:{version:1,title:'Book',capturedVia:'web',resource:{kind:'epub',sha256:'a'.repeat(64)}, location:{kind:'epub',portable:{formatVersion:1,spineIndex:0,chapterHref:'ch1.xhtml',chapterLabel:'Chapter 1',blockIndex:0,offset:0,blockTextHash:null}}}};
    const html = renderToStaticMarkup(<SavedContextCard context={ctx} timestamp={date} wordId="example" l1Code="en" l2Code="es" glyphLang="es"/>);
    expect(html).toContain('Chapter 1 · 2026-12-25');
    expect(html).toContain('lpv-source-thumb lpv-source-book-slot');
    expect(html).toContain('lpv-source-book-placeholder');
    expect(html).toContain('lpv-source-title-row');
    expect(html).toContain('</span><span class="lpv-source-detail">Chapter 1 · 2026-12-25</span>');
    expect(html.indexOf('lpv-source-chevron')).toBeLessThan(html.indexOf('lpv-source-detail'));
    expect(html.indexOf('lpv-saved-context-text')).toBeLessThan(html.indexOf('lpv-saved-resource-row'));
    expect(html).toContain('lpv-source-chevron');
    expect(html).not.toContain('Hello friend');
    expect(html).not.toContain('contextSentence');
    expect(html).not.toContain('lpv-source-chip');
    expect(html).not.toContain('<img');
  });
  it('unresolved legacy EPUB and PDF keep a static cover-sized book placeholder and no link',()=>{
    for(const readerKind of ['epub','pdf'] as const){
      const html=render({form:'Hola',text:'Hola amigo',readerKind,textTitle:'Unavailable.'+readerKind});
      expect(html).toContain('lpv-source-thumb lpv-source-book-slot');
      expect(html).toContain('lpv-source-book-placeholder');
      expect(html).not.toContain('<img');
      expect(html).not.toContain('lpv-source-chevron');
      expect(html).not.toContain('sourceUnavailable');
      expect(html).not.toContain('href=');
    }
  });
  it('known notes use static cover-sized NotebookPen slots, with existing metadata and navigation',()=>{
    const ctx:SavedWordContext={form:'Hola',text:'Hola amigo',source:{version:1,title:'Study note',capturedVia:'web',resource:{kind:'note',noteId:'123'}}};
    const html=render(ctx);
    expect(html).toContain('lpv-source-thumb lpv-source-note-slot');
    expect(html).toContain('lpv-source-note-placeholder');
    expect(html).toContain('lpv-source-detail');
    expect(html).toContain('lpv-source-chevron');
    expect(html).toContain('saved-source?wordId=example');
    expect(html).not.toContain('<img');
    const unresolved=render({form:'Hola',text:'Hola amigo',readerKind:'note',textTitle:'Old note'});
    expect(unresolved).toContain('lpv-source-note-placeholder');
    expect(unresolved).not.toContain('href=');
    expect(unresolved).not.toContain('lpv-source-chevron');
  });
  it('uses a verified YouTube ID for the public thumbnail only, with no referrer', () => {
    const html = render({form:'Hola', text:'Hola amigo', youtube_id:'abcdefghijk',videoTitle:'Episode'});
    expect(html).toContain('https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg');
    expect(html).toContain('referrerPolicy="no-referrer"');
    expect(html).not.toContain('platform-icons');
    const wrong = render({form:'Hola', text:'Hola amigo', youtube_id:'https://bad.example',videoTitle:'Episode'});
    expect(wrong).not.toContain('i.ytimg.com');
  });
  it('old provider title has no guessed link or mark', () => {
    const html = render({form:'hola',text:'Hola amigo',videoTitle:'Netflix title without URL',starttime:4});
    expect(html).not.toContain('sourceUnavailable');
    expect(html).toContain('Netflix title without URL');
    expect(html).toContain('lpv-source-detail');
    expect(html).not.toContain('lpv-source-thumb');
    expect(html).not.toContain('lpv-source-chevron');
    expect(html).toContain('lpv-source-icon');
    expect(html).not.toContain('href=');
    expect(html).not.toContain('platform-icons');
  });
});

import { mergeExtensionSavedWord, enqueueExtensionOp, overlayExtensionPending } from '../src/saved-source-queue';
describe('SPEC-153 extension queue ownership and occurrence preservation', () => {
  function record(ctx: SavedWordContext, date: number) {
    return { id:'example', forms:['hola'], date, context:ctx, instances:[{form:ctx.form,timestamp:date,context:ctx}] };
  }
  const a = captureExtensionContext({ ...base, pageUrl:'https://example.com/a' });
  const b = captureExtensionContext({ ...base, pageUrl:'https://example.com/b' });
  it('preserves two distinct source instances across pending PUT replacement', () => {
    const q = enqueueExtensionOp(enqueueExtensionOp([], { type:'put', l2:'es',wordId:'example',word:record(a,1),updatedAt:1 }), {type:'put',l2:'es',wordId:'example',word:record(b,2),updatedAt:2});
    expect(q[0]?.word?.instances).toHaveLength(2);
    expect(q[0]?.word?.instances?.map(i=>i.context.source?.resource)).toEqual([a.source?.resource,b.source?.resource]);
    expect(mergeExtensionSavedWord(record(a,1),record(a,2)).instances).toHaveLength(1);
  });
  it('does not let a legacy or future context erase an identified source', () => {
    const legacy = { form:'hola',text:'Hola hola.' };
    const future = {...legacy,source:{version:9,opaque:'future'} as any};
    const merged = mergeExtensionSavedWord(mergeExtensionSavedWord(record(a,1),record(legacy,2)),record(future,3));
    expect(merged.instances).toHaveLength(3);
    expect(merged.instances?.[2]?.context.source).toEqual(future.source);
  });
  it('keeps pending delete hidden through server/cache hydration and does not resurrect a prior PUT', () => {
    const q = enqueueExtensionOp([{type:'put',l2:'es',wordId:'example',word:record(a,1),updatedAt:1}],{type:'delete',l2:'es',wordId:'example',updatedAt:2});
    expect(q).toHaveLength(1);
    expect(overlayExtensionPending({es:[record(b,3)]},q).es).toEqual([]);
  });
});
