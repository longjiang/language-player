import {describe,expect,it} from 'vitest';
import {alignSourceOffsets,capturedSentence,normalizeCaptureText} from '../src/source-capture-anchor';
import {captureExtensionContext,videoCaptureSnapshot,verifiedVideoCaptureSnapshot} from '../src/saved-source';
import {mergeExtensionSavedWord} from '../src/saved-source-queue';
describe('capture audit: selected source anchors',()=>{
  it('uses actual second occurrence in a multi-sentence page or subtitle cue',()=>{
    const source='Hola amigo. Dijo hola otra vez.';
    const tokens=['Hola',' ','amigo','.',' ','Dijo',' ','hola',' ','otra',' ','vez','.'].map(text=>({text}));
    const offsets=alignSourceOffsets(source,tokens);
    expect(capturedSentence(source,'hola',offsets[7],'es').text).toBe('Dijo hola otra vez.');
    const repeat='Hola a todos. Hola de nuevo.';
    const second=alignSourceOffsets(repeat,[{text:'Hola'},{text:'Hola'}])[1];
    expect(capturedSentence(repeat,'Hola',second,'es')).toMatchObject({text:'Hola de nuevo.',sentenceIndex:1});
    expect(capturedSentence(repeat,'Hola',null,'es').text).toBe('Hola');
    expect(capturedSentence(repeat,'todos',null,'es').text).toBe('Hola a todos.');
  });
  it('fallback only saves selected word instead of unrelated paragraph',()=>{
    expect(capturedSentence('Other paragraph. Long response.','selected',null,'en').text).toBe('selected');
    expect(normalizeCaptureText('  Hola\n  mundo  ')).toBe('Hola mundo');
  });
  it('explicit page capture does not inherit stale video metadata and URL title drops secrets',()=>{
    const ctx=captureExtensionContext({form:'hola',text:'Hola amigo',pageUrl:'https://example.org/story?token=nope',pageTitle:'https://example.org/story?api_key=secret',videoContext:false,videoTitle:undefined,cueStartTime:123});
    expect(ctx.source?.resource).toEqual({kind:'web',url:'https://example.org/story'});
    expect(ctx.source?.title).toBe('example.org');
    expect(JSON.stringify(ctx)).not.toContain('secret');
    expect(ctx.starttime).toBeUndefined();
  });
  it('oversized generated snippet uses only tapped form and no source URL or title',()=>{
    const ctx=captureExtensionContext({form:'hola',text:'long '.repeat(400),generatedContext:true,pageUrl:'https://example.org/story',videoTitle:'Private'});
    expect(ctx.text).toBe('hola');
    expect(ctx.source?.resource).toEqual({kind:'other',category:'generated'});
    expect(JSON.stringify(ctx)).not.toContain('Private');
  });
  it('binds provider cue provenance to canonical media identity, not a later SPA route',()=>{
    for(const [first,next,provider] of [
      ['https://www.netflix.com/watch/123?token=SECRET','https://www.netflix.com/watch/321','netflix'],
      ['https://www.primevideo.com/detail/ABC123','https://www.primevideo.com/detail/XYZ789','prime-video'],
      ['https://www.disneyplus.com/play/abc123','https://www.disneyplus.com/play/new123','disney-plus'],
      ['https://www.hulu.com/watch/abc123','https://www.hulu.com/watch/new123','hulu'],
      ['https://play.max.com/video/watch/abc123','https://play.max.com/video/watch/new123','max'],
      ['https://www.youtube.com/watch?v=abcdefghijk','https://www.youtube.com/watch?v=lmnopqrstuv','youtube']
    ]){
      const snapshot=videoCaptureSnapshot(first,'Example title');
      expect(snapshot.key?.startsWith(provider+':')).toBe(true);
      expect(snapshot.pageUrl).toBeTruthy();
      expect(snapshot.pageUrl).not.toContain('SECRET');
      expect(verifiedVideoCaptureSnapshot(snapshot,first).key).toBe(snapshot.key);
      expect(verifiedVideoCaptureSnapshot(snapshot,next)).toEqual({videoTitle:'Example title'});
      const ctx=captureExtensionContext({form:'hola',text:'Hola amigo',pageUrl:snapshot.pageUrl,videoTitle:snapshot.videoTitle,cueStartTime:2,cueEndTime:4,videoContext:true});
      expect(ctx.source?.location).toEqual({kind:'cue',startMs:2000,endMs:4000});
      const stamp=123456;
      const record={id:'fixture',forms:['hola'],date:stamp,context:ctx,instances:[{timestamp:stamp,form:'hola',context:ctx}]};
      expect(mergeExtensionSavedWord(undefined,record).context?.source).toEqual(ctx.source);
    }
  });
});
