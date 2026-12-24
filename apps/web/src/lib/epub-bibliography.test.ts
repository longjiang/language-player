// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { explicitEpubPublicationYear } from './epub-book';
const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');
describe('EPUB explicit publication metadata', () => {
  it('uses declared publication, not modification or ambiguous dates', () => {
    expect(explicitEpubPublicationYear(parse('<package xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf"><metadata><dc:date opf:event="modification">2025-01-02</dc:date><dc:date opf:event="publication">1977-02-03</dc:date></metadata></package>'))).toBe(1977);
    expect(explicitEpubPublicationYear(parse('<package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:date>2025-01-02</dc:date><meta property="dcterms:modified">2024-01-01</meta></metadata></package>'))).toBeNull();
  });
});
