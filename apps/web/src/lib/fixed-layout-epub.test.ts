// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { openFixedLayoutEpub } from './fixed-layout-epub';

const spread = '<div style="position:relative;width:1920px;height:1181px"><div style="position:absolute;width:958px;height:1181px;margin-left:2px;background-image:url(../images/left.jpg);background-size:958px 1181px;background-repeat:no-repeat"></div><div style="position:absolute;left:960px;width:958px;height:1181px;background-image:url(../images/right.jpg);background-size:958px 1181px;background-repeat:no-repeat"></div></div>';
async function fixture(body = spread, fixed = true) {
  const zip = new JSZip();
  zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>');
  zip.file('OPS/book.opf', `<package><metadata>${fixed ? '<meta property="rendition:layout">pre-paginated</meta>' : ''}</metadata><manifest><item id="cover" href="pages/cover.xhtml"/><item id="spread" href="pages/spread.xhtml"/></manifest><spine><itemref idref="cover"/><itemref idref="spread"/></spine></package>`);
  zip.file('OPS/pages/cover.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><body><img src="../images/cover.jpg"/></body></html>');
  zip.file('OPS/pages/spread.xhtml', `<html xmlns="http://www.w3.org/1999/xhtml"><body>${body}</body></html>`);
  for (const name of ['cover', 'left', 'right']) zip.file(`OPS/images/${name}.jpg`, 'placeholder raster');
  return zip.generateAsync({ type: 'arraybuffer' });
}
describe('image-only fixed-layout EPUB detection', () => {
  it('keeps the original spine order, separate cover and positioned spread', async () => {
    const book = await openFixedLayoutEpub(await fixture());
    expect(book?.pages).toEqual([
      { href: 'OPS/pages/cover.xhtml', width: undefined, height: undefined, layers: [{ path: 'OPS/images/cover.jpg', x: 0, y: 0, width: undefined, height: undefined }] },
      { href: 'OPS/pages/spread.xhtml', width: 1920, height: 1181, layers: [
        { path: 'OPS/images/left.jpg', x: 2, y: 0, width: 958, height: 1181 },
        { path: 'OPS/images/right.jpg', x: 960, y: 0, width: 958, height: 1181 },
      ] },
    ]);
  });
  it('does not divert reflowable EPUBs', async () => {
    expect(await openFixedLayoutEpub(await fixture(spread, false))).toBeNull();
  });
  it('does not discard embedded text or accept remote resources', async () => {
    expect(await openFixedLayoutEpub(await fixture(spread + '<p>Embedded text</p>'))).toBeNull();
    expect(await openFixedLayoutEpub(await fixture(spread.replace('../images/left.jpg', 'https://example.com/left.jpg')))).toBeNull();
    expect(await openFixedLayoutEpub(await fixture(spread.replace('../images/right.jpg', '../images/missing.jpg')))).toBeNull();
  });
});
