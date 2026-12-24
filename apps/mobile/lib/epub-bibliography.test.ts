
import { describe, expect, it } from 'vitest';
import { parseOPF } from './epub-parser';

describe('declared EPUB bibliography', () => {
  it('reads title, decoded creator and publication year rather than modification dates', () => {
    const result = parseOPF('<package><metadata><dc:title>A &amp; B</dc:title><dc:creator>Jane &amp; John</dc:creator><dc:date opf:event="creation">2020</dc:date><dc:date opf:event="publication">1901-02-03</dc:date><meta property="dcterms:modified">2024-12-01</meta></metadata></package>', '');
    expect(result).toMatchObject({ title: 'A & B', author: 'Jane & John', publicationYear: 1901 });
  });
  it('does not infer publication year from an explicitly modified date', () => {
    const result = parseOPF('<package><metadata><dc:date opf:event="modification">2020</dc:date><meta property="dcterms:modified">2024-12-01</meta></metadata></package>', '');
    expect(result.publicationYear).toBeNull();
  });
});
