/** Align actual clicked-token provenance instead of guessing first occurrence. */
import { sentenceContaining, segmentSentences } from '@langplayer/utils';
export function normalizeCaptureText(text:string):string{return text.replace(/\s+/g,' ').trim();}
export function alignSourceOffsets(source:string,tokens:ReadonlyArray<{text:string}>):Array<number|undefined>{
  let from=0;
  return tokens.map(t=>{
    if(!t.text)return undefined;
    const index=source.indexOf(t.text,from);
    if(index<0)return undefined;
    from=index+t.text.length;
    return index;
  });
}
export function capturedSentence(source:string,form:string,offset:number|null|undefined,l2:string):{text:string;sentenceIndex:number}{
  const exact=typeof offset==='number'&&offset>=0&&source.slice(offset,offset+form.length)===form;
  const first=source.indexOf(form),unique=first>=0&&source.indexOf(form,first+Math.max(1,form.length))===-1;
  const hit=exact?offset!:unique?first:-1;
  if(hit<0||!form.trim())return {text:form.trim(),sentenceIndex:0};
  const text=sentenceContaining(source,hit,l2)||form.trim();
  if(!text.includes(form))return {text:form.trim(),sentenceIndex:0};
  const segments=segmentSentences(source,l2);
  const index=segments.findIndex(s=>hit>=s.start&&hit<s.end);
  return {text,sentenceIndex:index>=0?index:Math.max(0,segments.length-1)};
}
