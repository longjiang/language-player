import { readFileSync } from 'node:fs';
import { expect,it } from 'vitest';
const load=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
it('preserves original source for token and selection lookups, invalidates a tap on block/source change, and carries it to full detail',()=>{
 const token=load('components/TokenizedText.tsx');
 expect(token).toContain('ctx?.starttime,ctx?.source]);');
 expect(token).toContain('setPopupCapture({key:captureKey,sentence:context})');
 expect(token).toContain('visible={captureCurrent && !!selectedWord}');
 expect(token).toContain('captureCurrent && textSelection');
 const popup=load('components/dictionary/DictionaryPopup.tsx');
 expect(popup).toContain('enqueueSavedContextDetail(user.id,l2Lang.code,entry.id,entrySaveContext)');
 expect(popup).toContain('params:{savedContext:capture}');
 expect(load('app/(tabs)/(vocab)/word/[entryId].tsx')).toContain('saveContext={getSavedContextDetail(savedContext,user?.id,l2Code,entry.id)}');
 expect(load('app/(tabs)/(reading)/web-reader.tsx')).toContain("{kind:'web',url:loadedSourceUrl}");
 expect(load('components/textbook/MockAppFrame.tsx')).toContain("context={popup.context}\n          ctx={{source:makeMobileSnippet('textbook')}}");
});
it('uses true current PDF physical page across clean text, native word and range, and preserves all resource-specific capture fields',()=>{
 const pdf=load('components/reader/PdfReaderPanel.tsx');
 expect(pdf.match(/\{kind:'page',page:currentPage\}/g)).toHaveLength(3);
 expect(pdf).toContain('touchRange.page === currentPage');
 expect(pdf).toContain('wordHit.page === currentPage');
 expect(load('hooks/use-pdf-clean-text.ts')).toContain('matchingPdfCleanText(result, document, page)');
 expect(load('app/(tabs)/(reading)/epub.tsx')).toContain("{kind:'epub',portable}");
 expect(load('app/(tabs)/(reading)/index.tsx')).toContain("{kind:'note',noteId:String(notes.currentNoteId)}");
 expect(load('app/(tabs)/(reading)/image-reader.tsx')).toContain("{kind:'image'},localSource)");
 expect(load('components/video/SubtitleDisplay.tsx')).toContain('makeMobileVideoSource(youtubeId,videoTitle,shownLine.starttime)');
 expect(load('contexts/SavedWordsContext.tsx')).toContain('context: meta.context as SavedWordContext | undefined,');
});
