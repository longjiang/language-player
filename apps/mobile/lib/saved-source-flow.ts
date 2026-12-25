/** Fit the title before the saved locator/date. A conservative weighted
 * budget estimates narrow Latin and wider CJK characters; native Text's
 * two-line cap remains the final guard for unusual glyph metrics. */
export function fitSavedSourceFlow(title:string,location:string|null|undefined,date:string,characters:number):string{
  const weight=(s:string)=>Array.from(s).reduce((n,c)=>n+(/[^\u0000-\u00ff]/u.test(c)?1.8:1),0);
  function truncate(s:string,budget:number){
    if(weight(s)<=budget)return s;
    let out='',used=0;
    for(const c of s){const w=weight(c);if(used+w>Math.max(0,budget-1))break;out+=c;used+=w;}
    return out.trimEnd()+'…';
  }
  const suffix=[location,date].filter(Boolean).join(' · ');
  if(!suffix)return truncate(title,characters);
  if(weight(title+' · '+suffix)<=characters)return title+' · '+suffix;
  // Keep date and a useful title, then abbreviate an unusually long locator.
  const dateSuffix=date?' · '+date:'';
  const locBudget=Math.max(1,characters-weight(dateSuffix)-8);
  const safeLocation=location?truncate(location,locBudget):'';
  const tail=[safeLocation,date].filter(Boolean).join(' · ');
  return truncate(title,Math.max(1,characters-weight(' · '+tail)))+' · '+tail;
}
