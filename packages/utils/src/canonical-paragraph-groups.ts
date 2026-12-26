/** SPEC-154: canonical translation window independent of visual pagination.
 * Caller supplies complete authorized semantic blocks, in stable source
 * order. Neither resource label nor ordinal is authorization. The backend
 * validates exact source context and scopes cached results to the account. */
export interface CanonicalParagraph { id: string; text: string }
export interface CanonicalParagraphResource {id: string; revision: string}
export interface CanonicalParagraphGroup {
  texts: string[];
  paragraph_context: {segments: CanonicalParagraph[]; target_ids: string[]; resource?: CanonicalParagraphResource};
}
const ID=/^[A-Za-z0-9._:-]{1,128}$/;
const CORE=10, NEIGHBORS=2, WINDOW_CHARS=12000, TARGET_CHARS=2200;
export function canonicalParagraphGroups(
  segments: readonly CanonicalParagraph[],
  targetIds: readonly string[],
  resource?: CanonicalParagraphResource,
): CanonicalParagraphGroup[] | null {
  if (!segments.length || !targetIds.length || (resource && (!ID.test(resource.id)||!ID.test(resource.revision)))) return null;
  const positions=new Map<string,number>();
  for(let i=0;i<segments.length;i++){
    const row=segments[i]!;
    if(!ID.test(row.id)||typeof row.text!=='string'||positions.has(row.id))return null;
    positions.set(row.id,i);
  }
  const groups:CanonicalParagraphGroup[]=[];
  let previousCore=-1, targetChars=0;
  for (const id of targetIds) {
    const index=positions.get(id); if(index===undefined) return null;
    const text=segments[index]!.text;
    // JS UTF-16 length is conservative relative to Flask code-point count.
    if(!text.trim()||text.length>TARGET_CHARS)return null;
    const core=Math.floor(index/CORE)*CORE;
    let group=groups[groups.length-1];
    if(!group||core!==previousCore||group.texts.length>=CORE||targetChars+text.length>TARGET_CHARS){
      const window=segments.slice(Math.max(0,core-NEIGHBORS),Math.min(segments.length,core+CORE+NEIGHBORS)).map(row=>({...row}));
      if(window.reduce((sum,row)=>sum+row.text.length,0)>WINDOW_CHARS)return null;
      group={texts:[],paragraph_context:{segments:window,target_ids:[],...(resource?{resource}: {})}};
      groups.push(group);previousCore=core;targetChars=0;
    }
    group.texts.push(text); group.paragraph_context.target_ids.push(id); targetChars+=text.length;
  }
  return groups;
}
