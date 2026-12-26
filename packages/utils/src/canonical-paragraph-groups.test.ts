import {expect,it} from 'vitest';
import {canonicalParagraphGroups} from './canonical-paragraph-groups';
const rows=Array.from({length:25},(_,i)=>({id:String(i),text:`Paragraph ${i}`}));
it('keeps canonical context identical across overlapping target subsets and page layouts',()=>{
 const first=canonicalParagraphGroups(rows,['1','2','3'])![0]!,second=canonicalParagraphGroups(rows,['3','4','5'])![0]!;
 expect(first.paragraph_context.segments).toEqual(second.paragraph_context.segments);
 expect(second.paragraph_context.target_ids).toEqual(['3','4','5']);
 expect(first.paragraph_context.segments.map(r=>r.id)).toEqual(rows.slice(0,12).map(r=>r.id));
 expect(canonicalParagraphGroups(rows,['11'])![0]!.paragraph_context.segments).toEqual(rows.slice(8,22));
});
it('retains requested order and duplicates across distinct context windows',()=>{
 const groups=canonicalParagraphGroups(rows,['10','1','10','10','24'])!;
 expect(groups.flatMap(g=>g.paragraph_context.target_ids)).toEqual(['10','1','10','10','24']);
 expect(groups.flatMap(g=>g.texts)).toEqual(['Paragraph 10','Paragraph 1','Paragraph 10','Paragraph 10','Paragraph 24']);
});
it('does not invent resource metadata and safely declines missing or oversized windows',()=>{
 expect(canonicalParagraphGroups(rows,['2'])![0]!.paragraph_context.resource).toBeUndefined();
 expect(canonicalParagraphGroups(rows,['2'],{id:'book',revision:'r1'})![0]!.paragraph_context.resource).toEqual({id:'book',revision:'r1'});
 expect(canonicalParagraphGroups(rows,['missing'])).toBeNull();
 expect(canonicalParagraphGroups([...rows,rows[0]!],['1'])).toBeNull();
 expect(canonicalParagraphGroups([{id:'0',text:'x'.repeat(2201)}],['0'])).toBeNull();
 expect(canonicalParagraphGroups(rows.map(r=>({...r,text:'x'.repeat(1100)})),['1'])).toBeNull();
});
it('splits targets by character budget, not by visual page or window membership',()=>{
 const long=rows.map(r=>({...r,text:'x'.repeat(800)}));
 const groups=canonicalParagraphGroups(long,['1','2','3'])!;
 expect(groups.map(g=>g.texts.length)).toEqual([2,1]);
 expect(groups[0]!.paragraph_context.segments).toEqual(groups[1]!.paragraph_context.segments);
});
