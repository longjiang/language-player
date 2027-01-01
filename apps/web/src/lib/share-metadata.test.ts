import { describe, expect, it, vi } from 'vitest';
import { buildShareMetadata, coverFor, docsMetadata, pairDescriptor, pairMetadata, publicMetadata, cleanPreviewText } from './share-metadata';
import { GET } from '@/app/og/route';
import { SUPPORTED_L1S } from '@langplayer/shared';

const es={l1:'en',l2:'es'};
describe('SPEC-164 static previews',()=>{
  it('uses consistent brand and never dynamically renders an image',()=>{
    const root=publicMetadata('/');
    const image=coverFor('brand')!;
    expect(JSON.stringify(root.openGraph)).toContain(image.url);
    expect(JSON.stringify(publicMetadata('/get-apps').openGraph)).toContain(image.url);
    expect(GET().headers.get('location')).toBe(image.url);
    expect(GET().status).toBe(308);
  });
  it.each(['explore','tv-shows','channels','live-tv'])('uses the approved Spanish gallery for %s',route=>{
    expect(pairDescriptor(route,es).cover?.url).toMatch(/-es-gallery\.[a-f0-9]+\.jpg$/);
    expect(pairDescriptor(route,{l1:'ru',l2:'es'}).cover).toEqual(pairDescriptor(route,es).cover);
  });
  it.each(['settings','settings/display','review','ai-chat','saved-words','playlists','profile','watch-history','liked-videos','reader','epub','image-reader','web-reader','saved-source','dashboard','go-pro'])('does not advertise cards on %s',route=>{
    const d=pairMetadata(route,es);
    expect(d.openGraph).toBeNull();expect(d.twitter).toBeNull();
  });
  it('does not inherit art for support, ordinary docs or policy',()=>{
    const support=publicMetadata('/support');
    expect(JSON.stringify(support.openGraph)).not.toContain('/img/');
    expect(JSON.stringify(docsMetadata('faq','ru').openGraph)).not.toContain('/img/');
    expect(docsMetadata('privacy-policy','ru').openGraph).toBeNull();
    expect(JSON.stringify(docsMetadata('vocab/learning-path','ru').openGraph)).toContain('learning-path.');
    expect(docsMetadata('vocab/learning-path','ru').title).toContain('Путь обучения');
  });
  it('allows only verified public media IDs; no network calls',()=>{
    const fetch=vi.spyOn(globalThis,'fetch');
    const seen=pairDescriptor('watch/[videoId]',{...es,videoId:'bMYF0hK-VN0'});
    expect(seen.title).toContain('Aprender español');
    expect(seen.cover?.width).toBe(480);
    const unknown=pairDescriptor('watch/[videoId]',{...es,videoId:'not-knownxx'});
    expect(unknown.mode).toBe('plain'); expect(JSON.stringify(unknown)).not.toContain('not-knownxx');
    expect(fetch).not.toHaveBeenCalled();fetch.mockRestore();
  });
  it('uses the same static dictionary cover, preserves safe words, ignores arbitrary URLs',()=>{
    const a=pairDescriptor('dictionary/word/[word]',{...es,word:'abastecer'});
    expect(a.title).toContain('abastecer');
    expect(a.cover).toEqual(pairDescriptor('dictionary/word/[word]',{...es,word:'hola'}).cover);
    expect(pairDescriptor('dictionary/word/[word]',{...es,word:'https://evil.example'}).canonical).toBe('/en/es/dictionary');
    expect(cleanPreviewText('a\u0000b',78)).toBe('a b');
    expect(cleanPreviewText('中'.repeat(100),78)).toHaveLength(78);
    expect(pairDescriptor('grammar',es).mode).toBe('plain');
  });
  it('keeps metadata bounded and valid across all L1s',()=>{
    for(const l1 of SUPPORTED_L1S) {
      const d=pairDescriptor('learning-path',{l1,l2:'es'});
      expect(d.title).not.toContain('title.');
      expect(d.canonical).toBe('/'+l1+'/es/learning-path');
      expect(d.cover).toBeDefined();
    }
    expect(buildShareMetadata({mode:'plain',title:'Private',description:'',canonical:'/settings'}).twitter).toBeNull();
  });
});
