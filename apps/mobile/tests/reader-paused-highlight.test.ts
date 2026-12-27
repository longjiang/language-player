import { readFileSync } from 'node:fs';
import { expect,it } from 'vitest';
it('keeps the current source/translation speech range on pause and gates auto-scroll separately',()=>{
 const source=readFileSync(new URL('../components/reader/PaginatedReader.tsx',import.meta.url),'utf8');
 const range=source.slice(source.indexOf('const activeSpeechRange ='),source.indexOf('const activeSpeechGlobalIndex'));
 expect(range).toContain('readerSpeechHighlightRange(playback.state,playback.waiting,page,playback.state.blockId)');
 expect(range).not.toContain('playback.state?.playing');
 const scroll=source.slice(source.indexOf('const activeSpeechGlobalIndex'),source.indexOf('const speechControls'));
 expect(scroll).toContain('if (!playback.state?.playing || activeSpeechGlobalIndex < 0');
 expect(scroll).toContain('sourceLineGridsRef.current.get(block)');
 expect(scroll).toContain('speechGeometryRef.current');
 expect(scroll).not.toMatch(/}, \[.*(?:pageOverflow|lineGrids|speechTail|speechColumnHeight|speechViewportHeight).*\]\)/);
 expect(source).toContain('onLineGrid={getLineGridHandler?.(globalIdx, block)}');
 expect(source).toContain('if (!sideBySideRef.current) return');
 expect(source).toContain("...(speechRange ? [{ ...speechRange, type: 'speech' as const }] : [])");
 expect(source).toContain('[speechRange?.start,lookupOffset]');
 expect(source).toContain('highlights={trHighlightRanges}');
 expect(source).toContain('clearTokenHighlightOnDismiss');
});
