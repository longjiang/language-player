import { expect, it, vi } from 'vitest';
import {
  readerInput, readerResultHelpParts, searchReader, visitedSitesKey, visitedSitesLanguageFromKey,
} from './reader-search';

it('distinguishes topics, domains, URLs and unsupported schemes', () => {
  expect(readerInput('  el sol  ')).toEqual({ kind: 'query', query: 'el sol' });
  expect(readerInput('site:example.org el sol').kind).toBe('query');
  expect(readerInput('example.org/a?q=b')).toEqual({ kind: 'url', url: 'https://example.org/a?q=b' });
  expect(readerInput('http://example.org').kind).toBe('url');
  expect(readerInput('  ').kind).toBe('empty');
  for (const value of ['javascript:alert(1)', 'file:///x', 'https://', 'https://user@site.org']) {
    expect(readerInput(value).kind).toBe('invalid');
  }
});

it('sends the selected language and keeps only direct web links', async () => {
  const result = { title: 'El sol', url: 'https://example.org' };
  const send = vi.fn(async () => ({ status: 200, ok: true,
    json: async () => ({ results: [result, { url: 'javascript:alert(1)' }] }) }));
  expect(await searchReader(send, '/api/', 'sol', 'es')).toEqual({ results: [result] });
  expect(send).toHaveBeenCalledWith('/api/reader/search', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ query: 'sol', l2: 'es' }),
  }));
});

it('distinguishes authentication, empty results and connection errors', async () => {
  const send = async (status: number) => ({ status, ok: status === 200, json: async () => ({ results: [] }) });
  expect(await searchReader(() => send(401), '', 'sol', 'es')).toEqual({ error: 'msg.log_in_to_continue' });
  expect(await searchReader(() => send(200), '', 'sol', 'es')).toEqual({ results: [] });
  expect(await searchReader(() => Promise.reject(), '', 'sol', 'es')).toEqual({ error: 'error.something_went_wrong' });
});

it('recognizes only language-scoped v2 visited-sites keys', () => {
  expect(visitedSitesKey('zh-Hans')).toBe('lp:web-reader:visited-sites:v2:zh-hans');
  expect(visitedSitesLanguageFromKey(visitedSitesKey('ja'))).toBe('ja');
  expect(visitedSitesLanguageFromKey('lp:web-reader:visited-sites:v1')).toBeNull();
  expect(visitedSitesLanguageFromKey('other:key')).toBeNull();
  expect(visitedSitesLanguageFromKey('lp:web-reader:visited-sites:v2:')).toBeNull();
});

it('keeps the two localized unavailable actions inline in translator order', () => {
  expect(readerResultHelpParts('Try <ext>the extension</ext> or <browser>open in browser</browser>.')).toEqual([
    { kind: 'text', text: 'Try ' },
    { kind: 'ext', text: 'the extension' },
    { kind: 'text', text: ' or ' },
    { kind: 'browser', text: 'open in browser' },
    { kind: 'text', text: '.' },
  ]);
  expect(readerResultHelpParts('<a>arbitrary HTML</a> <browser>mismatched</ext>')).toEqual([
    { kind: 'text', text: '<a>arbitrary HTML</a> ' },
    { kind: 'text', text: '<browser>mismatched</ext>' },
  ]);
});

it('requests the larger web result limit without changing legacy callers', async () => {
  const send = vi.fn(async () => ({ status: 200, ok: true, json: async () => ({ results: [] }) }));
  await searchReader(send, '/api', 'sol', 'es', 50);
  expect(send).toHaveBeenCalledWith('/api/reader/search', expect.objectContaining({
    body: JSON.stringify({ query: 'sol', l2: 'es', limit: 50 }),
  }));
});
