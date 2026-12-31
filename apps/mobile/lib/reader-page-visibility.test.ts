// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import JSZip from 'jszip';
import { parseFixedLayoutArchive } from '@langplayer/utils';
import { useReaderPageLayout } from '../hooks/use-reader-page-layout';
import { readerPageVisibilityKey } from './reader-page-visibility';

function expectFreshLayout(first: string, second: string) {
  const { result, rerender, unmount } = renderHook(useReaderPageLayout, { initialProps: first });
  const old = result.current;
  expect(old.recordRect(0, 0, 84)).toBe(true);
  expect(old.recordRect(0, 0, 84)).toBe(false);
  old.visibleKey = '0';
  old.scrollY = 36;
  old.sentences.set('source', null);
  old.tokenHandlers.set(0, () => {});
  const grid = [{ y: 0, height: 20, ascender: 10 }];
  act(() => old.recordGrid(0, '0:20:10', grid));
  const snapshot = old.grids;
  act(() => old.recordGrid(0, '0:20:10', grid));
  rerender(first);
  expect(result.current).toBe(old);
  expect(result.current.grids).toBe(snapshot);
  rerender(second);
  expect(result.current.rects).toEqual({});
  expect(result.current.visibleKey).toBe('');
  expect(result.current.scrollY).toBe(0);
  expect(result.current.grids).toEqual({});
  expect(result.current.sentences.size).toBe(0);
  expect(result.current.tokenHandlers.size).toBe(0);
  expect(result.current.recordRect(0, 0, 84)).toBe(true);
  rerender(first);
  expect(result.current).not.toBe(old);
  expect(old.recordRect(1, 84, 84)).toBe(false);
  act(() => old.recordGrid(1, 'late', grid));
  expect(old.grids).toBe(snapshot);
  expect(result.current.grids).toEqual({});
  expect(result.current.recordRect(0, 0, 84)).toBe(true);
  act(() => result.current.recordGrid(0, '0:20:10', grid));
  expect(result.current.grids[0]).toEqual(grid);
  unmount();
}

it('re-reports identical layout after an illustrated page or OCR revision change', () => {
  expectFreshLayout(readerPageVisibilityKey(1, 4, 0, 1), readerPageVisibilityKey(2, 5, 0, 1));
  expectFreshLayout(readerPageVisibilityKey('book:4:1', 4, 0, 1), readerPageVisibilityKey('book:4:2', 4, 0, 1));
});

it('limits ordinary EPUB measurements to each mount over 256 pages and a backtrack', () => {
  expectFreshLayout('0:0:4', '4:1:4');
  const { result, rerender, unmount } = renderHook(useReaderPageLayout, { initialProps: '0:0:4' });
  for (let page = 0; page < 256; page++) {
    rerender([page * 4, page, 4].join(':'));
    act(() => {
      for (let i = 0; i < 4; i++) {
        const index = page * 4 + i;
        result.current.recordRect(index, i * 180, 180);
        result.current.recordGrid(index, '0:28:19', [{ y: 0, height: 28, ascender: 19 }]);
      }
    });
    expect(Object.keys(result.current.rects)).toHaveLength(4);
    expect(Object.keys(result.current.grids)).toEqual(Object.keys(result.current.rects));
  }
  rerender('0:0:4');
  expect(result.current.recordRect(0, 0, 180)).toBe(true);
  unmount();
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
  expectFreshLayout(keyA, keyB);
});
