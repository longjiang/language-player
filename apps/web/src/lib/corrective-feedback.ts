import {
  buildFeedbackPrompt,
  buildGrammarMatchPrompt,
  mergeGrammarMatches,
  parseFeedbackResponse,
  parseGrammarMatches,
  retrieveGrammarCandidates,
  sliceFeedbackText,
  type CorrectiveFeedback,
  type GrammarCandidate,
  type GrammarCatalogItem,
  type GrammarIssue,
} from '@langplayer/utils';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log, logerr } from '@/lib/logger';

/**
 * Reader corrective feedback — the web transport (SPEC-122).
 *
 * Two model calls and one local step:
 *
 *   1. analyse the text                     (/chatgpt, ~2k tokens)
 *   2. retrieve grammar candidates          (local, free)
 *   3. adjudicate the candidates            (/chatgpt, ~4k)
 *
 * The catalog is fetched from our own `/api/grammar/catalog` route (trimmed and
 * CDN-cached) rather than from Flask: the reader needs ~100 KB of four fields,
 * not the grammar browser's 1.1 MB row payload.
 */

export type FeedbackStage = 'analyzing' | 'matching';

export interface CorrectiveFeedbackResult {
  feedback: CorrectiveFeedback;
  /** True when the note was longer than MAX_FEEDBACK_CHARS and was cut. */
  truncated: boolean;
}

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

/**
 * Generate the report.
 *
 * A stage-2 failure degrades to a report without grammar chips rather than
 * throwing away the analysis the user already paid for; the whole call only
 * fails when stage 1 does. `onStage` drives the dialog's progress line.
 */
export async function generateCorrectiveFeedback(options: {
  text: string;
  l1Name: string;
  l2Name: string;
  signal?: AbortSignal;
  onStage?: (stage: FeedbackStage) => void;
}): Promise<CorrectiveFeedbackResult> {
  const { text, l1Name, l2Name, signal, onStage } = options;
  const sliced = sliceFeedbackText(text);

  onStage?.('analyzing');
  const raw = await askModel({
    prompt: buildFeedbackPrompt({ text: sliced.text, l1Name, l2Name }),
    maxTokens: 2000,
    signal,
  });

  const parsed = parseFeedbackResponse(raw);
  if (!parsed) throw new Error('unparseable feedback response');

  let feedback = parsed;
  let candidates: GrammarCandidate[][] = [];

  if (parsed.grammar.length > 0) {
    const catalog = await loadCatalog();
    candidates = parsed.grammar.map((issue: GrammarIssue) =>
      retrieveGrammarCandidates(issue, catalog),
    );

    if (candidates.some((list) => list.length > 0)) {
      onStage?.('matching');
      try {
        const matchesRaw = await askModel({
          prompt: buildGrammarMatchPrompt({ issues: parsed.grammar, candidates, l2Name }),
          maxTokens: 600,
          signal,
        });
        feedback = mergeGrammarMatches({
          feedback: parsed,
          matches: parseGrammarMatches(matchesRaw),
          candidates,
        });
      } catch (error) {
        // Deliberate degradation, not a silent one: the report still renders
        // with every chip slot empty. The stack identifies which call failed.
        if (error instanceof DOMException && error.name === 'AbortError') throw error;
        logerr(
          `[LP Web] feedback: grammar matching failed, keeping the report without chips: ${
            error instanceof Error ? error.stack ?? error.message : String(error)
          }`,
        );
        feedback = parsed;
      }
    }
  }

  log(
    `[LP Web] feedback: ${sliced.text.length} chars, ${feedback.grammar.length} grammar (${feedback.grammar.filter((issue) => issue.itemId).length} matched), ${feedback.vocabulary.length} vocabulary, truncated=${sliced.truncated}`,
  );

  return { feedback, truncated: sliced.truncated };
}
