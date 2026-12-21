import { describe, expect, it, vi } from 'vitest';
import { md5 } from '@langplayer/utils';
import { createPdfPageTranslationCache, pdfTextViewSentence, pdfTranslatedSentence } from './pdf-page-translation';

const page = 'La guerra terminó. Empezó una nueva etapa.';
const translated = 'The war ended. A new era began.';

describe('PDF Page View translation', () => {
  it('sends the whole page once, coalesces concurrent requests, and scopes cache by language', async () => {
    const store = createPdfPageTranslationCache();
    const translate = vi.fn(async () => ({ [md5(page)]: translated }));
    const first = store.load(page, 'en', 'es', translate);
    expect(store.load(page, 'en', 'es', translate)).toBe(first);
    await expect(first).resolves.toBe(translated);
    await expect(store.load(page, 'en', 'es', translate)).resolves.toBe(translated);
    expect(translate).toHaveBeenCalledTimes(1);
    expect(translate).toHaveBeenCalledWith([page]);
    expect(store.get(page, 'fr', 'es')).toBeUndefined();
    expect(store.get(page + ' Otra.', 'en', 'es')).toBeUndefined();
    await expect(store.load(page, 'es', 'es', translate)).resolves.toBeUndefined();
  });

  it('does not cache failures and bounds successful entries', async () => {
    const store = createPdfPageTranslationCache(1);
    const translate = vi.fn()
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValueOnce({ [md5(page)]: translated })
      .mockResolvedValueOnce({ [md5('Hola.')]: 'Hello.' });
    await expect(store.load(page, 'en', 'es', translate)).resolves.toBeUndefined();
    await expect(store.load(page, 'en', 'es', translate)).resolves.toBe(translated);
    await store.load('Hola.', 'en', 'es', translate);
    expect(store.get(page, 'en', 'es')).toBeUndefined();
  });

  it('selects by source offset and falls back to the page when alignment is uncertain', () => {
    expect(pdfTranslatedSentence(page, translated, page.indexOf('etapa'))).toBe('A new era began.');
    expect(pdfTranslatedSentence(page, 'The war ended and a new era began.', 4)).toBe('The war ended and a new era began.');
    expect(pdfTranslatedSentence(page, translated, -1)).toBe(translated);
  });

  it('shows both halves of a displayed sentence that contains a semicolon', () => {
    const context = 'Terminó la guerra; empezó una nueva etapa.';
    const expected = 'The war ended; a new era began.';
    expect(pdfTranslatedSentence('Llegó la paz. ' + context, 'Peace came. ' + expected, 19, context)).toBe(expected);
  });

  it('reuses a unique normalized Text View sentence and rejects duplicate matches', () => {
    expect(pdfTextViewSentence('Empezó una  nueva etapa.', [page], () => translated)).toBe('A new era began.');
    expect(pdfTextViewSentence('La guerra terminó.', [page, 'La guerra terminó.'], () => translated)).toBeUndefined();
    expect(pdfTextViewSentence('Una nueva etapa.', [page], () => translated)).toBeUndefined();
  });
});
