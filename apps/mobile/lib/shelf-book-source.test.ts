import { expect, it } from 'vitest';
import { shelfEbookKind,shelfEbookAliases } from './shelf-book-source';
import { resolveMobileDestination } from './saved-source-navigation';
const digest='a'.repeat(64);
it('normalizes declared MIME and falls back to explicit filename for generic old MIME',()=>{
 expect(shelfEbookKind(' Application/PDF ; charset=binary ',undefined)).toBe('pdf');
 expect(shelfEbookKind('application/octet-stream','book.PDF')).toBe('pdf');
 expect(shelfEbookKind('APPLICATION/EPUB+ZIP','other.pdf')).toBe('epub');
 expect(shelfEbookKind('application/octet-stream',undefined)).toBe('epub');
});
it('retains original shelf labels without adding synthetic exact aliases',()=>{
 const old={title:'1977 Author - Work',bookTitle:'Work',fileName:null};
 expect(shelfEbookAliases(old)).toEqual(['1977 Author - Work','Work']);
 expect(shelfEbookAliases({...old,fileName:'original.pdf'})).toEqual(['1977 Author - Work','original.pdf','Work']);
 expect(shelfEbookAliases({...old,fileName:'1977 Author - Work'})).toEqual(['1977 Author - Work','Work']);
});
it('opens unique legacy PDF cloud match without merging unrelated titles, and prefers exact local SHA alias',()=>{
 const old={title:'1977 Author - Work',bookTitle:'Work',fileName:'1977 Author - Work'};
 const cloud={kind:shelfEbookKind('APPLICATION/PDF ; binary'),id:digest,sha256:digest,cloud:true,title:old.title,bookTitle:old.bookTitle,aliases:shelfEbookAliases(old)};
 const context={form:'sample',text:'example',readerKind:'pdf' as const,textTitle:'1977 Author - Work.pdf — Page 5'};
 const remote=resolveMobileDestination(context,[cloud]);
 expect(remote?.id).toBe(digest);
 expect(remote?.pageHint).toBe(5);
 expect(remote?.cloud).toBe(true);
 const local={...cloud,id:'local',cloud:false,aliases:[],title:'Work'};
 expect(resolveMobileDestination(context,[local,cloud])?.id).toBe('local');
 const another={...cloud,id:'b'.repeat(64),sha256:'b'.repeat(64)};
 expect(resolveMobileDestination(context,[cloud,another])).toBeNull();
 expect(resolveMobileDestination(context,[{...cloud,kind:'epub'}])).toBeNull();
 const reverse={...cloud,title:'1977 Author - Work.pdf',aliases:['1977 Author - Work.pdf']};
 expect(resolveMobileDestination({...context,textTitle:'1977 Author - Work — Page 5'},[reverse])?.id).toBe(digest);
 expect(resolveMobileDestination({...context,textTitle:'1977 Author - Work.doc — Page 5'},[reverse])).toBeNull();
});
