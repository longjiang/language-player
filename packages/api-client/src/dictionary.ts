import { apiClient } from './client';
import { levelTestItemsQuery } from '@langplayer/shared';
import type {
  DictionaryLookupResponse,
  DictionaryAutocompleteResponse,
  DictionaryEntry,
  DictionaryDownloadResponse,
  LevelTestItemsResponse,
  Token,
  LemmatizeResponse,
} from '@langplayer/shared';

export function useDictionary() {
  return {
    /**
     * Look up a word in the dictionary. POST /dictionary/lookup
     * byDefinition: also match English definitions (dictionary search only,
     * not the popup dictionary).
     */
    lookup: (text: string, l2: string, l1: string = 'en', byDefinition = false, surface?: string, signal?: AbortSignal, context?: string) =>
      apiClient.post<DictionaryLookupResponse>('/dictionary/lookup', {
        surface,
        context,
        text,
        l2,
        l1,
        by_definition: byDefinition,
      },signal?{signal}:undefined),

    /**
     * Fast, LLM-free autocomplete suggestions for a partial query.
     * POST /dictionary/autocomplete — English definitions only (l1 unset),
     * ranked for prefix relevance, capped at 10 results. byDefinition adds
     * English-definition matches.
     */
    autocomplete: (text: string, l2: string, byDefinition = false) =>
      apiClient.post<DictionaryAutocompleteResponse>('/dictionary/autocomplete', {
        text,
        l2,
        by_definition: byDefinition,
      }),

    /** Fetch a single entry by ID. GET /dictionary/entry?l2=&dict=&id=&l1= */
    getEntry: (l2: string, dictId: string, entryId: string, l1: string = 'en', signal?:AbortSignal) =>
      apiClient.get<{ entry: DictionaryEntry }>('/dictionary/entry', {
        params: { l2, dict: dictId, id: entryId, l1 },
        ...(signal?{signal}:{}),
      }),

    /** Tokenize + lemmatize a sentence. POST /lemmatize-normalized */
    tokenize: (text: string, l2: string) =>
      apiClient.post<LemmatizeResponse>('/lemmatize-normalized', { text, l2 }),

    /** Get saved words for the current user. */
    getSavedWords: (lang: string, page?: number) =>
      apiClient.get<DictionaryEntry[]>('/dictionary/saved', {
        params: { lang, page },
      }),

    /** Save a word to the user's vocabulary list. */
    saveWord: (word: string, lang: string) =>
      apiClient.post<void>('/dictionary/save', { word, lang }),

    /** Remove a word from the user's vocabulary list. */
    removeWord: (word: string, lang: string) =>
      apiClient.delete<void>('/dictionary/save', {
        params: { word, lang },
      }),

    /**
     * A block of Level Test items (SPEC-127). GET /dictionary/level-test/items
     *
     * The server samples from the Word List index; the client sends the bands
     * it wants next, the heads it has already tested, and a per-run seed.
     */
    levelTestItems: (params: {
      l2: string;
      scale: string;
      l1: string;
      bands: number[];
      perBand: number;
      exclude?: string[];
      seed: string;
    }) =>
      apiClient.get<LevelTestItemsResponse>(
        `/dictionary/level-test/items?${levelTestItemsQuery(params)}`,
      ),

    /** Download offline dictionary data. GET /dictionary/download */
    downloadDictionary: (l2: string, l1?: string, limit?: number) =>
      apiClient.get<DictionaryDownloadResponse>('/dictionary/download', {
        params: { l2, l1: l1 ?? 'en', limit: limit ?? 125000 },
      }),
  };
}
