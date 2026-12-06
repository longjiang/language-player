/**
 * Tests for the Vision-OCR prompts (SPEC-090).
 *
 * The image reader transcribes only the L2 the user is reading, so the prompt
 * built per language must still carry every original rule — the L2-only rule is
 * an addition, not a replacement.
 */

import { describe, expect, it } from 'vitest';
import {
  IMAGE_OCR_PROMPT,
  IMAGE_READER_OCR_PROMPT,
  IMAGE_READER_OCR_PROMPT_REVISION,
  imageReaderOcrPrompt,
} from './vision';

describe('imageReaderOcrPrompt', () => {
  it('names the language and asks for L2-only transcription', () => {
    const p = imageReaderOcrPrompt('French');
    expect(p.startsWith('Transcribe the text written in this image into clean Markdown, but ONLY the text written in French.')).toBe(true);
    expect(p).toContain('omit every element written entirely in another language');
    expect(p).toContain('Do not translate it');
  });

  it('keeps the mixed-element rule and the no-L2 fallback', () => {
    const p = imageReaderOcrPrompt('Japanese');
    expect(p).toContain('mixes Japanese with a foreign word');
    expect(p).toContain('If the image contains no Japanese text at all, output only the title line.');
  });

  it('preserves the title heading rule and the body rules', () => {
    const p = imageReaderOcrPrompt('Chinese');
    expect(p).toContain('START your output with a single "# " line');
    expect(p).toContain('That title line is the ONLY text you may add');
    expect(p).toContain('After the title line, output ONLY the text literally present in the image');
    expect(p).toContain('REFLOW the text like normal reading');
    expect(p).toContain('Output the title line first, then the transcribed text as Markdown.');
  });

  it('changes with the language, so each L2 gets its own cache entry', () => {
    expect(imageReaderOcrPrompt('French')).not.toBe(imageReaderOcrPrompt('Japanese'));
    expect(imageReaderOcrPrompt('French')).toBe(imageReaderOcrPrompt('French'));
  });

  it('does not open with an unrestricted instruction it later narrows', () => {
    const p = imageReaderOcrPrompt('German');
    expect(p).not.toContain('Transcribe ALL text');
    expect(p.indexOf('ONLY the text written in German')).toBeLessThan(
      p.indexOf('START your output with a single'),
    );
  });
});

describe('IMAGE_READER_OCR_PROMPT', () => {
  it('stays language-agnostic, with no L2 rule of its own', () => {
    expect(IMAGE_READER_OCR_PROMPT).not.toContain('but ONLY the text written in');
    expect(IMAGE_READER_OCR_PROMPT).not.toContain('The reader is learning');
  });

  it('shares its body fragments with every scoped prompt', () => {
    const scoped = imageReaderOcrPrompt('Thai');
    for (const rule of [
      'START your output with a single "# " line',
      'That title line is the ONLY text you may add',
      'After the title line, output ONLY the text literally present in the image',
      'REFLOW the text like normal reading',
      'Preserve meaningful Markdown structure',
      'Output the title line first, then the transcribed text as Markdown.',
    ]) {
      expect(scoped).toContain(rule);
      expect(IMAGE_READER_OCR_PROMPT).toContain(rule);
    }
  });
});

describe('prompt revisions', () => {
  it('marks the L2-only rule as revision 2', () => {
    // Revision 1 was the title-only prompt; the L2 rule changes the output, so
    // stored results from revision 1 must be re-read (SPEC-090 § Cache).
    expect(IMAGE_READER_OCR_PROMPT_REVISION).toBe(2);
  });

  it('leaves the frozen PDF prompt alone', () => {
    expect(IMAGE_OCR_PROMPT).not.toContain('but ONLY the text written in');
  });
});
