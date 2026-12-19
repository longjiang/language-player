import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { normalizeBookImport } from './alt-formats';

const FB2 = new TextEncoder().encode(
  '<?xml version="1.0"?><FictionBook><description><title-info><book-title>Sample</book-title></title-info></description><body><section><p>Some text</p></section></body></FictionBook>',
).buffer;

function palmBook(compression = 1, encryption = 0) {
  const text = new TextEncoder().encode('<html><head><title>Sample</title></head><body><p>Some text</p></body></html>');
  const header = 96;
  const firstRecord = 128;
  const data = new Uint8Array(firstRecord + text.length);
  data.set(new TextEncoder().encode('BOOKMOBI'), 60);
  data.set(new TextEncoder().encode('MOBI'), header + 16);
  data.set(text, firstRecord);
  const view = new DataView(data.buffer);
  view.setUint16(76, 2);
  view.setUint32(78, header);
  view.setUint32(86, firstRecord);
  view.setUint16(header, compression);
  view.setUint32(header + 4, text.length);
  view.setUint16(header + 8, 1);
  view.setUint16(header + 10, 4096);
  view.setUint16(header + 12, encryption);
  return data.buffer;
}

describe('canonical ebook import', () => {
  it.each([
    ['sample.fb2', FB2], ['sample.mobi', palmBook()],
    ['sample.azw3', palmBook(2)],
  ] as const)('converts %s reproducibly to EPUB', async (name, input) => {
    const a = await normalizeBookImport(input, name);
    const b = await normalizeBookImport(input, name);
    expect(a.fileName).toBe('sample.epub');
    expect(new Uint8Array(a.data)).toEqual(new Uint8Array(b.data));
    const archive = await JSZip.loadAsync(a.data);
    expect(await archive.file('mimetype')?.async('string')).toBe('application/epub+zip');
    expect(await archive.file('OEBPS/text.xhtml')?.async('string')).toContain('Some text');
  });

  it.each(['sample.pdf', 'sample.epub'])('passes %s through unchanged', async (name) => {
    const input = new ArrayBuffer(5);
    expect((await normalizeBookImport(input, name)).data).toBe(input);
  });

  it('rejects corrupt FB2 and protected MOBI instead of keeping the original', async () => {
    await expect(normalizeBookImport(new ArrayBuffer(0), 'sample.fb2')).rejects.toThrow();
    await expect(normalizeBookImport(palmBook(1, 1), 'sample.mobi')).rejects.toThrow('Encrypted');
  });
});
