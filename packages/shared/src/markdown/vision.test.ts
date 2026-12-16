import { describe, expect, it } from 'vitest';
import {
  cachedPdfPage,
  IMAGE_OCR_PROMPT,
  IMAGE_READER_OCR_PROMPT,
  IMAGE_READER_OCR_PROMPT_REVISION,
  imageReaderOcrPrompt,
  parseImageReaderOcr,
  stripReadabilityVerdict,
} from './vision';

describe('parseImageReaderOcr', () => {
  it('takes the title, the verdict and the body apart', () => {
    const md = [
      '# A cafe receipt',
      'READABILITY: clear',
      '',
      'EXAMPLE CAFE',
      '',
      'Flat white 4.50',
    ].join('\n');
    expect(parseImageReaderOcr(md)).toEqual({
      title: 'A cafe receipt',
      readability: 'clear',
      body: 'EXAMPLE CAFE\n\nFlat white 4.50',
    });
  });

  it('reports an unclear image without touching the transcription', () => {
    const md = '# Sign\nreadability: unclear\n\nSale 50%';
    expect(parseImageReaderOcr(md)).toEqual({
      title: 'Sign',
      readability: 'unclear',
      body: 'Sale 50%',
    });
  });

  it('never invents a verdict when the model omitted one', () => {
    // A result stored under the previous prompt: no verdict line at all. It
    // must read as "no opinion", not as "unclear".
    expect(parseImageReaderOcr('# Receipt\n\nTotal 12')).toEqual({
      title: 'Receipt',
      readability: null,
      body: 'Total 12',
    });
  });

  it('accepts the verdict before the title', () => {
    expect(parseImageReaderOcr('READABILITY: unclear\n# Sign\n\nSale')).toEqual({
      title: 'Sign',
      readability: 'unclear',
      body: 'Sale',
    });
  });

  it('keeps a title-only result empty rather than echoing the metadata', () => {
    expect(parseImageReaderOcr('# Chapter One\nREADABILITY: clear\n')).toEqual({
      title: 'Chapter One',
      readability: 'clear',
      body: '',
    });
  });

  it('leaves a "readability" word in the transcription alone', () => {
    const body = Array.from({ length: 6 }, (_, i) => `line ${i}`).join('\n');
    const md = `# Doc\nREADABILITY: clear\n\n${body}\nreadability: this is body text`;
    expect(parseImageReaderOcr(md).body).toContain('readability: this is body text');
  });
});

describe('imageReaderOcrPrompt', () => {
  it('asks for the verdict line right after the title, in every image-reader prompt', () => {
    const prompt = imageReaderOcrPrompt('French');
    expect(prompt).toContain('READABILITY: clear');
    expect(prompt).toContain('READABILITY: unclear');
    expect(prompt.indexOf('READABILITY')).toBeLessThan(prompt.indexOf('After the title and readability lines'));
  });
});

describe('stripReadabilityVerdict', () => {
  it('removes a leading verdict left in a stored body', () => {
    expect(stripReadabilityVerdict('READABILITY: unclear\n\nText here')).toBe('Text here');
  });

  it('keeps the body when there is no verdict', () => {
    expect(stripReadabilityVerdict('# Title\n\nText here')).toBe('# Title\n\nText here');
  });

  it('does not touch a verdict-looking line deep in the transcription', () => {
    const md = ['one', 'two', 'three', 'READABILITY: a word in the text'].join('\n');
    expect(stripReadabilityVerdict(md)).toBe(md);
  });
});

describe('OCR emphasis (image reader prompt revision 4, PDF 2026-12-14)', () => {
  // The shared "preserve meaningful Markdown structure ... only where the
  // source clearly shows it" line was not enough: the vision model returned a
  // museum card whose first line is bold (and whose last word is bold-italic)
  // as flat text with zero emphasis markers, so the reader never showed italics
  // — the render side already handles bold/italic. The image-reader prompts
  // named the markers explicitly first (revision 4); the same gap on a PDF book
  // page (italic artwork titles returned flat) brought the explicit rule to
  // the PDF prompt as well. Web and mobile send the same shared constants.
  const markers = ['**double asterisks**', '*single asterisks*', '***triple asterisks***'];

  it('names the emphasis markers in the image-reader and PDF prompts', () => {
    expect(IMAGE_READER_OCR_PROMPT_REVISION).toBeGreaterThanOrEqual(4);
    for (const prompt of [IMAGE_READER_OCR_PROMPT, imageReaderOcrPrompt('Spanish'), IMAGE_OCR_PROMPT]) {
      for (const marker of markers) expect(prompt).toContain(marker);
      expect(prompt).toContain('MARK the emphasis you see in the image');
    }
  });
});

it('requests the same alignment marker for PDF and gallery OCR', () => {
  expect(IMAGE_READER_OCR_PROMPT_REVISION).toBeGreaterThanOrEqual(5);
  for (const prompt of [IMAGE_OCR_PROMPT, IMAGE_READER_OCR_PROMPT, imageReaderOcrPrompt('Spanish')]) {
    expect(prompt).toContain('[[right]] ');
  }
});

describe('PDF OCR reuse', () => {
  it('shares navigation misses, refreshes and preserves good Markdown on a blank response', async () => {
    const values = new Map<string, string>();
    const storage = {
      read: async (key: string) => values.get(key) ?? null,
      write: async (key: string, value: string) => { values.set(key, value); },
    };
    let calls = 0;
    const load = (page: number, fresh = false, answer = '*Mi vestido cuelga allá*') =>
      cachedPdfPage('a'.repeat(64), page, fresh, storage, async identity => {
        expect(identity).toEqual({ pdf_sha256: 'a'.repeat(64), pdf_page: page });
        calls++;
        return answer;
      });
    await Promise.all([load(21), load(21)]);
    await load(22);
    expect(await load(21)).toBe('*Mi vestido cuelga allá*');
    expect(calls).toBe(2);
    await load(21, true, 'corrected');
    await load(21, true, ' ');
    expect(await load(21)).toBe('corrected');
    expect(calls).toBe(4);
    expect(IMAGE_OCR_PROMPT).toContain('every visibly italic occurrence');
  });
});
