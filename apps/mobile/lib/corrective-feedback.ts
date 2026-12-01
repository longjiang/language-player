import {
  runCorrectiveFeedback,
  type CorrectiveFeedbackResult,
  type CorrectiveFeedbackSource,
  type FeedbackStage,
  type GrammarCatalogItem,
} from '@langplayer/utils';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log, logerr } from '@/lib/logger';

/**
 * Reader corrective feedback — the mobile transport (SPEC-122).
 *
 * The pipeline (analyse → retrieve → adjudicate) lives in `@langplayer/utils`
 * so web and mobile share it. This file supplies the two I/O pieces:
 *
 * - `ask`: the existing Flask `/chatgpt` endpoint (same one Ask AI uses);
 * - `loadCatalog`: Flask `/grammar/items`, trimmed to the four fields the
 *   matcher needs.
 *
 * Unlike web, mobile has no equivalent of the Next `/api/grammar/catalog`
 * route, so the trim happens on device. The payload (~1.1 MB) is fetched at
 * most once per app session and cached with the promise; a failure is not
 * cached. A lean server-side endpoint is the follow-up if the download matters
 * (SPEC-122 § Follow-ups).
 */

export type { CorrectiveFeedbackResult, FeedbackStage };

interface RawGrammarItem {
  id?: unknown;
  title?: unknown;
  grammar_point?: unknown;
  examples?: unknown;
}

function trimItem(raw: RawGrammarItem): GrammarCatalogItem | null {
  const id = typeof raw.id === 'string' ? raw.id : '';
  const grammarPoint = typeof raw.grammar_point === 'string' ? raw.grammar_point : '';
  const title = typeof raw.title === 'string' ? raw.title : grammarPoint;
  const examples = typeof raw.examples === 'string' ? raw.examples : '';
  if (!id || !grammarPoint) return null;
  return { id, title, grammarPoint, examples };
}

/** Session cache of the trimmed catalog; a failure is not cached. */
let catalogPromise: Promise<GrammarCatalogItem[]> | null = null;

async function loadCatalog(): Promise<GrammarCatalogItem[]> {
  if (!catalogPromise) {
    catalogPromise = fetch(`${PYTHON_API_URL}/grammar/items`)
      .then(async (response) => {
        if (!response.ok) throw new Error(`grammar catalog HTTP ${response.status}`);
        const payload: unknown = await response.json();
        const rows = Array.isArray(payload) ? (payload as RawGrammarItem[]) : [];
        const items = rows
          .map(trimItem)
          .filter((item): item is GrammarCatalogItem => item !== null);
        if (items.length === 0) throw new Error('grammar catalog empty');
        log(`[LP Mobile] feedback: catalog ${items.length} of ${rows.length} items`);
        return items;
      })
      .catch((error: unknown) => {
        catalogPromise = null;
        throw error;
      });
  }
  return catalogPromise;
}

async function askModel(
  prompt: string,
  maxTokens: number,
  signal?: AbortSignal,
): Promise<string> {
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
  log(
    `[LP Mobile] feedback: model call ${prompt.length} chars in, ${data.response.length} chars out, ${Date.now() - started} ms`,
  );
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

  const result = await runCorrectiveFeedback({
    source,
    l1Name,
    l2Name,
    onStage,
    ask: (prompt, maxTokens) => askModel(prompt, maxTokens, signal),
    loadCatalog,
    onDegrade: (error) => {
      logerr(
        `[LP Mobile] feedback: grammar matching failed, keeping the report without chips: ${
          error instanceof Error ? error.stack ?? error.message : String(error)
        }`,
      );
    },
  });

  log(
    `[LP Mobile] feedback: ${result.feedback.grammar.length} grammar (${result.feedback.grammar.filter((issue) => issue.itemId).length} matched), ${result.feedback.vocabulary.length} vocabulary, truncated=${result.truncated}`,
  );
  return result;
}
