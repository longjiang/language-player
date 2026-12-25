import {beforeEach,describe,expect,it,vi} from 'vitest';
import { clearLegacyInventory,matchExtensionLegacySource,extensionBookCover,extensionBookMetadata } from '../src/legacy-source-inventory';
import { extensionSourceDestination } from '../src/saved-source';
import type { SavedWordContext } from '@langplayer/shared';
const auth=vi.hoisted(()=>({getAuthState:vi.fn(),authorizedFetch:vi.fn()}));
vi.mock('../src/auth',()=>auth);
const ctx:SavedWordContext={form:'hola',text:'Hola amigo',readerKind:'epub',textTitle:'Book.epub — Page 4'};
const row={kind:'ebook',l2:'es',sha256:'a'.repeat(64),fileName:'Book.epub',title:'Book'};
function answer(data:unknown){return {ok:true,headers:new Headers({'X-LP-Metadata-Only':'1'}),json:async()=>data};}
beforeEach(()=>{clearLegacyInventory(); vi.clearAllMocks(); auth.getAuthState.mockResolvedValue({userId:'owner'});});
describe('owner verified extension legacy links',()=>{
  it('coalesces ebook-only queries and resolves deduplicated exact matching filename',async()=>{
    auth.authorizedFetch.mockResolvedValue(answer({metadataOnly:true,items:[row,{...row,title:'Other alias'}]}));
    const [a,b]=await Promise.all([matchExtensionLegacySource(ctx,'owner','es'),matchExtensionLegacySource(ctx,'owner','es')]);
    expect(a?.candidate.sha256).toBe(row.sha256);
    expect(a?.pageHint).toBe(4);expect(b).toEqual(a);
    expect(auth.authorizedFetch).toHaveBeenCalledTimes(1);
    expect(auth.authorizedFetch).toHaveBeenCalledWith(expect.stringContaining('/books?metadataOnly=true'),{cache:'no-store'},'owner');
    expect(extensionSourceDestination(ctx,'en','es','word',1234,!!a)?.url).toContain('/saved-source?wordId=word&timestamp=1234');
  });
  it('matches legacy PDFs using original title aliases, validated MIME and filename fallback',async()=>{
    const pdf:SavedWordContext={...ctx,readerKind:'pdf',textTitle:'Old book.pdf — Page 15'};
    const old={kind:'ebook',l2:'es',sha256:'a'.repeat(64),title:'Old book',fileName:'Old book',bookTitle:'Declared title',mime:' Application/PDF ; charset=utf-8'};
    auth.authorizedFetch.mockResolvedValue(answer({metadataOnly:true,items:[old,{...old,sha256:old.sha256.toUpperCase()}]}));
    const matched=await matchExtensionLegacySource(pdf,'owner','es');
    expect(matched?.candidate.kind).toBe('pdf');
    expect(matched?.pageHint).toBe(15);
    expect((await matchExtensionLegacySource({...pdf,textTitle:'Declared title'},'owner','es'))?.candidate.kind).toBe('pdf');
    clearLegacyInventory();
    auth.authorizedFetch.mockResolvedValue(answer({metadataOnly:true,items:[{...old,title:'Shelf label',fileName:'Old book'}]}));
    expect((await matchExtensionLegacySource(pdf,'owner','es'))?.candidate.kind).toBe('pdf');
    expect(await matchExtensionLegacySource({...pdf,textTitle:'Completely unrelated.pdf'},'owner','es')).toBeNull();
    clearLegacyInventory();
    auth.authorizedFetch.mockResolvedValue(answer({metadataOnly:true,items:[{...old,mime:'application/octet-stream',fileName:'Old book.pdf'}]}));
    expect((await matchExtensionLegacySource(pdf,'owner','es'))?.candidate.kind).toBe('pdf');
    expect((await matchExtensionLegacySource({...pdf,textTitle:'Old book — Page 15'},'owner','es'))?.candidate.kind).toBe('pdf');
    clearLegacyInventory();
    auth.authorizedFetch.mockResolvedValue(answer({metadataOnly:true,items:[{...old,title:'Old book.pdf',fileName:'Different shelf filename'}]}));
    expect((await matchExtensionLegacySource({...pdf,textTitle:'Old book — Page 15'},'owner','es'))?.candidate.kind).toBe('pdf');
    clearLegacyInventory();
    auth.authorizedFetch.mockResolvedValue(answer({metadataOnly:true,items:[old,{...old,sha256:'b'.repeat(64)}]}));
    expect(await matchExtensionLegacySource(pdf,'owner','es')).toBeNull();
  });
  it('rejects ambiguity and resolves known images only against lean inventory',async()=>{
    auth.authorizedFetch.mockResolvedValue(answer({metadataOnly:true,items:[row,{...row,sha256:'b'.repeat(64)},{kind:'image',l2:'es',sha256:'c'.repeat(64),title:'Picture.jpg'}]}));
    expect(await matchExtensionLegacySource(ctx,'owner','es')).toBeNull();
    expect((await matchExtensionLegacySource({...ctx,readerKind:'image',textTitle:'Picture.jpg'},'owner','es'))?.candidate.kind).toBe('image');
    expect(auth.authorizedFetch).toHaveBeenCalledTimes(1);
  });
  it('fails closed on the old full shelf API before parsing JSON',async()=>{
    const json=vi.fn();
    auth.authorizedFetch.mockResolvedValue({ok:true,headers:new Headers(),json});
    expect(await matchExtensionLegacySource(ctx,'owner','es')).toBeNull();
    expect(json).not.toHaveBeenCalled();
  });
  it('cross checks ambiguous title-only against notes and shelf',async()=>{
    auth.authorizedFetch.mockImplementation(async(url:string)=>url.includes('/books?')?answer({metadataOnly:true,items:[row]}):answer([{id:5,title:'Book'}]));
    expect(await matchExtensionLegacySource({...ctx,readerKind:undefined,textTitle:'Book'},'owner','es')).toBeNull();
    expect(auth.authorizedFetch).toHaveBeenCalledTimes(2);
  });
  it('uses note metadata and rejects account changes or unavailable inventory',async()=>{
    const note:SavedWordContext={form:'hola',text:'hola',readerKind:'note',textTitle:'Travel'};
    auth.authorizedFetch.mockResolvedValue(answer([{id:5,title:'Travel'}]));
    expect((await matchExtensionLegacySource(note,'owner','es'))?.candidate.id).toBe('5');
    expect(auth.authorizedFetch).toHaveBeenCalledWith(expect.stringContaining('/user-notes?l2=es'),{cache:'no-store'},'owner');
    auth.getAuthState.mockResolvedValue({userId:'different'});
    expect(await matchExtensionLegacySource(note,'owner','es')).toBeNull();
    clearLegacyInventory();auth.getAuthState.mockResolvedValue({userId:'owner'});auth.authorizedFetch.mockResolvedValue(null);
    expect(await matchExtensionLegacySource(note,'owner','es')).toBeNull();
  });
});

describe('private cover lookup',()=>{
  const file='cover_123_example';
  const coverRow={...row,coverFileId:file};
  const strong:SavedWordContext={form:'hola',text:'Hola amigo',source:{version:1,capturedVia:'web',title:'Book',resource:{kind:'epub',sha256:row.sha256}}};
  const signed='https://pythonvps.zerotohero.ca/files/'+file+'?t=abcdef&exp='+Math.floor(Date.now()/1000+300);
  it('uses a lean owner-verified shelf and coalesces legacy/strong cover URLs',async()=>{
    auth.authorizedFetch.mockImplementation(async(url:string)=>url.includes('/books?')?answer({metadataOnly:true,items:[coverRow]}):answer({url:signed}));
    expect(await Promise.all([extensionBookCover(strong,'owner','es'),extensionBookCover(ctx,'owner','es')])).toEqual([signed,signed]);
    expect(auth.authorizedFetch).toHaveBeenCalledTimes(2);
    expect(auth.authorizedFetch).toHaveBeenCalledWith(expect.stringContaining('/files/'+file+'/url'),{cache:'no-store'},'owner');
    expect(await extensionBookCover({...strong,source:{...strong.source!,resource:{kind:'epub',sha256:'b'.repeat(64)}}},'owner','es')).toBeNull();
    expect(auth.authorizedFetch).toHaveBeenCalledTimes(2);
  });
  it('returns verified bibliographic title even without a cover, for legacy and strong references',async()=>{
    auth.authorizedFetch.mockResolvedValue(answer({metadataOnly:true,items:[{...row,bookTitle:'Actual title'}]}));
    expect(await extensionBookMetadata(ctx,'owner','es')).toEqual({title:'Actual title',url:null});
    expect(await extensionBookMetadata(strong,'owner','es')).toEqual({title:'Actual title',url:null});
    expect(auth.authorizedFetch).toHaveBeenCalledTimes(1);
  });
  it('rejects foreign or expired signed URLs and unexpected account changes',async()=>{
    auth.authorizedFetch.mockImplementation(async(url:string)=>url.includes('/books?')?answer({metadataOnly:true,items:[coverRow]}):answer({url:signed.replace('pythonvps.zerotohero.ca','example.org')}));
    expect(await extensionBookCover(strong,'owner','es')).toBeNull();
    clearLegacyInventory();
    auth.authorizedFetch.mockImplementation(async(url:string)=>url.includes('/books?')?answer({metadataOnly:true,items:[coverRow]}):answer({url:'https://pythonvps.zerotohero.ca/files/'+file+'?t=abc&exp=1'}));
    expect(await extensionBookCover(strong,'owner','es')).toBeNull();
    auth.getAuthState.mockResolvedValue({userId:'other'});
    expect(await extensionBookCover(strong,'owner','es')).toBeNull();
  });
});
