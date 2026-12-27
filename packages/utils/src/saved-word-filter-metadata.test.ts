import { describe, expect, it, vi } from 'vitest';
import { fetchSavedWordFilterMetadata } from './saved-word-filter-metadata';
import { setCachedEntryById } from './dictionary-cache';
import type { DictionaryEntry } from '@langplayer/shared';

const entry = (id: string, levels: DictionaryEntry['levels'] = null) => ({
  id, head: 'word', dictionary: { id: 'wiktionary' }, kind: 'dictionary', part_of_speech: 'noun', levels,
} as DictionaryEntry);
const response = (results: Record<string, unknown>) => new Response(JSON.stringify({ results }), { status: 200 });

describe('bounded Saved Words metadata lookup', () => {
  it('uses an exact ID among homographs, indexes only saved heads, and skips legacy LLM generation', async () => {
    const cache = entry('w900178');
    setCachedEntryById('es', cache);
    const fetcher = vi.fn(async () => response({ palabra: [entry('w900179'), entry('w900180')], otra: [] }));
    const controller = new AbortController();
    const result = await fetchSavedWordFilterMetadata([
      { id: 'w900178', forms: ['cache'] },
      { id: 'w900180', forms: ['palabra', 'otra', 'unused'] },
      { id: 'w900181', forms: ['palabra'] },
      { id: 'llm-es-foo', forms: ['not-generated'] },
    ], 'es', 'http://example.test', controller.signal, fetcher as typeof fetch);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]).toEqual(['http://example.test/dictionary/lookup-batch', expect.objectContaining({
      signal: controller.signal,
      body: JSON.stringify({ words: [{ text: 'palabra', l2: 'es' }, { text: 'otra', l2: 'es' }] }),
    })]);
    expect(result['w900178']).toEqual({ part_of_speech: 'noun', levels: null });
    expect(result['w900180']).toEqual({ part_of_speech: 'noun', levels: null });
    expect(result['w900181']).toBeNull();
    expect(result['llm-es-foo']).toBeNull();
  });
  it('rejects an unsuccessful or incomplete batch once, without individual fallback', async () => {
    const candidates = [{ id: 'w888', forms: ['one'] }, { id: 'w999', forms: ['two'] }];
    const failed = vi.fn(async () => new Response('', { status: 503 }));
    await expect(fetchSavedWordFilterMetadata(candidates, 'es', 'http://example.test', undefined, failed as typeof fetch)).rejects.toThrow('503');
    expect(failed).toHaveBeenCalledTimes(1);
    const partial = vi.fn(async () => response({ one: [] }));
    await expect(fetchSavedWordFilterMetadata(candidates, 'es', 'http://example.test', undefined, partial as typeof fetch)).rejects.toThrow('Incomplete');
    expect(partial).toHaveBeenCalledTimes(1);
  });
  it('rejects an oversized scan batch instead of silently expanding work', async () => {
    const fetcher = vi.fn();
    await expect(fetchSavedWordFilterMetadata(Array.from({ length: 17 }, (_, i) => ({ id: 'w' + i, forms: ['head' + i] })), 'es', 'http://example.test', undefined, fetcher)).rejects.toThrow('too large');
    expect(fetcher).not.toHaveBeenCalled();
  });
});
