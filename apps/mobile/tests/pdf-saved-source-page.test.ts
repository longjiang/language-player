import { initialPdfSourcePage } from '../lib/pdf-saved-source';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
it('opens a valid saved PDF page in original mode without requesting OCR or checking the quote, retaining the fixed EPUB path',()=>{
 const source=readFileSync(new URL('../components/reader/PdfReaderPanel.tsx',import.meta.url),'utf8');
 const start=source.indexOf('if(!sourceQuote||sourceStarted.current)return;');
 const end=source.indexOf('useEffect(() => onOriginalChange(original)',start);
 const effect=source.slice(start,end);
 expect(effect).toContain('!Number.isInteger(sourcePageHint)');
 expect(effect).toContain('sourcePageHint>pageCount');
 expect(effect).toContain("Alert.alert(t('msg.saved_source_quote_not_found'))");
 expect(effect).toContain('if(!fixedLayout){sourceLocated.current=true;setCurrentPage(sourcePageHint);setOriginal(true);return;}');
 expect(effect.indexOf('setOriginal(true);return;}')).toBeLessThan(effect.indexOf('void loadCleanText(sourcePageHint)'));
 expect(effect).toContain('if(!fixedLayout||!sourceQuote||sourceLocated.current||currentPage!==sourcePageHint)return;');
 expect(effect).toContain('findSavedQuote(cleanText.blocks,sourceQuote)');
});

it('keeps a valid source page independent of the persisted resume and does not clamp a bad page hint',()=>{
 expect(initialPdfSourcePage(85,44,37)).toBe(37);
 for(const missing of [undefined,0,1.5,86])expect(initialPdfSourcePage(85,44,missing)).toBe(44);
 expect(initialPdfSourcePage(85,undefined,undefined)).toBe(1);
 const screen=readFileSync(new URL('../app/(tabs)/(reading)/epub.tsx',import.meta.url),'utf8');
 expect(screen).toContain('key={JSON.stringify([epub.pdfDoc.id,sourceForOpenPdf?.routeToken])}');
 expect(screen).toContain('sourceTarget.routeToken===savedSource');
 expect(screen).toContain('sourcePageHint={sourceForOpenPdf?.destination.pageHint}');
});

it('mounts ordinary illustrated EPUBs in original Page View, preserving explicit Clean Text and source-intent paths',()=>{
 const source=readFileSync(new URL('../components/reader/PdfReaderPanel.tsx',import.meta.url),'utf8');
 // Embedded text is a recognition fast path, not the default view.
 expect(source).toContain('const [original, setOriginal] = useState(true);');
 expect(source).toContain('const [currentPage, setCurrentPage] = useState(initialPage);');
 expect(source).toContain('const previewPage = original ? currentPage : null;');
 expect(source).toContain('if(!sourceQuote||sourceStarted.current)return;');
 expect(source).toContain('setCurrentPage(sourcePageHint);setOriginal(false);void loadCleanText(sourcePageHint);');
 expect(source).toContain('setOriginal(!original);');
 const screen=readFileSync(new URL('../app/(tabs)/(reading)/epub.tsx',import.meta.url),'utf8');
 expect(screen).toContain('key={JSON.stringify([epub.pdfDoc.id,sourceForOpenPdf?.routeToken])}');
 expect(screen).toContain('sourceQuote={sourceForOpenPdf?.context.text}');
});
