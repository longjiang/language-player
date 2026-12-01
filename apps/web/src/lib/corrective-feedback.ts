import {
  runCorrectiveFeedback,
  type CorrectiveFeedback,
  type CorrectiveFeedbackResult,
  type CorrectiveFeedbackSource,
  type FeedbackStage,
  type GrammarCatalogItem,
} from '@langplayer/utils';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log, logerr } from '@/lib/logger';

/**
 * Reader corrective feedback — the web transport (SPEC-122).
 *
 * The pipeline itself (analyse → retrieve → adjudicate) lives in
 * `@langplayer/utils` so web and mobile share it. This file only supplies I/O:
 * the model call and the trimmed catalog.
 *
 * The catalog comes from our own `/api/grammar/catalog` route (trimmed and
 * CDN-cached) rather than from Flask: the reader needs four fields per row,
 * not the grammar browser's 1.1 MB payload.
 */

export type { CorrectiveFeedbackResult, FeedbackStage };

/** Session cache of the trimmed catalog; a failure is not cached. */
let catalogPromise: Promise<GrammarCatalogItem[]> | null = null;

async function loadCatalog(): Promise<GrammarCatalogItem[]> {
  if (!catalogPromise) {
    catalogPromise = fetch('/api/grammar/catalog')
      .then(async (response) => {
        if (!response.ok) throw new Error(`catalog HTTP ${response.status}`);
        const payload: unknown = await response.json();
        const items = (payload as { items?: GrammarCatalogItem[] } | null)?.items;
        if (!Array.isArray(items) || items.length === 0) throw new Error('catalog empty');
        log(`[LP Web] feedback: catalog ${items.length} items`);
        return items;
      })
      .catch((error: unknown) => {
        catalogPromise = null;
        throw error;
      });
  }
  return catalogPromise;
}

async function askModel(options: {
  prompt: string;
  maxTokens: number;
  signal?: AbortSignal;
}): Promise<string> {
  const { prompt, maxTokens, signal } = options;
  const started = Date.now();
  const response = await fetch(`${PYTHON_API_URL}/chatgpt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, cache: true, max_tokens: maxTokens }),
    signal,
  });
  if (!response.ok) throw new Error(`/chatgpt HTTP ${response.status}`);

  const payload: unknown = await response.json();
  const data = payload as { status?: string; response?: unknown } | null;
  if (data?.status !== 'success' || typeof data.response !== 'string') {
    throw new Error('bad /chatgpt response');
  }
  log(`[LP Web] feedback: model call ${prompt.length} chars in, ${data.response.length} chars out, ${Date.now() - started} ms`);
  return data.response;
}

export async function generateCorrectiveFeedback(options: {
  source: CorrectiveFeedbackSource;
  l1Name: string;
  l2Name: string;
  signal?: AbortSignal;
  onStage?: (stage: FeedbackStage) => void;
}): Promise<CorrectiveFeedbackResult> {
  const { source, l1Name, l2Name, signal, onStage } = options;

  const result: CorrectiveFeedbackResult = await runCorrectiveFeedback({
    source,
    l1Name,
    l2Name,
    onStage,
    ask: (prompt, maxTokens) => askModel({ prompt, maxTokens, signal }),
    loadCatalog,
    onDegrade: (error) => {
      logerr(
        `[LP Web] feedback: grammar matching failed, keeping the report without chips: ${
          error instanceof Error ? error.stack ?? error.message : String(error)
        }`,
      );
    },
  });

  const feedback: CorrectiveFeedback = result.feedback;
  log(
    `[LP Web] feedback: ${feedback.grammar.length} grammar (${feedback.grammar.filter((issue) => issue.itemId).length} matched), ${feedback.vocabulary.length} vocabulary, truncated=${result.truncated}`,
  );
  return result;
}
