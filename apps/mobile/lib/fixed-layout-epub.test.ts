import {describe, expect, it, vi} from 'vitest';
import JSZip from 'jszip';
import { parseFixedLayoutArchive } from '@langplayer/utils';
import {fixedLayoutResume, fixedPageHtml, fixedPagePayload} from './fixed-layout-epub';
import {runInNewContext} from 'node:vm';

async function fixture() {
 const zip = new JSZip();
 zip.file('META-INF/container.xml','<container><rootfile full-path="book.opf"/></container>');
 zip.file('book.opf','<package><metadata><meta property="rendition:layout">pre-paginated</meta></metadata><manifest><item id="x" href="spread.xhtml"/></manifest><spine><itemref idref="x"/></spine></package>');
 zip.file('spread.xhtml','<html><body><div style="position:relative;width:1000px;height:500px"><div style="width:500px;height:500px;background-image:url(left.jpg);background-repeat:no-repeat"/><div style="position:absolute;left:500px;width:500px;height:500px;background-image:url(right.jpg);background-repeat:no-repeat"/></div></body></html>');
 zip.file('left.jpg','fixture raster one');zip.file('right.jpg','fixture raster two');
 const archive=await parseFixedLayoutArchive(await zip.generateAsync({type:'arraybuffer'}));
 if(!archive)throw new Error('fixture rejected');
 return archive;
}
describe('native illustrated page pipeline',()=>{
 it('preserves source-page geometry, local image data and the source-page resume',async()=>{
  const archive=await fixture(); const payload=await fixedPagePayload(archive,1,{maxDimension:320,format:'jpeg'});
  expect(payload.images.map(({x,width,height})=>({x,width,height}))).toEqual([{x:0,width:500,height:500},{x:500,width:500,height:500}]);
  expect(payload.images.every(image=>image.data.startsWith('data:image/jpeg;base64,'))).toBe(true);
  expect(fixedLayoutResume(archive.pages,99,0)).toBe(1);
  expect(fixedLayoutResume([...archive.pages,...archive.pages],undefined,1)).toBe(2);
  expect(fixedLayoutResume([...archive.pages,...archive.pages],1,1)).toBe(1);
 });
 it('draws both layers and text with an isolated canvas; publication text cannot inject markup',async()=>{
  const archive=await fixture();const spec=archive.pages[0]!;
  spec.textLayers=[{x:20,y:30,width:200,fitSingleLine:true,align:'left',runs:[{text:'Hola </script><script>bad()</script>',style:{family:'Georgia',size:28,lineHeight:42,color:'#000',weight:'normal',italic:false,align:'left'}}]}];
  const html=fixedPageHtml(await fixedPagePayload(archive,1,{maxDimension:500,format:'png'}));
  expect(html).toContain("connect-src 'none'"); expect(html).not.toContain('</script><script>bad()');
  const ctx={fillRect:vi.fn(),scale:vi.fn(),drawImage:vi.fn(),measureText:(t:string)=>({width:t.length*10}),fillText:vi.fn()};
  const canvas={width:0,height:0,getContext:()=>ctx,toDataURL:()=> 'data:image/png;base64,AAAA'};
  const result=await new Promise<any>((resolve,reject)=>{
   const script=html.match(/<script>([\s\S]*)<\/script>/)![1]!;
   try { runInNewContext(script,{document:{createElement:()=>canvas},Image:class {naturalWidth=500;naturalHeight=500;decode=async()=>{}},window:{ReactNativeWebView:{postMessage:(raw:string)=>resolve(JSON.parse(raw))}}}); } catch(e) {reject(e);}
  });
  expect(result).toMatchObject({width:500,height:250});expect(ctx.drawImage).toHaveBeenCalledTimes(2);expect(ctx.fillText).toHaveBeenCalled();
  expect(new Set(ctx.fillText.mock.calls.map(call=>call[2])).size).toBe(1);
 });
});
