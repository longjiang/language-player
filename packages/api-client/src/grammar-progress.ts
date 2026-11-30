import { apiClient } from './client';

/**
 * Grammar study progress (SPEC-120).
 *
 * A completed point is keyed by syllabus scale and its id within that scale, so
 * `2025`/`152.03` and the same-looking `2010` id stay distinct.
 */

export interface GrammarCompletion {
  scale: string;
  point_id: string;
}

export interface GrammarProgressResponse {
  completed: GrammarCompletion[];
}

export interface GrammarCompletionInput {
  l2: string;
  scale: string;
  point_id: string;
  completed: boolean;
}

export const getGrammarProgress = (l2: string) =>
  apiClient.get<GrammarProgressResponse>('/grammar/progress', { params: { l2 } });

export const setGrammarCompletion = (input: GrammarCompletionInput) =>
  apiClient.put<{ completed: boolean }>('/grammar/progress', input);
