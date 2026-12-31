import { expect, it } from 'vitest';
import { DOCS, DOCS_BY_LOCALE } from './docs';
import { contextHelp, guidesWithFallback, HELP_ARTICLES, settingsHelp } from './context-help';

it('every shortcut has an offline target in every interface language and preserves localized entries', () => {
  const targets = [...Object.values(HELP_ARTICLES), 'vocab/subs-search', 'reading/read-aloud', 'getting-started', 'vocab/popup-dictionary', 'media/subs-search',
    ...['display', 'offline', 'sync', 'dashboard', 'search'].map(settingsHelp)];
  for (const translated of Object.values(DOCS_BY_LOCALE)) {
    const all = guidesWithFallback(translated, DOCS, doc => doc.path);
    const byPath = new Map(all.map(doc => [doc.path, doc]));
    expect(byPath.size).toBe(all.length);
    for (const doc of translated) expect(byPath.get(doc.path)).toBe(doc);
    for (const slug of targets) expect(byPath.has(slug), slug).toBe(true);
  }
});

it('uses route groups on native, nested tasks on both platforms and no generic catch-all', () => {
  expect(contextHelp(['(tabs)', '(reading)'])).toBe('reading/reader');
  expect(contextHelp(['(tabs)', '(media)', 'index'])).toBe('media/explore');
  expect(contextHelp(['(tabs)', '(vocab)'])).toBe('vocab/dictionary');
  expect(contextHelp(['(tabs)', '(vocab)', 'learning-path'])).toBe('vocab/learning-path');
  expect(contextHelp(['(tabs)', '(media)', 'watch', '[videoId]'])).toBe('media/video-player');
  expect(contextHelp(['tasks', 'book', 'unit', 'lesson', 'task'])).toBe('vocab/tasks');
  expect(contextHelp(['auth', 'confirm'])).toBe('account/registration');
  for (const page of ['support', 'docs', 'constructor', 'unknown', 'settings']) {
    expect(contextHelp([page])).toBeUndefined();
  }
});
