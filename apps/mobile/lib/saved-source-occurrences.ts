import { savedOccurrenceIdentity, type SavedLexicalItemInstance, type SavedWordContext } from '@langplayer/shared';

export function mergeMobileOccurrences(
  existing: SavedLexicalItemInstance[]|undefined,
  previous: SavedWordContext|undefined,
  previousDate: number,
  incoming: SavedLexicalItemInstance[]|undefined,
  next: SavedWordContext|undefined,
  nextDate: number,
): SavedLexicalItemInstance[]|undefined {
  function items(list:SavedLexicalItemInstance[]|undefined,ctx:SavedWordContext|undefined,date:number){
    return list?.length?list:ctx?.form&&ctx?.text?[{form:ctx.form,context:ctx,timestamp:date}]:[];
  }
  const result=new Map<string,SavedLexicalItemInstance>();
  for(const item of [...items(existing,previous,previousDate),...items(incoming,next,nextDate)]){
    const key=savedOccurrenceIdentity(item.form,item.context)??JSON.stringify(['legacy',item.form,item.context.text,item.context.youtube_id??'',item.context.starttime??null,item.context.readerKind??'',item.context.textTitle??item.context.videoTitle??'']);
    const prior=result.get(key);
    if(!prior||item.timestamp>=prior.timestamp)result.set(key,{...item,context:{...prior?.context,...item.context}});
  }
  return result.size?[...result.values()]:undefined;
}
