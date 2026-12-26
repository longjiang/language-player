import {expect,it} from 'vitest';
import {visibleTranslationRows} from './translation-row-demand';
const viewport={x:0,y:200,width:300,height:200};
it('selects actual visible rows before bounded neighbors and rejects offscreen/zero geometry',()=>{
 const rows=Array.from({length:30},(_,i)=>({key:String(i),rect:{x:0,y:i*50,width:300,height:49}}));
 expect(visibleTranslationRows(rows,viewport,40,6)).toEqual(['4','5','6','7','8','3']);
 expect(visibleTranslationRows(rows,{...viewport,height:0})).toEqual([]);
 expect(visibleTranslationRows([{key:'hidden',rect:{x:0,y:200,width:0,height:49}}],viewport)).toEqual([]);
});
