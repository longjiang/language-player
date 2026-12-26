export type Rect = {x:number;y:number;width:number;height:number};
/** Visible rows first, then nearest small-margin neighbors; fail closed for
 * unknown/zero geometry. Cap each current demand independently of list length. */
export function visibleTranslationRows(rows:readonly {key:string;rect:Rect}[],viewport:Rect,margin=80,cap=10):string[]{
  if(viewport.width<=0||viewport.height<=0)return[];
  const right=viewport.x+viewport.width,bottom=viewport.y+viewport.height;
  return rows.flatMap(({key,rect:r},order)=>{
    if(r.width<=0||r.height<=0||r.x+r.width<=viewport.x||r.x>=right)return[];
    const distance=Math.max(0,viewport.y-(r.y+r.height),r.y-bottom);
    if(distance>margin)return[];
    return[{key,distance,order}];
  }).sort((a,b)=>a.distance-b.distance||a.order-b.order).slice(0,cap).map(x=>x.key);
}
