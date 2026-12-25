import { expect, it } from 'vitest';
import JSZip from 'jszip';
import { parseFixedLayoutArchive } from '@langplayer/utils';
import { readerPageVisibilityKey,resetReaderVisibility,recordReaderBlockLayout } from './reader-page-visibility';
it('a new illustrated source page re-reports even an identical block rect',()=>{
  const one=readerPageVisibilityKey(1,4,0,1),two=readerPageVisibilityKey(2,5,0,1);
  const first=recordReaderBlockLayout({},0,0,84);
  expect(recordReaderBlockLayout(first,0,0,84)).toBe(first);
  const reset=resetReaderVisibility(one,two,first);
  expect(reset).toEqual({});
  const next=recordReaderBlockLayout(reset,0,0,84);
  expect(next).not.toBe(reset);
  expect(next).toEqual(first);
});
it('same source page / same block count still invalidates the stream on replacement',()=>{
  const before=readerPageVisibilityKey('book:4:1',4,0,1);
  const after=readerPageVisibilityKey('book:4:2',4,0,1);
  expect(after).not.toBe(before);
  expect(resetReaderVisibility(before,after,{0:{top:0,height:84}})).toEqual({});
});

it('legacy CSS background spreads expose one text block per page and re-report an identical rectangle',async()=>{
  const zip=new JSZip();
  zip.file('META-INF/container.xml','<container><rootfile full-path="book.opf"/></container>');
  zip.file('book.opf','<package><metadata/><manifest><item id="a" href="a.xhtml"/><item id="b" href="b.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>');
  for(const [href,text] of [['a.xhtml','Hola Ana'],['b.xhtml','Adiós Ana']]){
    zip.file(href,`<html><body><div class="fs" style="position:relative;width:500px;height:500px"><div id="page-img-left" style="width:500px;height:500px;background-image:url(page.jpg);background-repeat:no-repeat"/><div class="target-mag">${text}</div></div></body></html>`);
  }
  zip.file('page.jpg','local fixture raster');
  const archive=await parseFixedLayoutArchive(await zip.generateAsync({type:'arraybuffer'}));
  expect(archive?.pages.map(p=>p.embeddedText)).toEqual(['Hola Ana','Adiós Ana']);
  const keyA=readerPageVisibilityKey('book:1:1',0,0,1),keyB=readerPageVisibilityKey('book:2:2',1,0,1);
  const previous=recordReaderBlockLayout({},0,0,84);
  const next=resetReaderVisibility(keyA,keyB,previous);
  expect(recordReaderBlockLayout(next,0,0,84)).not.toBe(next);
});
