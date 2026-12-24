import { describe, expect, it } from 'vitest';
import { generatedBookCover } from './ebook-shelf';

describe('generated book covers', () => {
  it('chooses the same palette for normalized equivalent display names', () => {
    expect(generatedBookCover('  Cien años.epub  ')).toEqual(generatedBookCover('Cien años'));
  });
  it('varies the palette deterministically with titles and removes only known extensions', () => {
    const colors = ['北京法源寺', '呐喊', 'Felix Krull', 'A Modern History of Japan', 'The Odyssey', 'Cien años de soledad'].map(name => generatedBookCover(name).background);
    expect(new Set(colors).size).toBeGreaterThan(2);
    expect(generatedBookCover('1994 李志綏 - 毛澤東私人醫生回憶錄.epub').title).toBe('1994 李志綏 - 毛澤東私人醫生回憶錄');
  });
});
